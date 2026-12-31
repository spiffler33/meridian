/**
 * What has been said or typed and is not a note yet.
 *
 * Every capture is written down as it happens — a recording piece by piece,
 * words a moment after they are typed — because the page can go at any time: a
 * phone put away, a call, a crash, a new build reloading the app. Whatever was
 * there is still there on the next open, under the id its pulse will carry.
 *
 * That id is what makes picking up after a crash safe. If a pulse with it
 * already exists then the note was saved and only the clearing-up was lost, so
 * the clearing-up is all that happens. There is no path here that writes a
 * pulse, and none that removes a recording without either a saved note or the
 * owner saying so.
 *
 * Audio stays in this device's IndexedDB. It is not in the journal, not in the
 * outbox, not in a cache, and no error in this file carries any of it.
 */

import { queued } from '../lib/async';
import {
  appendPendingAudio,
  deletePendingCapture,
  getPendingAudio,
  listPendingCaptures,
  putPendingCapture,
  updatePendingCapture,
} from '../lib/db';
import type { PendingCaptureRecord } from '../lib/db';
import { compareCodeUnits } from '../lib/order';
import { getPulses } from '../services/data';
import { announceCaptureChanged } from './changes';
import { liveCaptures } from './live';
import { isBlank } from './machine';
import type { CaptureIdentity } from './machine';

/** Three minutes. A longer thought is several notes, and this is what stops a forgotten recording. */
export const MAX_RECORDING_MS = 3 * 60_000;

/** Well above three minutes of speech at the rate asked for, for a browser that ignores the rate. */
export const MAX_RECORDING_BYTES = 6 * 1024 * 1024;

/**
 * How many recordings may wait at once. At the limit a new one is refused with
 * the reason; an old one is never dropped to make room.
 */
export const MAX_KEPT_RECORDINGS = 10;

/** One capture waiting to be finished. */
export interface PendingCapture extends CaptureIdentity {
  text: string;
  /** The recogniser that produced `text`, or null for the owner's own words. */
  heardBy: string | null;
  /** The recording behind it, or null when it was only ever typed. */
  audio: { mime: string; bytes: number; durationMs: number } | null;
}

/**
 * Everything that changes the store runs one at a time.
 *
 * A recorder hands over its pieces faster than they are written, and a draft is
 * saved on a timer. In a queue, the removal that follows a saved note is always
 * the last thing to happen to its capture.
 */
const inTurn = queued();

/**
 * Captures finished in this session, one way or the other. A draft written a
 * moment too late finds its id here and stays unwritten, rather than offering
 * back tomorrow a note that was saved today.
 */
const settled = new Set<string>();

// ============================================================================
// Keeping
// ============================================================================

/** Keep the words typed so far. Resolves false when they no longer need keeping. */
export function keepWords(
  { id, at }: CaptureIdentity,
  { text, heardBy }: { text: string; heardBy: string | null }
): Promise<boolean> {
  return inTurn(async () => {
    if (settled.has(id)) return false;
    const updatedAt = Date.now();
    if (await updatePendingCapture(id, { text, heardBy, updatedAt })) return true;
    await putPendingCapture({
      id,
      startedAt: at,
      state: 'waiting',
      mime: null,
      bytes: 0,
      durationMs: 0,
      text,
      heardBy,
      saved: false,
      updatedAt,
    });
    return true;
  });
}

/** A recording being written down as it is made. */
export interface RecordingKeeper {
  /** Keep the next piece. Pieces are stored in the order they are handed over. */
  add: (piece: Blob, durationMs: number) => void;
  /** Wait for every piece to land. False when any of it could not be stored. */
  finish: (durationMs: number) => Promise<boolean>;
}

/**
 * Begin keeping a recording. `onFailure` is told once, at the first thing this
 * device would not store, so the owner hears it while they can still act on it
 * and not after three minutes.
 */
export function keepRecording(
  { id, at }: CaptureIdentity,
  mime: string,
  onFailure: () => void
): RecordingKeeper {
  let index = 0;
  let bytes = 0;
  let failed = false;

  const step = (work: () => Promise<unknown>): void => {
    void inTurn(async () => {
      if (failed || settled.has(id)) return;
      try {
        await work();
      } catch (error) {
        failed = true;
        if (import.meta.env.DEV) console.error('Failed to store a recording:', error);
        onFailure();
      }
    });
  };

  step(() =>
    putPendingCapture({
      id,
      startedAt: at,
      state: 'recording',
      mime,
      bytes: 0,
      durationMs: 0,
      text: '',
      heardBy: null,
      saved: false,
      updatedAt: Date.now(),
    })
  );

  return {
    add: (piece, durationMs) => {
      const mine = index;
      index += 1;
      step(async () => {
        const sound = await piece.arrayBuffer();
        bytes += sound.byteLength;
        await appendPendingAudio(id, mine, sound, { bytes, durationMs, updatedAt: Date.now() });
      });
    },
    finish: async (durationMs) => {
      step(() => updatePendingCapture(id, { state: 'waiting', durationMs, updatedAt: Date.now() }));
      // Behind everything queued above, so by the time this runs they have all
      // either landed or failed.
      return inTurn(async () => !failed);
    },
  };
}

