/**
 * How the reading of a note travels, as the app and the service agreed it.
 *
 * Written out here by hand, from docs/meridian-2027/NEXT.md and the agreement
 * in `src/interpret/contract.ts` and `src/interpret/wire.ts`, and not imported
 * from them: an app that changed its mind about the wire would take an imported
 * shape along with it, and every test would go on passing against a service
 * nobody runs.
 *
 * One way of asking is here, the owner's own service (`relay`), which the app
 * may only ask at its own address. Another that carries the same readings needs
 * its own few lines beside this one and no change to any spec.
 */

import type { Protocol, Reading, SentNote, Stated } from './interpreter'
import type { Origin } from './origin'
import type { WireAnswer, WireRequest } from './wire'

const PATH = '/v1/interpretations'
const FORMAT = 'meridian.interpretation'
const VERSION = 1

/** Opens nothing. */
export const FAKE_KEY = 'e2e-fake-interpreter-key'

/** What a service says instead of a reading, and the status it says it with. */
export const REFUSED = {
  key: { status: 401, body: { error: 'unauthorized' } },
  credit: { status: 402, body: { error: 'no_credit' } },
  busy: { status: 429, body: { error: 'rate_limited' } },
  broken: { status: 502, body: { error: 'no_reading' } },
} as const satisfies Record<string, WireAnswer>

/** Answer one note, with the two names that say whose words were read. Given others, it answers something else. */
export function replyTo(note: SentNote, reading: Reading, names: Partial<Pick<SentNote, 'noteId' | 'revision'>> = {}): WireAnswer {
  const { noteId, revision } = { ...note, ...names }
  return { status: 200, body: { noteId, revision, reading: written(reading, note) } }
}

/** The owner's own service, answering at the app's own address. */
export function relay(origin: Origin): Protocol {
  return {
    listen: handler => origin.on(PATH, handler),
    noteIn,
    reply: replyTo,
    switchedOn: {
      'pulse:interpreter': 'relay',
      'pulse:interpreterAddress': origin.url,
      'pulse:interpreterKey': FAKE_KEY,
    },
  }
}

/** As strict as a service that is paid by the request would be. */
function noteIn({ method, headers, body }: WireRequest): SentNote | WireAnswer {
  if (method !== 'POST') return { status: 405, body: { error: 'method_not_allowed' } }
  if (headers.authorization !== `Bearer ${FAKE_KEY}`) return REFUSED.key
  if (!headers['content-type']?.startsWith('application/json')) return { status: 415, body: { error: 'unsupported_media_type' } }
  const sent = JSON.parse(body) as Record<string, unknown>
  const { format, version, noteId, revision, text, day } = sent
  const readable = [noteId, revision, text, day].every(part => typeof part === 'string' && part.length > 0)
  if (format !== FORMAT || version !== VERSION || !readable) return { status: 400, body: { error: 'unreadable' } }
  return { noteId, revision, text, day } as SentNote
}

// ============================================================================
// A reading, written out
// ============================================================================

const unstated = { extent: 'unstated', from: null, to: null }
const on = (day: string | undefined) => (day === undefined ? unstated : { extent: 'day', from: day, to: null })

/** Days named one by one are said one by one. A stretch is one statement about all of it. */
function daysSaid({ days = [], every }: Stated): unknown[] {
  if (every !== undefined) return [{ extent: 'every-day', from: every[0], to: every[1] }]
  return days.length === 0 ? [unstated] : days.map(on)
}

/** All five lists, empty where the words say nothing of the kind. */
function written(reading: Reading, { text, day }: SentNote): Record<string, unknown[]> {
  const { stated = [], mentioned = [], intended = [], morning = [], contexts = [], undertakings = [] } = reading
  return {
    observations: [
      ...stated.flatMap(said =>
        daysSaid(said).map(when => ({
          goalId: said.goalId,
          alsoPossible: said.orPerhaps ?? [],
          state: said.state === 'missed' ? 'not-done' : 'done',
          basis: said.sure === false ? 'implied' : 'stated',
          when,
          times: said.times ?? null,
          amount: said.amount === undefined ? null : { total: false, ...said.amount },
          wording: said.wording ?? text,
        }))
      ),
      ...mentioned.map(({ goalId, day: named, wording }) => ({
        goalId,
        alsoPossible: [],
        state: 'done',
        basis: 'mentioned',
        when: on(named),
        times: null,
        amount: null,
        wording,
      })),
    ],
    intentions: intended.map(({ goalId = null, day: meant, wording }) => ({ goalId, when: on(meant), wording })),
    morning: morning.length === 0 ? [] : [{ partIds: morning, day, wording: text }],
    contexts: contexts.map(({ through = null, ...said }) => ({ ...said, to: through })),
    commitments: undertakings.map(({ dueDay = null, dueTime = null, ...said }) => ({ ...said, dueDay, dueTime })),
  }
}
