import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The wiring between the provider and the sync module.
 *
 * Every test here fails if a single line of that wiring is removed: the
 * triggers effect, the debounce effect, the pull on open, and the reload that
 * has to follow a pull. The module is wrapped rather than replaced, so the
 * counts and the real behaviour are checked by the same run.
 */
const syncCalls = vi.hoisted(() => ({ installSyncTriggers: 0, scheduleFlush: 0, syncDown: 0 }))

vi.mock('../lib/sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/sync')>()
  return {
    ...actual,
    installSyncTriggers: (...args: Parameters<typeof actual.installSyncTriggers>) => {
      syncCalls.installSyncTriggers += 1
      return actual.installSyncTriggers(...args)
    },
    scheduleFlush: (...args: Parameters<typeof actual.scheduleFlush>) => {
      syncCalls.scheduleFlush += 1
      return actual.scheduleFlush(...args)
    },
    syncDown: (...args: Parameters<typeof actual.syncDown>) => {
      syncCalls.syncDown += 1
      return actual.syncDown(...args)
    },
  }
})

/** The store on the morning it will not answer. Off everywhere else. */
const store = vi.hoisted(() => ({ refuses: false }))

vi.mock('../services/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/data')>()
  return {
    ...actual,
    getHabits: async (...args: Parameters<typeof actual.getHabits>) => {
      if (store.refuses) throw new Error('the local store would not open')
      return actual.getHabits(...args)
    },
  }
})

import { createElement } from 'react'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { GITHUB_API_BASE, GITHUB_OWNER, GITHUB_REPO } from '../lib/github'
import { closeDb, enqueue, outboxSize, setToken } from '../lib/db'
import { resetSession } from '../lib/entities'
import { createHabit, deleteHabit, getHabits, toggleCompletion, upsertDailyEntry } from '../services/data'
import { FLUSH_DEBOUNCE_MS, installSyncTriggers } from '../lib/sync'
import { AppProvider, useApp } from './AppContext'
import { LEGACY_HABITS } from '../types'
import type { MitCategory } from '../types'

const TOKEN = 'test-token-not-a-real-pat'
const REPO_BASE = `${GITHUB_API_BASE}/repos/${GITHUB_OWNER}/${GITHUB_REPO}`
const TODAY = new Date()
const TODAY_ISO = `${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, '0')}-${String(
  TODAY.getDate()
).padStart(2, '0')}`
const CURRENT_MONTH = TODAY.toISOString().slice(0, 7)

// ============================================================================
// A fake remote, just enough of the contents API for one journal file
// ============================================================================