// ============================================================================
// Finishing
// ============================================================================

/**
 * A capture's note is durable: clear up after it, sound included.
 *
 * Marked before it is removed. If the removal is cut off, the mark says the
 * note landed even where the pulse itself has since been deleted on another
 * device, and a line the owner threw away does not come back as a draft. A
 * device too full to take the mark can still make room by the removal, so the
 * one does not wait on the other.
 */
export function settle(id: string): Promise<void> {
  settled.add(id);
  return inTurn(async () => {
    await updatePendingCapture(id, { saved: true }).catch(() => false);
    await deletePendingCapture(id);
  }).then(announceCaptureChanged);
}

/**
 * A recording turned out to have nothing in it. It goes, and its capture stays
 * open: words typed beside it are still being kept, under the same id.
 */
export function dropEmptyRecording(id: string): Promise<void> {
  return inTurn(() => deletePendingCapture(id));
}

/** The owner threw a capture away. Words and sound both go, for good. */
export function discard(id: string): Promise<void> {
  settled.add(id);
  return inTurn(() => deletePendingCapture(id)).then(announceCaptureChanged);
}

// ============================================================================
// Coming back
// ============================================================================

function hasSound(record: PendingCaptureRecord): boolean {
  return record.mime !== null && record.bytes > 0;
}

function toPendingCapture(record: PendingCaptureRecord): PendingCapture {
  return {
    id: record.id,
    at: record.startedAt,
    text: record.text,
    heardBy: record.heardBy,
    audio:
      record.mime !== null && record.bytes > 0
        ? { mime: record.mime, bytes: record.bytes, durationMs: record.durationMs }
        : null,
  };
}

/**
 * What is waiting, newest first, once everything already finished is cleared.
 *
 * Run on every open of the sheet and of the Pulse page. For each capture still
 * in the store:
 *
 *  - being worked on right now, here or in another tab — left alone, unlisted;
 *  - its pulse exists — the note was saved and only the clearing-up was lost:
 *    cleared, and no second note;
 *  - nothing in it — cut off before a word or a sound: cleared;
 *  - otherwise it is returned, for the owner to finish or throw away.
 *
 * Rejects when the pulses cannot be read. Without them "not saved" would be a
 * guess, and a guess here offers back a note that already exists.
 */
export async function reconcile(): Promise<PendingCapture[]> {
  const records = await listPendingCaptures();
  // The ordinary open: nothing waiting, and nothing read but that.
  if (records.length === 0) return [];

  const [live, pulses] = await Promise.all([liveCaptures(), getPulses()]);
  const saved = new Set(pulses.map((pulse) => pulse.id));

  const waiting: PendingCapture[] = [];
  for (const record of records) {
    if (live.has(record.id)) continue;
    const finished = record.saved || saved.has(record.id);
    if (finished || (!hasSound(record) && isBlank(record.text))) {
      if (finished) settled.add(record.id);
      // Best effort. What does not go now is found again on the next open.
      await inTurn(() => deletePendingCapture(record.id)).catch(() => undefined);
      continue;
    }
    waiting.push(toPendingCapture(record));
  }
  return waiting.sort((a, b) => compareCodeUnits(b.at, a.at) || compareCodeUnits(b.id, a.id));
}

/** One recording's sound, whole, for playing back. */
export async function loadSound(id: string): Promise<ArrayBuffer> {
  const pieces = await inTurn(() => getPendingAudio(id));
  return joinSound(pieces);
}

/** The pieces a recorder hands over are one file cut into lengths: end to end, they are that file. */
export function joinSound(pieces: readonly ArrayBuffer[]): ArrayBuffer {
  const whole = new Uint8Array(pieces.reduce((total, piece) => total + piece.byteLength, 0));
  let offset = 0;
  for (const piece of pieces) {
    whole.set(new Uint8Array(piece), offset);
    offset += piece.byteLength;
  }
  return whole.buffer;
}
