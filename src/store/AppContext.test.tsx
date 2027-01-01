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
    getPacks: async (...args: Parameters<typeof actual.getPacks>) => {
      if (store.refuses) throw new Error('the local store would not open')
      return actual.getPacks(...args)
    },
  }
})

import { createElement } from 'react'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { GITHUB_API_BASE, GITHUB_OWNER, GITHUB_REPO } from '../lib/github'
import { closeDb, enqueue, outboxSize, setToken } from '../lib/db'
import { resetSession } from '../lib/entities'
import { createTowerItem, deleteTowerItem } from '../services/data'
import { FLUSH_DEBOUNCE_MS, installSyncTriggers } from '../lib/sync'
import { AppProvider, useApp } from './AppContext'

const TOKEN = 'test-token-not-a-real-pat'
const REPO_BASE = `${GITHUB_API_BASE}/repos/${GITHUB_OWNER}/${GITHUB_REPO}`
const TODAY = new Date()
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

function itemEvent(id: string, text: string) {
  return {
    id,
    seq: 1,
    device: 'other-device',
    ts: Date.now() - 1_000,
    entity: 'towerItem',
    entityId: id,
    type: 'upsert' as const,
    fields: { text, status: 'active', created_at: '2027-01-01T00:00:00Z', last_touched: '2027-01-01T00:00:00Z' },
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

/** Renders the commitments the provider is holding. */
function TowerProbe() {
  const { state } = useApp()
  return createElement('div', { 'data-testid': 'tower' }, state.tower.map((item) => item.text).join('|'))
}

/**
 * A button that makes one real edit through the provider, once it has read the
 * store. It was a tick in the old checklist, which is not the provider's now.
 */
function EditingProbe() {
  const { records, addTowerItem } = useApp()
  return createElement(
    'button',
    {
      'data-testid': 'edit',
      disabled: records !== 'ready',
      // A write cut off when the test takes the database away is not this test's to report.
      onClick: () => void addTowerItem({ text: 'Order lantern paper' }).catch(() => undefined),
    },
    'edit'
  )
}

/** What the provider hands out, once the store has answered it one way or the other. */
async function open() {
  const { result } = renderHook(useApp, { wrapper: AppProvider })
  await waitFor(() => expect(result.current.records).not.toBe('loading'))
  return result
}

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
        itemEvent('from-the-repo', 'Written elsewhere')
      )}\n`,
    })

    render(createElement(AppProvider, null, createElement(TowerProbe, null)))

    // Nothing but the pull can put this label on screen: the local store starts
    // empty, and a provider that never pulls has nothing to show.
    await waitFor(() => {
      expect(screen.getByTestId('tower')).toHaveTextContent('Written elsewhere')
    })
    expect(syncCalls.syncDown).toBeGreaterThan(0)
  })

  it('syncs when the tab comes back to the foreground', async () => {
    await setToken(TOKEN)
    const remote = fakeGitHub()
    await enqueue([itemEvent('queued', 'Queued edit')])

    render(createElement(AppProvider, null, createElement(TowerProbe, null)))
    await waitFor(() => {
      expect(screen.getByTestId('tower')).toBeInTheDocument()
    })
    expect(syncCalls.installSyncTriggers).toBeGreaterThan(0)

    window.dispatchEvent(new Event('focus'))

    // Well inside the debounce, so only a real trigger can explain this push.
    await until(() => remote.puts.length === 1, 'the foreground push', 2_000)
    // GitHub has it before the outbox lets go: the file is kept here in between.
    await waitFor(async () => expect(await outboxSize()).toBe(0))
  })

  it('pushes an edit on its own, with no foreground event at all', async () => {
    await setToken(TOKEN)
    const remote = fakeGitHub()

    render(createElement(AppProvider, null, createElement(EditingProbe, null)))
    await waitFor(() => {
      expect(screen.getByTestId('edit')).toBeEnabled()
    })

    const scheduledOnMount = syncCalls.scheduleFlush
    expect(scheduledOnMount).toBeGreaterThan(0)

    fireEvent.click(screen.getByTestId('edit'))
    await waitFor(async () => {
      expect(await outboxSize()).toBe(1)
    })
    expect(syncCalls.scheduleFlush).toBeGreaterThan(scheduledOnMount)

    // Real time, on purpose. Nothing is dispatched here: if the provider does
    // not schedule its own flush after an edit, nothing ever pushes.
    await until(() => remote.puts.length === 1, 'the self-scheduled push', FLUSH_DEBOUNCE_MS + 4_000)
    await waitFor(async () => expect(await outboxSize()).toBe(0))
    // The debounce is real time, so this one test has to outlast it.
  }, FLUSH_DEBOUNCE_MS + 10_000)
})

// ============================================================================
// A reload has to make deletions disappear
// ============================================================================

describe('something taken away elsewhere', () => {
  it('is gone here too', async () => {
    const item = await createTowerItem({ text: 'Order lantern paper' })
    render(createElement(AppProvider, null, createElement(TowerProbe, null)))
    await waitFor(() => expect(screen.getByTestId('tower')).toHaveTextContent('Order lantern paper'))

    await deleteTowerItem(item.id)

    await waitFor(() => expect(screen.getByTestId('tower')).toBeEmptyDOMElement())
  })
})

describe('a store that will not answer', () => {
  it('is not an empty one, and says so until it does', async () => {
    await createTowerItem({ text: 'Order lantern paper' })
    store.refuses = true
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const app = await open()
    expect(app.current.records).toBe('failed')

    store.refuses = false
    await act(() => app.current.rereadRecords())
    expect(app.current.records).toBe('ready')
    expect(app.current.state.tower.map((item) => item.text)).toEqual(['Order lantern paper'])
  })

  it('takes nothing away that had been read before', async () => {
    await createTowerItem({ text: 'Order lantern paper' })
    const app = await open()
    store.refuses = true
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await act(() => app.current.rereadRecords())

    expect(app.current.records).toBe('behind')
    expect(app.current.state.tower.map((item) => item.text)).toEqual(['Order lantern paper'])
  })
})

/** The ten habits are not the provider's to bring back any more: it holds none. Where they could be is `services/oldChecklist.test.ts`. */
describe('a device nobody has used', () => {
  it('is read, found to hold nothing, and written nothing', async () => {
    await open()
    expect(await outboxSize()).toBe(0)
  })
})