function encode(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function decode(data: string): string {
  const binary = atob(data)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function response(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: async () => body,
  } as unknown as Response
}

function fakeGitHub(files: Record<string, string> = {}) {
  const stored = new Map<string, { text: string; sha: string }>()
  let shaCount = 0
  const nextSha = () => {
    shaCount += 1
    return `sha${shaCount}`
  }
  for (const [path, text] of Object.entries(files)) stored.set(path, { text, sha: nextSha() })

  const control = { puts: [] as { path: string; text: string }[] }

  const handler = async (input: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET'
    const suffix = input.slice(REPO_BASE.length)
    const path = suffix.startsWith('/contents/')
      ? decodeURIComponent(suffix.slice('/contents/'.length))
      : ''

    if (path === 'journal' && method === 'GET') {
      return response(
        200,
        [...stored.entries()].map(([full, file]) => ({
          name: full.slice('journal/'.length),
          path: full,
          sha: file.sha,
          type: 'file',
        }))
      )
    }
    if (method === 'GET') {
      const file = stored.get(path)
      if (file === undefined) return response(404, { message: 'Not Found' })
      return response(200, { content: encode(file.text), encoding: 'base64', sha: file.sha })
    }
    if (method === 'PUT') {
      const body = init?.body === undefined ? null : (JSON.parse(init.body) as Record<string, unknown>)
      const text = decode(String(body?.content ?? ''))
      control.puts.push({ path, text })
      stored.set(path, { text, sha: nextSha() })
      return response(200, { content: { sha: nextSha() } })
    }
    return response(405, { message: 'not implemented' })
  }

  vi.stubGlobal('fetch', vi.fn(handler))
  return control
}

function habitEvent(id: string, label: string) {
  return {
    id,
    seq: 1,
    device: 'other-device',
    ts: Date.now() - 1_000,
    entity: 'habit',
    entityId: id,
    type: 'upsert' as const,
    fields: { label, sort_order: 0 },
  }
}

async function until(predicate: () => boolean, label: string, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

// ============================================================================
// Probes
// ============================================================================

/** Renders the habit labels the provider is holding, one per line. */
function HabitProbe() {
  const { state } = useApp()
  return createElement(
    'div',
    { 'data-testid': 'habits' },
    state.settings.habits.map((habit) => habit.label).join('|')
  )
}

/**
 * A button that makes one real edit through the provider, once it has read the
 * store. It used to tick the first habit on the list, which was there because
 * the provider put ten on it: the edit it makes now needs none of them.
 */
function TogglingProbe() {
  const { records, toggleHabit } = useApp()
  return createElement(
    'button',
    {
      'data-testid': 'toggle',
      disabled: records !== 'ready',
      onClick: () => toggleHabit(TODAY_ISO, 'habit-x'),
    },
    'toggle'
  )
}

/** Renders the ticked habits and the MITs for today. */
function DayProbe() {
  const { getDailyData } = useApp()
  const day = getDailyData(TODAY_ISO)
  const ticked = Object.entries(day.habits)
    .filter(([, on]) => on)
    .map(([id]) => id)
  const mits = (['work', 'self', 'family'] as MitCategory[]).flatMap((category) =>
    day.mit[category].map((item) => `${category}:${item.text}`)
  )
  return createElement(
    'div',
    null,
    createElement('span', { 'data-testid': 'ticked' }, ticked.join('|')),
    createElement('span', { 'data-testid': 'mits' }, mits.join('|'))
  )
}

/** What the provider hands out, once the store has answered it one way or the other. */
async function open() {
  const { result } = renderHook(useApp, { wrapper: AppProvider })
  await waitFor(() => expect(result.current.records).not.toBe('loading'))
  return result
}
const listed = (app: Awaited<ReturnType<typeof open>>) => app.current.state.settings.habits.map((habit) => habit.label)

// ============================================================================
// Lifecycle
// ============================================================================

beforeEach(() => {
  resetSession()
  store.refuses = false
  syncCalls.installSyncTriggers = 0
  syncCalls.scheduleFlush = 0
  syncCalls.syncDown = 0
})

afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  // Cancels any debounce a test left pending, so it cannot fire against a
  // database that is about to be deleted.
  installSyncTriggers()()
  vi.unstubAllGlobals()
  resetSession()
  await closeDb()
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian')
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'))
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'))
  })
})

// ============================================================================
// Sync wiring
// ============================================================================

describe('the provider and the sync module', () => {
  it('pulls on open and re-reads what the pull brought', async () => {
    await setToken(TOKEN)
    fakeGitHub({
      [`journal/${CURRENT_MONTH}.other-device.jsonl`]: `${JSON.stringify(
        habitEvent('from-the-repo', 'Written elsewhere')
      )}\n`,
    })

    render(createElement(AppProvider, null, createElement(HabitProbe, null)))

    // Nothing but the pull can put this label on screen: the local store starts
    // empty, and a provider that never pulls has nothing to show.
    await waitFor(() => {
      expect(screen.getByTestId('habits')).toHaveTextContent('Written elsewhere')
    })
    expect(syncCalls.syncDown).toBeGreaterThan(0)
  })

  it('syncs when the tab comes back to the foreground', async () => {
    await setToken(TOKEN)
    const remote = fakeGitHub()
    await enqueue([habitEvent('queued', 'Queued edit')])

    render(createElement(AppProvider, null, createElement(HabitProbe, null)))
    await waitFor(() => {
      expect(screen.getByTestId('habits')).toBeInTheDocument()
    })
    expect(syncCalls.installSyncTriggers).toBeGreaterThan(0)

    window.dispatchEvent(new Event('focus'))

    // Well inside the debounce, so only a real trigger can explain this push.
    await until(() => remote.puts.length === 1, 'the foreground push', 2_000)
    expect(await outboxSize()).toBe(0)
  })

  it('pushes an edit on its own, with no foreground event at all', async () => {
    await setToken(TOKEN)
    const remote = fakeGitHub()

    render(createElement(AppProvider, null, createElement(TogglingProbe, null)))
    await waitFor(() => {
      expect(screen.getByTestId('toggle')).toBeEnabled()
    })

    const scheduledOnMount = syncCalls.scheduleFlush
    expect(scheduledOnMount).toBeGreaterThan(0)

    fireEvent.click(screen.getByTestId('toggle'))
    await waitFor(async () => {
      expect(await outboxSize()).toBe(1)
    })
    expect(syncCalls.scheduleFlush).toBeGreaterThan(scheduledOnMount)

    // Real time, on purpose. Nothing is dispatched here: if the provider does
    // not schedule its own flush after an edit, nothing ever pushes.
    await until(() => remote.puts.length === 1, 'the self-scheduled push', FLUSH_DEBOUNCE_MS + 4_000)
    expect(await outboxSize()).toBe(0)
    // The debounce is real time, so this one test has to outlast it.
  }, FLUSH_DEBOUNCE_MS + 10_000)
})

