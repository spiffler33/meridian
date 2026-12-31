/**
 * What is waiting on the device, and what happens to it on the next open.
 *
 * The crash that matters is the one between a note becoming durable and its
 * draft being cleared away: too eager and the note is written twice, too shy
 * and a finished note keeps being offered back. Each is simulated by doing
 * exactly the writes that would have landed and then opening again.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

const codePulseMock = vi.hoisted(() => vi.fn(async () => null));
vi.mock('../services/coder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/coder')>();
  return { ...actual, codePulse: codePulseMock };
});

/** The store refusing a piece of sound, the way a full device does. */
const store = vi.hoisted(() => ({ full: false, unreadable: false }));
vi.mock('../lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/db')>();
  return {
    ...actual,
    appendPendingAudio: async (...args: Parameters<typeof actual.appendPendingAudio>) => {
      if (store.full) throw new actual.DbError('transaction', 'QuotaExceededError: the device is full');
      return actual.appendPendingAudio(...args);
    },
    listPendingCaptures: async () => {
      if (store.unreadable) throw new actual.DbError('open', 'another tab is in the way');
      return actual.listPendingCaptures();
    },
  };
});

import {
  appendPendingAudio,
  closeDb,
  getPendingAudio,
  listPendingCaptures,
  outboxSize,
  putPendingCapture,
} from '../lib/db';
import type { PendingCaptureRecord } from '../lib/db';
import { newId, resetSession } from '../lib/entities';
import { createPulse, getPulses } from '../services/data';
import { announceCaptureChanged } from './changes';
import { installLocks } from './fakes';
import { captureInProgress, holdLive } from './live';
import { discard, dropEmptyRecording, joinSound, keepRecording, keepWords, loadSound, reconcile, settle } from './pending';
import { usePending } from './usePending';

const AT = '2027-01-12T06:15:00.000Z';
const begin = (at = AT) => ({ id: newId(), at });
const piece = (...bytes: number[]) => new Blob([new Uint8Array(bytes)]);
const soundOf = async (id: string) => Array.from(new Uint8Array(await loadSound(id)));

function record(over: Partial<PendingCaptureRecord>): PendingCaptureRecord {
  return {
    id: newId(),
    startedAt: AT,
    state: 'waiting',
    mime: null,
    bytes: 0,
    durationMs: 0,
    text: '',
    heardBy: null,
    saved: false,
    updatedAt: 1,
    ...over,
  };
}

/** A recording as it sits in the store when nothing got to finish it. */
async function cutOff(over: Partial<PendingCaptureRecord> = {}): Promise<string> {
  const made = record({ state: 'recording', mime: 'audio/mp4', ...over });
  await putPendingCapture(made);
  await appendPendingAudio(made.id, 0, new Uint8Array([1, 2]).buffer, { bytes: 2, durationMs: 2_000 });
  return made.id;
}

beforeEach(() => {
  resetSession();
  store.full = false;
  store.unreadable = false;
  codePulseMock.mockClear();
});

afterEach(async () => {
  resetSession();
  await closeDb();
  for (const name of ['meridian', 'meridian-capture']) {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
      request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
    });
  }
});

