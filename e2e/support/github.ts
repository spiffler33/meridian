/**
 * GitHub, as far as Meridian can see it — in memory, for one test.
 *
 * It behaves rather than replays. A write is accepted only when it carries the
 * sha the file is actually at, and a file's sha is the real blob sha of its
 * content, so the app's conflict handling meets the thing it was written
 * against and not a scripted yes. What a test scripts is the trouble:
 * `failNextWrites` queues a refusal, a conflict, a rate limit or a lost answer
 * in front of the honest behaviour, one per write.
 *
 * Two repositories exist here. `files` is the journal repo. `calendar` is the
 * read-only calendar mirror. Everything else is 404, which is also what the
 * real API says to a token that cannot see a repository. The owner's name in
 * the path is ignored: this file has no business knowing it.
 */

import { createHash } from 'node:crypto'

import type { WireAnswer, WireRequest } from './wire'

/** Git's own name for a file's content. */
export function blobSha(text: string): string {
  const body = Buffer.from(text, 'utf8')
  return createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex')
}

export type Trouble =
  /** 500: GitHub is having a bad minute. */
  | 'server-error'
  /** 401: the token is refused. */
  | 'refused-token'
  /** 403 with nothing remaining: the token is fine, wait. */
  | 'rate-limit'
  /** Another device wrote first: the file really moves, then the write is refused with 409. */
  | 'conflict'
  /** The connection dies before GitHub reads the write. Nothing is stored. */
  | 'drop'
  /** GitHub stores the write and the answer never arrives. The app cannot know it landed. */
  | 'lost-answer'

export interface Write {
  path: string
  /** The journal text as the app sent it. */
  text: string
  status: number | 'dropped' | 'lost'
}

interface ContentsBody {
  content?: string
  sha?: string
}

const NOT_FOUND: WireAnswer = { status: 404, body: { message: 'Not Found' } }

export class FakeGitHub {
  /** `journal/2027-01.fade0001.jsonl` → its text. */
  readonly files = new Map<string, string>()
  /** Every write attempted, whatever became of it. */
  readonly writes: Write[] = []
  /** The calendar mirror repo, or null for a token that cannot see it. */
  calendar: { head: string; text: string } | null = null

  /** Every write meets this until it is cleared. For a failure that has to outlast a reload. */
  standingTrouble: Trouble | null = null

  private readonly trouble: Trouble[] = []
  private otherDeviceLine = 0

  /** The next writes meet these, in order, one each. Then GitHub is well again. */
  failNextWrites(...troubles: Trouble[]): void {
    this.trouble.push(...troubles)
  }

  /** Every line of every journal file, parsed. */
  events(): { id: string; entity: string; entityId: string; type: string; fields?: Record<string, unknown> }[] {
    return [...this.files.values()].flatMap(text =>
      text
        .split('\n')
        .filter(line => line.length > 0)
        .map(line => JSON.parse(line))
    )
  }

  /** Event ids that appear on more than one line, across every file. A push that happened twice shows here. */
  repeatedEventIds(): string[] {
    const seen = new Map<string, number>()
    for (const { id } of this.events()) seen.set(id, (seen.get(id) ?? 0) + 1)
    return [...seen].filter(([, count]) => count > 1).map(([id]) => id)
  }

  handle(request: WireRequest): WireAnswer {
    const url = new URL(request.path, 'https://stand-in.invalid')
    // /repos/<owner>/<repo>/…
    const [, root, , repo, ...rest] = url.pathname.split('/').map(decodeURIComponent)
    if (root !== 'repos') return NOT_FOUND
    if (repo === 'meridian-data') return this.journalRepo(request, rest)
    if (repo === 'calendar-data') return this.calendarRepo(rest)
    return NOT_FOUND
  }

  // --- the journal repo -----------------------------------------------------