// ============================================================================
// A reload has to make deletions disappear
// ============================================================================

describe('reloading the window', () => {
  /**
   * The real path: the queued edits go up on focus, the pull brings the file
   * back down, and only a pull that changed something makes the provider
   * re-read. Nothing here reaches into the provider.
   */
  function reload() {
    window.dispatchEvent(new Event('focus'))
  }

  it('drops a habit tick that was removed since the last read', async () => {
    await setToken(TOKEN)
    fakeGitHub()
    await toggleCompletion('habit-x', TODAY_ISO, true)

    render(createElement(AppProvider, null, createElement(DayProbe, null)))
    await waitFor(() => {
      expect(screen.getByTestId('ticked')).toHaveTextContent('habit-x')
    })

    // The other device untisked it. Locally that is a delete event, so the next
    // read simply does not mention the date at all.
    await toggleCompletion('habit-x', TODAY_ISO, false)
    reload()

    await waitFor(() => {
      expect(screen.getByTestId('ticked')).toBeEmptyDOMElement()
    })
  })
})

// ============================================================================
// An empty list of habits
// ============================================================================

/**
 * It used to have one answer — the ten habits the app came with — whatever the
 * reason the list was empty: a device that had never been used, a pull that
 * brought nothing, a store that would not open, and an owner who had put every
 * one of them away. Each test here fails if those ten come back.
 */
describe('a list of habits with nothing on it', () => {
  it('on a device nobody has used is empty because nothing was ever recorded', async () => {
    const app = await open()

    expect(app.current.records).toBe('ready')
    expect(app.current.habitList).toBe('uninitialised')
    expect(listed(app)).toEqual([])
    // And nothing was written on the owner's behalf to fill it.
    expect(await outboxSize()).toBe(0)
  })

  it('says it is not known until the store has answered', async () => {
    await createHabit({ label: 'Evening walk', category: 'health' })
    const said: string[] = []
    function First() {
      const { habitList } = useApp()
      if (said.at(-1) !== habitList) said.push(habitList)
      return null
    }

    render(createElement(AppProvider, null, createElement(First, null)))
    await waitFor(() => expect(said.at(-1)).toBe('listed'))

    // Never `uninitialised` on the way: that would be a statement, and for a
    // moment every launch would have made it.
    expect(said).toEqual(['loading', 'listed'])
  })

  it('stays empty after a sync that finds nothing at all', async () => {
    await setToken(TOKEN)
    fakeGitHub()
    const app = await open()

    window.dispatchEvent(new Event('focus'))
    // Once for the launch and once for coming back to it.
    await until(
      () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/contents/journal')).length > 1,
      'both pulls'
    )

    expect(app.current.habitList).toBe('uninitialised')
    expect(listed(app)).toEqual([])
  })

  it('stays empty after a sync that brings everything except habits', async () => {
    await setToken(TOKEN)
    const { id, ...rest } = habitEvent('a-theme', '')
    fakeGitHub({
      [`journal/${CURRENT_MONTH}.other-device.jsonl`]: `${JSON.stringify({
        ...rest,
        id,
        entity: 'yearTheme',
        entityId: '2027',
        fields: { year: 2027, theme: 'A made-up theme' },
      })}\n`,
    })
    const app = await open()

    // The re-read that follows a pull is where the ten used to come back.
    await waitFor(() => expect(app.current.getYearTheme(2027)).toBe('A made-up theme'))
    expect(app.current.habitList).toBe('uninitialised')
    expect(listed(app)).toEqual([])
  })

  it('stays empty once every habit has been put away, and keeps every one of them', async () => {
    const walk = await createHabit({ label: 'Evening walk', category: 'health' })
    const pages = await createHabit({ label: 'Ten pages', category: 'learning' })
    await toggleCompletion(walk.id, TODAY_ISO, true)
    await deleteHabit(walk.id)
    await deleteHabit(pages.id)

    const app = await open()

    expect(app.current.habitList).toBe('empty')
    expect(listed(app)).toEqual([])
    // Put away is not deleted: the same two, under the same ids, and the tick.
    const kept = await getHabits(true)
    expect(kept.map(({ id, label }) => [id, label])).toEqual([
      [walk.id, 'Evening walk'],
      [pages.id, 'Ten pages'],
    ])
    expect(app.current.getDailyData(TODAY_ISO).habits).toEqual({ [walk.id]: true })
    expect(app.current.getHabitLabel(walk.id)).toBe('Evening walk')
  })

  it('stays empty when the last one is put away while the app is open', async () => {
    const walk = await createHabit({ label: 'Evening walk', category: 'health' })
    const app = await open()
    expect(app.current.habitList).toBe('listed')

    // What Settings does: the store first, and then the list.
    await deleteHabit(walk.id)
    act(() => app.current.updateHabits([]))

    expect(app.current.habitList).toBe('empty')
    // And an old day can still say what it was.
    expect(app.current.getHabitLabel(walk.id)).toBe('Evening walk')
  })
})

