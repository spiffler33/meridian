/** Local history only. Saved notes go through the injected reader once. */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const scheduleFlushMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/sync', () => ({ scheduleFlush: scheduleFlushMock }));

const codePulseMock = vi.hoisted(() => vi.fn());
vi.mock('../services/coder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/coder')>();
  return { ...actual, codePulse: codePulseMock };
});

/**
 * A gate on the hook's first read of the store, so a test can put a capture
 * inside the window between a refresh reading the store and that refresh
 * reaching the list. Everything else in `data` stays real.
 */
const readGate = vi.hoisted(() => ({ hold: null as Promise<void> | null, entered: null as (() => void) | null }));
vi.mock('../services/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/data')>();
  return {
    ...actual,
    getPulses: async () => {
      const rows = await actual.getPulses();
      const hold = readGate.hold;
      if (hold) {
        readGate.hold = null;
        readGate.entered?.();
        await hold;
      }
      return rows;
    },
  };
});

import { closeDb, enqueue } from '../lib/db';
import { ENTITY, resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import { usePulses } from './usePulses';
import { CODER_REV } from '../services/coder';
import type { Coding } from '../services/coder';
import { announceCaptureChanged } from '../pulse/changes';
import { createPulse, getPulses } from '../services/data';

const DAY = '2026-08-28';
const ZONE = 'America/Los_Angeles';

// Frozen so a `capture()` call's real-clock write (`createPulse` stamps `at`
// via `nowIso()`) cannot land on a different calendar day than DAY once the
// wall clock crosses local midnight mid-run. Noon UTC sits safely inside
// 2026-08-28 in ZONE and in the host machine's own local zone alike.
const NOW = new Date('2026-08-28T12:00:00.000Z');

const SAMPLE_CODING: Coding = {
  signal: 'note',
  domain: null,
  activity: null,
  people: [],
  span: { start: '2026-08-28T09:00:00.000Z', end: null, approx: false },
  links: { eventId: null },
  nutrition: null,
  corrections: [],
  coderRev: CODER_REV,
  effects: [],
  vocabProposal: null,
};

/** A coder that has been reached and will never answer. It cannot write. */
const NEVER = () => new Promise<Coding | null>(() => undefined);

/** How many coder calls this line drew — never the spy's total (see the note above). */
function codedTimes(line: string): number {
  return (codePulseMock.mock.calls as Array<[string]>).filter(([text]) => text === line).length;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  resetSession();
  scheduleFlushMock.mockClear();
  codePulseMock.mockReset();
  readGate.hold = null;
  readGate.entered = null;
});

afterEach(async () => {
  vi.useRealTimers();
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});


describe('one reader owns analysis', () => {
  it('delivers a durable typed line once even if the reader never settles', async () => {
    const read = vi.fn(() => new Promise<void>(() => undefined));
    const { result } = renderHook(() => usePulses(DAY, ZONE, read));
    await waitFor(() => expect(result.current.known).toBe(true));
    await act(async () => { expect(await result.current.capture('one line')).toBe(true); });
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(expect.objectContaining({text:'one line'}));
    expect(result.current.today.map(row => row.text)).toEqual(['one line']);
    expect(codePulseMock).not.toHaveBeenCalled();
    expect(scheduleFlushMock).toHaveBeenCalled();
  });
  it('never sends the backlog on mount, focus or remount', async () => {
    await createPulse('left waiting');
    const read = vi.fn();
    const view = renderHook(() => usePulses(DAY, ZONE, read));
    await waitFor(() => expect(view.result.current.today).toHaveLength(1));
    view.unmount();
    vi.setSystemTime(new Date(NOW.getTime()+600000));
    const other = renderHook(() => usePulses(DAY, ZONE, read));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(other.result.current.today).toHaveLength(1));
    expect(read).not.toHaveBeenCalled();
    expect(codePulseMock).not.toHaveBeenCalled();
  });
});

