/**
 * Puts a scenario onto a disposable device, the way it would have got there.
 *
 * The journal goes into `journalCache` as fetched files, so the app's own
 * hydrate parses and folds it. The calendar goes into `contentCache` under its
 * namespaced key, beside the sync scalars a completed sync leaves. Nothing is
 * written to `state`: that store is a shortcut the app keeps for itself, and a
 * fixture that filled it in would be asserting the fold's answer rather than
 * asking for it.
 *
 * The app creates the database. This opens it afterwards with no version and
 * refuses to go on if a store it needs is not there, so a schema change breaks
 * loudly here instead of being quietly undone by a harness with an old idea of
 * it.
 */

import { test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { blobSha } from './github'
import { journalFiles } from './journal'
import type { JournalEvent } from './journal'
import type { FakeMirror } from './mirror'
import type { Wire } from './wire'

export interface Scenario {
  /** For a failure message and a screenshot's file name. */
  name: string
  /** What the clock says when the app opens, epoch ms. */
  at: number
  events: readonly JournalEvent[]
  mirror?: FakeMirror
  /** Extra device-local scalars. */
  meta?: Readonly<Record<string, unknown>>
  /**
   * Which tokens the device holds. Both are the obvious fake below; with either
   * one present the matching half of GitHub answers from `wire.github`.
   */
  tokens?: { journal?: boolean; mirror?: boolean }
}

/** Not shaped like a real token on purpose: a secret scanner must never have to wonder. */
export const FAKE_TOKEN = 'synthetic-token-for-browser-tests'

/** The calendar mirror repo's head commit, for a device that is already at it. */
const MIRROR_HEAD = 'c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00'

/**
 * A page of this origin that is not the app. Seeding happens here, where no app
 * code holds the database open, reads it half written, or writes back over it.
 */
const QUIET_PAGE = '/boot.js'

interface StoreWrite {
  store: string
  /** Present for a store with out-of-line keys. */
  key?: string | string[]
  value: unknown
}

/** Wait for React's first commit, whichever view it draws. */
export async function appReady(page: Page): Promise<void> {
  await page.locator('#root > *').first().waitFor({ state: 'attached' })
}

/**
 * Open an address. `goQuiet` opens the page that is not the app.
 *
 * This build of WebKit sometimes answers the navigation with "WebKit
 * encountered an internal error" and nothing else, on a static file, before the
 * step being tested has begun. That one message, here, is tried once more and
 * written to the test's annotations, so that it can be counted. Anything else,
 * and the same thing twice, fails.
 */
async function openOnce(page: Page, route: string): Promise<void> {
  try {
    await page.goto(route)
  } catch (error) {
    if (!String(error).includes('WebKit encountered an internal error')) throw error
    test.info().annotations.push({ type: 'webkit internal error', description: `on ${route}, tried once more` })
    await page.goto(route)
  }
}

const goQuiet = (page: Page): Promise<void> => openOnce(page, QUIET_PAGE)

/** Open the app at a route as a fresh document load — never a hash change. */
export async function launch(page: Page, route = '/'): Promise<void> {
  await goQuiet(page)
  await openOnce(page, route)
  await appReady(page)
}

/**
 * Own the clock from `at` onward. Minutes keep ticking at their real rate, in
 * this page and in every later page and reload of the same context.
 */
export async function startClock(page: Page, at: number): Promise<void> {
  await page.clock.install({ time: at })
}

/**
 * Move `Date` to `at` and leave everything else alone: timers, animation frames
 * and `performance` stay the browser's own.
 *
 * For measuring motion, and only for that. The day cannot be jumped under this
 * clock, and it has to be chosen before the first page is opened.
 */
export async function startWallClock(page: Page, at: number): Promise<void> {
  await page.addInitScript(offset => {
    const Real = Date
    const shifted = () => Real.now() + offset
    globalThis.Date = new Proxy(Real, {
      construct: (target, given) => Reflect.construct(target, given.length === 0 ? [shifted()] : given),
      apply: () => new Real(shifted()).toString(),
      get: (target, key) => (key === 'now' ? shifted : Reflect.get(target, key)),
    })
  }, at - Date.now())
}

/**
 * Jump to an instant, as if the lid had been closed until then: every timer
 * that came due fires once.
 */
export async function jumpTo(page: Page, at: number): Promise<void> {
  const now = await page.evaluate(() => Date.now())
  if (at < now) throw new Error('the clock only jumps forward')
  await page.clock.fastForward(at - now)
}

function writesFor(scenario: Scenario): StoreWrite[] {
  const writes: StoreWrite[] = []
  for (const { path, text } of journalFiles(scenario.events)) {
    writes.push({ store: 'journalCache', value: { path, text, sha: blobSha(text), fetchedAt: scenario.at } })
  }
  const meta: Record<string, unknown> = { ...scenario.meta }
  if (scenario.mirror !== undefined) {
    const { text, fetchedAt } = scenario.mirror
    writes.push({
      store: 'contentCache',
      value: { path: 'calendar-data:events.json', text, sha: blobSha(text), fetchedAt },
    })
    meta['gitread:calendar-data:fetchedAt'] = fetchedAt
    meta['gitread:calendar-data:headSha'] = MIRROR_HEAD
  }
  if (scenario.tokens?.journal) meta.token = FAKE_TOKEN
  if (scenario.tokens?.mirror) meta.newslettersToken = FAKE_TOKEN
  for (const [key, value] of Object.entries(meta)) writes.push({ store: 'meta', key, value })
  return writes
}

/**
 * Which database a store is in. A capture that is not a note yet has one to
 * itself, so that the previous build can still open the other.
 */
function databaseOf(store: string): string {
  return store === 'pendingAudio' ? 'meridian-capture' : 'meridian'
}

/** Write rows into the app's own database, in stores the app has already created. */
export async function writeStores(page: Page, writes: StoreWrite[]): Promise<void> {
  if (writes.length === 0) return
  const names = new Set(writes.map(write => databaseOf(write.store)))
  if (names.size > 1) {
    for (const name of names) await writeStores(page, writes.filter(write => databaseOf(write.store) === name))
    return
  }
  await page.evaluate(async ([rows, database]) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(database)
      // Firing at all means the app never made this database.
      request.onupgradeneeded = () => {
        request.transaction?.abort()
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(new Error('the app has not created its database yet'))
    })
    try {
      const stores = [...new Set(rows.map(row => row.store))]
      const missing = stores.filter(store => !db.objectStoreNames.contains(store))
      if (missing.length > 0) throw new Error(`the app's database has no store named ${missing.join(', ')}`)
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? new Error('the seed was rolled back'))
        for (const { store, key, value } of rows) {
          if (key === undefined) tx.objectStore(store).put(value)
          else tx.objectStore(store).put(value, key)
        }
      })
    } finally {
      db.close()
    }
  }, [writes, [...names][0]] as const)
}