  private journalRepo(request: WireRequest, [kind, ...segments]: string[]): WireAnswer {
    if (kind === undefined) return { status: 200, body: { permissions: { push: true } } }
    if (kind !== 'contents') return NOT_FOUND
    const path = segments.join('/')

    if (request.method === 'PUT') return this.write(path, JSON.parse(request.body) as ContentsBody)
    if (path === 'journal') return this.listing()
    const text = this.files.get(path)
    if (text === undefined) return NOT_FOUND
    return {
      status: 200,
      body: { sha: blobSha(text), encoding: 'base64', content: Buffer.from(text, 'utf8').toString('base64') },
    }
  }

  private listing(): WireAnswer {
    if (this.files.size === 0) return NOT_FOUND
    return {
      status: 200,
      body: [...this.files].map(([path, text]) => ({
        type: 'file',
        path,
        name: path.split('/').at(-1),
        sha: blobSha(text),
      })),
    }
  }

  private write(path: string, body: ContentsBody): WireAnswer {
    const text = Buffer.from(body.content ?? '', 'base64').toString('utf8')
    const note = (status: Write['status']) => this.writes.push({ path, text, status })

    const trouble = this.trouble.shift() ?? this.standingTrouble
    if (trouble === 'server-error') {
      note(500)
      return { status: 500, body: { message: 'Server Error' } }
    }
    if (trouble === 'refused-token') {
      note(401)
      return { status: 401, body: { message: 'Bad credentials' } }
    }
    if (trouble === 'rate-limit') {
      note(403)
      return {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'retry-after': '120' },
        body: { message: 'API rate limit exceeded' },
      }
    }
    if (trouble === 'drop') {
      note('dropped')
      return { status: 0, lose: true }
    }
    if (trouble === 'conflict') this.anotherDeviceWrites(path)

    const current = this.files.get(path)
    const at = current === undefined ? undefined : blobSha(current)
    if (at !== body.sha) {
      note(409)
      return { status: 409, body: { message: `${path} does not match ${body.sha ?? 'nothing'}` } }
    }

    this.files.set(path, text)
    if (trouble === 'lost-answer') {
      note('lost')
      return { status: 0, lose: true }
    }
    note(200)
    return { status: 200, body: { content: { sha: blobSha(text) } } }
  }

  /**
   * What makes a conflict real: the file moves underneath the app between its
   * read and its write. The line is a valid event under an id no other line
   * has, so an app that overwrote it instead of appending would be caught.
   */
  private anotherDeviceWrites(path: string): void {
    this.otherDeviceLine += 1
    const line = JSON.stringify({
      id: `other-device-${this.otherDeviceLine}`,
      device: 'facade99',
      seq: this.otherDeviceLine,
      ts: 1_798_000_000_000 + this.otherDeviceLine,
      type: 'upsert',
      entity: 'readItem',
      entityId: `raw:written-elsewhere-${this.otherDeviceLine}`,
      fields: { read_at: '2026-12-23T00:00:00.000Z' },
    })
    this.files.set(path, `${this.files.get(path) ?? ''}${line}\n`)
  }

  // --- the calendar mirror --------------------------------------------------

  private calendarRepo([kind, ...segments]: string[]): WireAnswer {
    if (this.calendar === null) return NOT_FOUND
    const { head, text } = this.calendar
    if (kind === undefined) return { status: 200, body: {} }
    if (kind === 'branches') return { status: 200, body: { commit: { sha: head } } }
    if (kind !== 'git') return NOT_FOUND
    if (segments[0] === 'trees') {
      return {
        status: 200,
        body: {
          truncated: false,
          tree: [{ path: 'events.json', type: 'blob', sha: blobSha(text), size: Buffer.byteLength(text) }],
        },
      }
    }
    if (segments[0] === 'blobs' && segments[1] === blobSha(text)) {
      return { status: 200, body: { encoding: 'base64', content: Buffer.from(text, 'utf8').toString('base64') } }
    }
    return NOT_FOUND
  }
}