describe('a capture is never lost to a refresh that started before it (D8)', () => {
  it('keeps a line captured while the store was being read, instead of replacing the list with the older read', async () => {
    const STORED = 'already in the store';
    const CAPTURED = 'the line that must not vanish';
    // One pulse already in the store, left uncoded, and a coder that never
    // answers: the mount's sweep parks on it, so nothing after the held read
    // can quietly repair the list and hide the clobber.
    await enqueue([
      {
        id: 'e1',
        device: 'a',
        seq: 1,
        ts: Date.parse('2026-08-28T08:00:00.000Z'),
        type: 'upsert',
        entity: ENTITY.pulse,
        entityId: 'p1',
        fields: { text: STORED, at: '2026-08-28T08:00:00.000Z' },
      } satisfies JournalEvent,
    ]);
    const releaseCoder: Array<() => void> = [];
    codePulseMock.mockImplementation((text: string) =>
      text === STORED || text === CAPTURED
        ? new Promise<Coding | null>((resolve) => {
            releaseCoder.push(() => resolve(null));
          })
        : NEVER()
    );

    // The mount's read is held open once it has seen the store: it will reach
    // the list only after the capture below has landed in it.
    let release: (() => void) | undefined;
    const entered = new Promise<void>((resolve) => {
      readGate.entered = resolve;
    });
    readGate.hold = new Promise<void>((resolve) => {
      release = resolve;
    });

    // Every list the page was ever drawn with. A line that goes and is put back
    // a moment later by another read has still gone.
    const drawn: string[][] = [];
    const { result } = renderHook(() => {
      const pulses = usePulses(DAY, ZONE);
      drawn.push(pulses.today.map((row) => row.text));
      return pulses;
    });
    await act(async () => {
      await entered;
    });

    await act(async () => {
      await result.current.capture(CAPTURED);
    });
    // It used to be the only one here until the held read came back. Saving it
    // is a change of session, and the page reads again for those now, so the
    // other may be here already. What may never happen is the same: at no point
    // is this line not on the page.
    expect(result.current.today.map((row) => row.text)).toContain(CAPTURED);
    const since = drawn.length;

    await act(async () => {
      release?.();
      await entered;
      // Long enough for the older answer to reach the list, if it can, and not
      // for another read to come and put it right: `act` draws once, at its end.
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    });
    for (const list of drawn.slice(since - 1)) expect(list).toContain(CAPTURED);

    // "Your line disappeared" is the one failure capture must not have: the
    // held read predates it, and the store's answer for everything else must
    // not take it off the screen.
    await waitFor(() => {
      expect(result.current.today.map((row) => row.text)).toEqual([STORED, CAPTURED]);
    });

    expect(codePulseMock).not.toHaveBeenCalled();
    releaseCoder.forEach((resolve) => resolve());
  });
});

describe('a write that already landed is never re-reported as lost (F6)', () => {
  it('does not resolve false — or drop the row — when scheduleFlush throws after the save', async () => {
    const LINE = 'saved before the flush blew up';
    scheduleFlushMock.mockImplementationOnce(() => {
      throw new Error('scheduleFlush exploded');
    });

    const { result } = renderHook(() => usePulses(DAY, ZONE));
    await waitFor(() => expect(result.current.today).toEqual([]));

    // The old shape put scheduleFlush() inside createPulse's own try, so its
    // throw landed in the catch built for "the write never happened" and
    // capture() answered false — the caller hands the text back, and a
    // second Enter makes a duplicate pulse for the one line the owner said
    // once. The fix narrows that try to the write alone, so a scheduleFlush
    // failure propagates instead of being reported as a lost save.
    await act(async () => {
      await expect(result.current.capture(LINE)).rejects.toThrow('scheduleFlush exploded');
    });

    // The save landed regardless — this is the whole reason `false` would
    // have been the wrong answer.
    await waitFor(async () => {
      expect((await getPulses()).some((row) => row.text === LINE)).toBe(true);
    });
  });
});

/**
 * One uncoded pulse already on the device before the page opens.
 *
 * Each test names its own id. A coder that never answers, in a test above,
 * leaves the id it was asked about in flight for the rest of the file, and the
 * sweep is right to leave an id in flight alone.
 */
async function already(id: string, text: string, at = '2026-08-28T08:00:00.000Z') {
  await enqueue([
    {
      id: `e-${id}`,
      device: 'a',
      seq: 1,
      ts: Date.parse(at),
      type: 'upsert',
      entity: ENTITY.pulse,
      entityId: id,
      fields: { text, at },
    } satisfies JournalEvent,
  ]);
}