/** Every record of one store, for asking what is durable rather than what is on screen. */
export async function readStore<T = unknown>(page: Page, store: string): Promise<{ key: string; value: T }[]> {
  return page.evaluate(async ([name, database]) => {
    // Never the one to create it: the app would then find it without its store.
    const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
      let missing = false
      const request = indexedDB.open(database)
      request.onupgradeneeded = () => {
        missing = true
        request.transaction?.abort()
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = event => {
        event.preventDefault()
        if (missing) resolve(null)
        else reject(request.error)
      }
    })
    if (db === null) return []
    try {
      return await new Promise<{ key: string; value: T }[]>((resolve, reject) => {
        const rows: { key: string; value: T }[] = []
        const request = db.transaction(name, 'readonly').objectStore(name).openCursor()
        request.onsuccess = () => {
          const cursor = request.result
          if (cursor === null) {
            resolve(rows)
            return
          }
          rows.push({ key: String(cursor.primaryKey), value: cursor.value as T })
          cursor.continue()
        }
        request.onerror = () => reject(request.error)
      })
    } finally {
      db.close()
    }
  }, [store, databaseOf(store)] as const)
}

/**
 * Keep one store busy, the way slow storage does: every write to it waits.
 *
 * Call it on a second page of the same device. Resolves once the store is held;
 * the hold ends by itself after `forMs`.
 */
export async function holdStore(page: Page, store: string, forMs: number): Promise<void> {
  await page.evaluate(
    ([name, lasts, database]) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(database as string)
        request.onupgradeneeded = () => request.transaction?.abort()
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const until = performance.now() + (lasts as number)
          const held = request.result.transaction(name as string, 'readwrite').objectStore(name as string)
          // A transaction lives as long as it is asked for something.
          const again = () => {
            if (performance.now() < until) held.count().onsuccess = again
          }
          held.count().onsuccess = () => {
            resolve()
            again()
          }
        }
      }),
    [store, forMs, databaseOf(store)] as const
  )
}

export interface QueuedEvent {
  id: string
  seq: number
  type: 'upsert' | 'delete'
  entity: string
  entityId: string
  fields?: Record<string, unknown>
}

/** What is durable and not yet backed up, in the order it was written. The store itself is in id order. */
export async function queuedEvents(page: Page): Promise<QueuedEvent[]> {
  const rows = await readStore<QueuedEvent>(page, 'outbox')
  return rows.map(row => row.value).sort((a, b) => a.seq - b.seq)
}

/** One device-local scalar, or undefined. */
export async function readMeta<T = unknown>(page: Page, key: string): Promise<T | undefined> {
  return (await readStore<T>(page, 'meta')).find(row => row.key === key)?.value
}

/**
 * Seed a scenario and open the app on it.
 *
 * The app is loaded once, empty, to make its database; the scenario is written
 * from a quiet page; then `route` is opened cold, so the first paint is the
 * first paint of a device that already held this data.
 */
export async function seed(
  page: Page,
  wire: Wire,
  scenario: Scenario,
  route = '/',
  clock: (page: Page, at: number) => Promise<void> = startClock
): Promise<void> {
  await clock(page, scenario.at)
  await page.goto('/')
  await appReady(page)
  // The first frame does not wait for storage, and leaving too soon leaves none behind.
  await page.waitForFunction(async () => (await indexedDB.databases()).some(({ name, version }) => name === 'meridian' && (version ?? 0) > 0))

  if (scenario.tokens?.journal || scenario.tokens?.mirror) {
    const github = wire.connectGitHub()
    if (scenario.tokens.journal) {
      for (const { path, text } of journalFiles(scenario.events)) github.files.set(path, text)
    }
    if (scenario.tokens.mirror && scenario.mirror !== undefined) {
      github.calendar = { head: MIRROR_HEAD, text: scenario.mirror.text }
    }
  }

  await goQuiet(page)
  await writeStores(page, writesFor(scenario))
  await page.goto(route)
  await appReady(page)
}