describe('a recording, as it is made', () => {
  it('is written down piece by piece and comes back as one sound', async () => {
    const capture = begin();
    const failed = vi.fn();
    const keeper = keepRecording(capture, 'audio/mp4', failed);
    keeper.add(piece(1, 2), 2_000);
    keeper.add(piece(3), 4_000);
    keeper.add(piece(4, 5, 6), 5_500);
    expect(await keeper.finish(5_500)).toBe(true);

    expect(failed).not.toHaveBeenCalled();
    expect(await soundOf(capture.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await reconcile()).toEqual([
      { ...capture, text: '', heardBy: null, audio: { mime: 'audio/mp4', bytes: 6, durationMs: 5_500 } },
    ]);
  });

  it('is all there up to the last piece when the page goes without warning', async () => {
    const capture = begin();
    const keeper = keepRecording(capture, 'audio/mp4', vi.fn());
    keeper.add(piece(1, 2), 2_000);
    keeper.add(piece(3), 4_000);
    // Nothing after this: no stop, no finish.
    await vi.waitFor(async () => expect(await getPendingAudio(capture.id)).toHaveLength(2));

    const [waiting] = await reconcile();
    expect(waiting.audio).toEqual({ mime: 'audio/mp4', bytes: 3, durationMs: 4_000 });
    expect(await soundOf(capture.id)).toEqual([1, 2, 3]);
  });

  it('says once that this device will not store it, and keeps what it already had', async () => {
    const capture = begin();
    const failed = vi.fn();
    const keeper = keepRecording(capture, 'audio/mp4', failed);
    keeper.add(piece(1), 2_000);
    await vi.waitFor(async () => expect(await getPendingAudio(capture.id)).toHaveLength(1));
    store.full = true;
    keeper.add(piece(2), 4_000);
    keeper.add(piece(3), 6_000);

    expect(await keeper.finish(6_000)).toBe(false);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(await soundOf(capture.id)).toEqual([1]);
  });

  it('never reaches the journal or the outbox', async () => {
    const capture = begin();
    const keeper = keepRecording(capture, 'audio/mp4', vi.fn());
    keeper.add(piece(1, 2, 3), 2_000);
    await keeper.finish(2_000);
    await keepWords(capture, { text: 'the gate is open', heardBy: null });
    expect(await outboxSize()).toBe(0);
    expect(await getPulses()).toEqual([]);
  });

  it('that had nothing in it goes, and leaves words typed beside it free to be kept', async () => {
    const capture = begin();
    const keeper = keepRecording(capture, 'audio/mp4', vi.fn());
    await keeper.finish(100);
    await dropEmptyRecording(capture.id);
    expect(await listPendingCaptures()).toEqual([]);

    expect(await keepWords(capture, { text: 'the gate', heardBy: null })).toBe(true);
    expect(await reconcile()).toEqual([{ ...capture, text: 'the gate', heardBy: null, audio: null }]);
  });
});

describe('words, as they are typed', () => {
  it('replace the ones before them, under one capture and one instant', async () => {
    const capture = begin();
    await keepWords(capture, { text: 'the', heardBy: null });
    await keepWords(capture, { text: 'the gate is open', heardBy: null });
    expect(await reconcile()).toEqual([{ ...capture, text: 'the gate is open', heardBy: null, audio: null }]);
  });

  it('are kept beside a recording without disturbing it', async () => {
    const capture = begin();
    const keeper = keepRecording(capture, 'audio/mp4', vi.fn());
    keeper.add(piece(7), 2_000);
    await keeper.finish(2_000);
    await keepWords(capture, { text: 'the gate', heardBy: 'a recogniser' });

    const [waiting] = await reconcile();
    expect(waiting).toMatchObject({ text: 'the gate', heardBy: 'a recogniser', audio: { bytes: 1 } });
    expect(await soundOf(capture.id)).toEqual([7]);
  });

  it('written a moment too late do not bring back a note already settled', async () => {
    const capture = begin();
    await keepWords(capture, { text: 'the gate is open', heardBy: null });
    // Queued together, as they are when a save lands on top of the draft timer.
    const [, late] = await Promise.all([settle(capture.id), keepWords(capture, { text: 'the gate', heardBy: null })]);
    expect(late).toBe(false);
    expect(await listPendingCaptures()).toEqual([]);
  });
});

describe('opening again', () => {
  it('clears a note that was saved before the crash, and does not write it twice', async () => {
    const capture = begin();
    await keepWords(capture, { text: 'the gate is open', heardBy: null });
    // The write landed. The clearing-up after it never ran.
    await createPulse('the gate is open', capture);
    resetSession();

    expect(await reconcile()).toEqual([]);

    expect(await listPendingCaptures()).toEqual([]);
    expect(await getPulses()).toEqual([{ id: capture.id, text: 'the gate is open', at: AT }]);
    // Nothing about coming back costs a coder call. The sweep has always
    // picked up a line that was saved and not coded.
    expect(codePulseMock).not.toHaveBeenCalled();
  });

  it('clears the recording along with it', async () => {
    const id = await cutOff({ text: 'the gate is open' });
    await createPulse('the gate is open', { id, at: AT });

    expect(await reconcile()).toEqual([]);
    expect(await getPendingAudio(id)).toEqual([]);
  });

  it('does not offer back a line that landed and has since been deleted', async () => {
    // Marked, then cut off before the removal. The pulse is gone from here too:
    // the owner deleted it on the other device.
    await putPendingCapture(record({ text: 'the gate is open', saved: true }));
    expect(await reconcile()).toEqual([]);
    expect(await listPendingCaptures()).toEqual([]);
  });

  it('offers back words that never became a note, and recordings nobody has typed out', async () => {
    const words = begin('2027-01-12T06:20:00.000Z');
    await keepWords(words, { text: 'the gate is open', heardBy: null });
    const sound = await cutOff();

    expect(await reconcile()).toEqual([
      { ...words, text: 'the gate is open', heardBy: null, audio: null },
      { id: sound, at: AT, text: '', heardBy: null, audio: { mime: 'audio/mp4', bytes: 2, durationMs: 2_000 } },
    ]);
    // Looking is not doing: both are still there to be asked about again.
    expect(await reconcile()).toHaveLength(2);
  });

  it('clears away a capture that was cut off before anything was in it', async () => {
    await putPendingCapture(record({ state: 'recording', mime: 'audio/mp4' }));
    await putPendingCapture(record({ text: '   ' }));
    expect(await reconcile()).toEqual([]);
    expect(await listPendingCaptures()).toEqual([]);
  });

  it('leaves alone, and does not list, one that is still being recorded', async () => {
    const id = await cutOff();
    const letGo = holdLive(id);
    expect(captureInProgress()).toBe(true);
    expect(await reconcile()).toEqual([]);
    expect(await listPendingCaptures()).toHaveLength(1);

    letGo();
    expect(captureInProgress()).toBe(false);
    expect(await reconcile()).toHaveLength(1);
  });

  it('leaves alone one that another tab is recording, until that tab is gone', async () => {
    const id = await cutOff();
    const locks = installLocks();
    try {
      locks.hold('meridian-github-push');
      const otherTabCloses = locks.hold(`meridian-pulse-capture:${id}`);
      expect(await reconcile()).toEqual([]);
      expect(await listPendingCaptures()).toHaveLength(1);

      otherTabCloses();
      expect(await reconcile()).toHaveLength(1);
    } finally {
      locks.uninstall();
    }
  });
});

describe('a list of what is waiting', () => {
  it.each([
    ['with Web Locks', true],
    ['without them', false],
  ])('gains a capture the moment it stops being worked on, %s', async (_case, withLocks) => {
    const locks = withLocks ? installLocks() : null;
    const id = await cutOff();
    const letGo = holdLive(id);
    const { result, unmount } = renderHook(() => usePending());
    try {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(result.current).toEqual({ waiting: [], unread: false });

      // The sheet closes over a recording kept for later. Nothing else happens
      // on the page, so this is the only thing that can tell it.
      act(letGo);
      await waitFor(() => expect(result.current.waiting.map((one) => one.id)).toEqual([id]));
    } finally {
      unmount();
      locks?.uninstall();
    }
  });

  it('keeps what it shows when the store cannot be read, rather than saying it is gone', async () => {
    const id = await cutOff();
    const { result, unmount } = renderHook(() => usePending());
    await waitFor(() => expect(result.current.waiting).toHaveLength(1));
    store.unreadable = true;
    await act(async () => {
      announceCaptureChanged();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current.waiting.map((one) => one.id)).toEqual([id]);
    // And says that it is only what it last knew, until it can look again.
    expect(result.current.unread).toBe(true);
    store.unreadable = false;
    act(announceCaptureChanged);
    await waitFor(() => expect(result.current.unread).toBe(false));
    unmount();
  });
});

describe('throwing one away', () => {
  it('removes its words and its sound, and nothing else', async () => {
    const first = await cutOff();
    const second = await cutOff({ text: 'the gate' });
    await discard(first);

    expect((await reconcile()).map((one) => one.id)).toEqual([second]);
    expect(await getPendingAudio(first)).toEqual([]);
    expect(await getPendingAudio(second)).toHaveLength(1);
  });

  it('is final for a recording still being written down', async () => {
    const capture = begin();
    const keeper = keepRecording(capture, 'audio/mp4', vi.fn());
    keeper.add(piece(1), 2_000);
    const gone = discard(capture.id);
    keeper.add(piece(2), 4_000);
    await keeper.finish(4_000);
    await gone;

    expect(await listPendingCaptures()).toEqual([]);
    expect(await getPendingAudio(capture.id)).toEqual([]);
  });
});

describe('joinSound', () => {
  it('puts pieces end to end', () => {
    const joined = joinSound([new Uint8Array([1]).buffer, new Uint8Array([]).buffer, new Uint8Array([2, 3]).buffer]);
    expect(Array.from(new Uint8Array(joined))).toEqual([1, 2, 3]);
    expect(joinSound([]).byteLength).toBe(0);
  });
});