describe('correcting a line', () => {
  const WRONG = 'met Orla at the pear';
  const RIGHT = 'met Orla at the pier';

  it('puts new words where the old ones were and reads only the new note', async () => {
    await already('c-replaced', WRONG);
    codePulseMock.mockImplementation(async (text: string) => (text === RIGHT ? SAMPLE_CODING : null));
    const read = vi.fn();
    const { result } = renderHook(() => usePulses(DAY, ZONE, read));
    await waitFor(() => expect(result.current.today.map((row) => row.text)).toEqual([WRONG]));
    await waitFor(() => expect(codedTimes(WRONG)).toBe(0));

    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.correct('c-replaced', RIGHT);
    });

    expect(ok).toBe(true);
    expect(result.current.today).toHaveLength(1);
    expect(result.current.today[0]).toMatchObject({ text: RIGHT, at: '2026-08-28T08:00:00.000Z' });
    expect(result.current.today[0].id).not.toBe('c-replaced');
    expect(scheduleFlushMock).toHaveBeenCalled();

    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(expect.objectContaining({text: RIGHT}));
    expect(codePulseMock).not.toHaveBeenCalled();
  });

  it('writes, pushes and codes nothing when the words are the same', async () => {
    await already('c-same', WRONG);
    codePulseMock.mockResolvedValue(null);
    const { result } = renderHook(() => usePulses(DAY, ZONE));
    await waitFor(() => expect(codedTimes(WRONG)).toBe(0));
    scheduleFlushMock.mockClear();

    await act(async () => {
      expect(await result.current.correct('c-same', `  ${WRONG} `)).toBe(true);
    });
    expect(result.current.today.map((row) => row.id)).toEqual(['c-same']);
    expect(scheduleFlushMock).not.toHaveBeenCalled();
    expect(codedTimes(WRONG)).toBe(0);
  });

  it('answers false and leaves the line alone when nothing could be written', async () => {
    await already('c-refused', WRONG);
    codePulseMock.mockResolvedValue(null);
    const { result } = renderHook(() => usePulses(DAY, ZONE));
    await waitFor(() => expect(result.current.today).toHaveLength(1));

    await act(async () => {
      expect(await result.current.correct('c-refused', '   ')).toBe(false);
      expect(await result.current.correct('never-there', RIGHT)).toBe(false);
    });
    expect(result.current.today.map((row) => row.text)).toEqual([WRONG]);
  });
});

describe('a line taken away stays away', () => {
  it('when a read that began before the delete finishes after it, and on every read after that', async () => {
    const LINE = 'said by mistake';
    await already('g-deleted', LINE);
    codePulseMock.mockResolvedValue(null);
    const { result } = renderHook(() => usePulses(DAY, ZONE));
    await waitFor(() => expect(codedTimes(LINE)).toBe(0));
    await waitFor(() => expect(result.current.today).toHaveLength(1));

    // A read that has seen the line and not yet reached the list.
    let release: (() => void) | undefined;
    const entered = new Promise<void>((resolve) => {
      readGate.entered = resolve;
    });
    readGate.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    act(() => announceCaptureChanged());
    await act(async () => {
      await entered;
    });

    act(() => result.current.remove('g-deleted'));
    expect(result.current.today).toEqual([]);
    await waitFor(async () => expect(await getPulses()).toEqual([]));

    await act(async () => {
      release?.();
    });
    await act(async () => {
      announceCaptureChanged();
    });
    expect(result.current.today).toEqual([]);
  });
});

describe('a note saved somewhere else', () => {
  it('appears on this page without a remount, a sweep or a coder call', async () => {
    const LINE = 'said into the sheet';
    codePulseMock.mockResolvedValue(null);
    const { result } = renderHook(() => usePulses(DAY, ZONE));
    await waitFor(() => expect(result.current.today).toEqual([]));

    await createPulse(LINE, { id: 'from-the-sheet', at: '2026-08-28T09:30:00.000Z' });
    act(() => announceCaptureChanged());

    await waitFor(() => expect(result.current.today.map((row) => row.id)).toEqual(['from-the-sheet']));
    // Whoever saved it has already sent it to be coded. This only looks.
    expect(codedTimes(LINE)).toBe(0);
  });
});