describe('a store that will not answer', () => {
  it('is not an empty one, and says so until it does', async () => {
    await createHabit({ label: 'Evening walk', category: 'health' })
    store.refuses = true
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const app = await open()

    expect(app.current.records).toBe('failed')
    expect(app.current.habitList).toBe('failed')
    expect(listed(app)).toEqual([])

    store.refuses = false
    await act(() => app.current.rereadRecords())

    expect(app.current.records).toBe('ready')
    expect(app.current.habitList).toBe('listed')
    expect(listed(app)).toEqual(['Evening walk'])
  })

  it('takes nothing away that had been read before', async () => {
    await createHabit({ label: 'Evening walk', category: 'health' })
    const app = await open()
    store.refuses = true
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await act(() => app.current.rereadRecords())

    expect(app.current.records).toBe('behind')
    expect(app.current.habitList).toBe('listed')
    expect(listed(app)).toEqual(['Evening walk'])
  })
})

// ============================================================================
// What old days say
// ============================================================================

describe('a day from before', () => {
  // A device whose owner never changed the ten ticked them without ever storing
  // them. Their names are still needed, and that is all that is left of them.
  it.each(LEGACY_HABITS)('ticked $label without ever storing it, and still says so', async ({ id, label }) => {
    await toggleCompletion(id, '2026-01-10', true)

    const app = await open()

    expect(app.current.getDailyData('2026-01-10').habits).toEqual({ [id]: true })
    expect(app.current.getHabitLabel(id)).toBe(label)
    // A name for an old tick, and not an obligation for today.
    expect(listed(app)).toEqual([])
    expect(app.current.habitList).toBe('empty')
  })

  it("is called what the owner called it, where the owner's name and the old one differ", async () => {
    const [{ id }] = LEGACY_HABITS
    await enqueue([{ ...habitEvent(id, 'A name of my own'), fields: { label: 'A name of my own', archived_at: '2026-06-01T00:00:00Z' } }])
    const app = await open()
    expect(app.current.getHabitLabel(id)).toBe('A name of my own')
  })

  it('has its id when nothing here ever knew it, and no name made up for it', async () => {
    const app = await open()
    expect(app.current.getHabitLabel('2b7c-not-here')).toBe('2b7c-not-here')
  })

  // Two weeks were read and no more, so a day from January opened blank, as if
  // nothing had been recorded on it.
  it('can be read however old it is', async () => {
    const walk = await createHabit({ label: 'Evening walk', category: 'health' })
    await toggleCompletion(walk.id, '2019-03-04', true)
    await upsertDailyEntry('2019-03-04', { reflection: 'a made-up evening' })

    const app = await open()

    expect(app.current.getDailyData('2019-03-04')).toMatchObject({
      habits: { [walk.id]: true },
      reflection: 'a made-up evening',
    })
  })
})
