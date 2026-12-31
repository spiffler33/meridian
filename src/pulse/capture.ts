/**
 * One capture sheet's worth of work, outside React.
 *
 * The machine in `machine.ts` says what may happen; this makes it happen. It
 * lives outside the component because everything it waits for — the browser's
 * permission prompt, a recorder handing over its last piece, a write to
 * IndexedDB — outlives a render and may outlive the sheet, and because its
 * state has to change the instant a control is used: the second tap of a double
 * tap must find the save already under way, not the render that has yet to say
 * so.
 *
 * Two promises hold everywhere below. Whatever the owner has said or typed is
 * written to this device before anything can take it away, and it stays there
 * until it is a saved note or they throw it away. And the microphone is on only
 * while the sheet says so.
 */

import { newId } from '../lib/entities';
import { announceCaptureChanged, onCaptureChanged } from './changes';
import type { CapturedNote } from './contract';
import { holdLive } from './live';
import { canRecord, canSave, INITIAL, isBlank, reduce } from './machine';
import type { CaptureEvent, CaptureIdentity, CaptureState, Clip, RefusalReason, StopReason } from './machine';
import {
  discard as discardPending,
  dropEmptyRecording,
  joinSound,
  keepRecording,
  keepWords,
  loadSound,
  MAX_KEPT_RECORDINGS,
  reconcile,
  settle,
} from './pending';
import type { PendingCapture, RecordingKeeper } from './pending';
import { MIN_RECORDING_MS, recordingSupport, startRecorder } from './recorder';
import type { Recorder } from './recorder';
import { saveNote } from './save';
import { chosenProvider } from './settings';
import type { TranscriptionSession } from './transcription';

/** How long after the last keystroke the words are written down. Long enough to not write per letter. */
export const WORDS_DELAY_MS = 300;

export interface Capture {
  getState: () => CaptureState;
  /** How many captures from before are waiting on this device, not counting the one in the sheet. */
  getWaiting: () => number;
  subscribe: (listener: () => void) => () => void;
  /** The sheet has come up. `tapped` when the owner's own tap brought it, which is what lets it go straight to the microphone. */
  open: (options: { tapped: boolean }) => void;
  /** The sheet is going away, however that came about. Unfinished work is kept, never dropped. */
  close: () => void;
  record: () => void;
  stop: () => void;
  /** Throw away the recording under way, or the wait for one. */
  cancel: () => void;
  /** Turn to the keyboard. What was said so far is kept beside the field. */
  typeInstead: () => void;
  type: (text: string) => void;
  /** Resolves with the note once it is durable, or null when nothing was saved. */
  save: () => Promise<CapturedNote | null>;
  /** Throw away what is in the sheet: its words and its recording. */
  discard: () => void;
  /** The sound of the recording in the sheet, for playing it back. */
  loadClip: () => Promise<ArrayBuffer>;
}

/** A recording under way, from the tap that asked for it. */
interface Recording {
  capture: CaptureIdentity;
  /** Aborted when the owner moves on before the browser's prompt is answered. */
  permission: AbortController;
  recorder: Recorder | null;
  keeper: RecordingKeeper | null;
  pieces: Blob[];
  /** A recogniser listening alongside, and what to call it. */
  words: { session: TranscriptionSession; by: string } | null;
}

/** A new capture's identity: the id its pulse will carry, and the instant it began. */
function begin(): CaptureIdentity {
  return { id: newId(), at: new Date().toISOString() };
}

export function createCapture(): Capture {
  let state: CaptureState = INITIAL;
  const listeners = new Set<() => void>();

  let isOpen = false;
  /** Counts the times the sheet has come up, so what one began cannot act on the next. */
  let opening = 0;
  let waiting: readonly PendingCapture[] = [];

  let recording: Recording | null = null;
  /** Recordings that have stopped and are still being written down. They may outlast the sheet. */
  const finishing = new Set<string>();
  /** The sound of the clip in the sheet, while it is still in memory. */
  let heldSound: { id: string; pieces: readonly Blob[] } | null = null;

  /** The words on screen differ from the words on the device. */
  let unwritten = false;
  let wordsTimer = 0;
  /** Words this device would not store and the sheet no longer shows. Memory is then the only place they are. */
  let stranded: Extract<CaptureEvent, { type: 'restored' }> | null = null;

  const holds = new Map<string, () => void>();
  let stopWatching: () => void = () => undefined;

  function notify(): void {
    for (const listener of Array.from(listeners)) listener();
  }

  function send(event: CaptureEvent): void {
    const next = reduce(state, event);
    if (next === state) return;
    state = next;
    updateHolds();
    notify();
  }

  /** Say which captures are being worked on, so no other tab offers to finish or discard them. */
  function updateHolds(): void {
    const wanted = new Set(finishing);
    if (recording !== null) wanted.add(recording.capture.id);
    if (isOpen && state.capture !== null && state.phase !== 'saved') wanted.add(state.capture.id);
    for (const [id, letGo] of Array.from(holds)) {
      if (wanted.has(id)) continue;
      holds.delete(id);
      letGo();
    }
    for (const id of wanted) {
      if (!holds.has(id)) holds.set(id, holdLive(id));
    }
  }

  // ── Words ────────────────────────────────────────────────────────────────

  /**
   * Write the words down now.
   *
   * On a timer while typing, and at once when the page is about to be out of
   * anyone's hands: a phone put away, the sheet closed. A new build can reload
   * this app without asking, so "a moment ago" is as far behind as the device
   * is ever allowed to be.
   */
  async function writeWords(): Promise<void> {
    window.clearTimeout(wordsTimer);
    const { capture, text, heardBy, clip } = state;
    if (!unwritten || capture === null) return;
    unwritten = false;
    try {
      await keepWords(capture, { text, heardBy });
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to keep a draft:', error);
      unwritten = true;
      // While they are on screen they are not lost, and the next keystroke
      // tries again. Once they are off it, this is where they are.
      const onScreen = isOpen && state.capture?.id === capture.id;
      if (!onScreen && !isBlank(text)) stranded = { type: 'restored', capture, text, heardBy, clip };
    }
  }

  function changeWords(): void {
    unwritten = true;
    window.clearTimeout(wordsTimer);
    wordsTimer = window.setTimeout(() => void writeWords(), WORDS_DELAY_MS);
  }

  function type(text: string): void {
    const before = state.capture;
    send({ type: 'type', text, capture: before ?? begin() });
    if (state.text !== text) return;
    if (state.capture !== null) {
      changeWords();
      return;
    }
    // Everything typed was taken back. A capture that never happened leaves
    // nothing behind to be offered tomorrow.
    window.clearTimeout(wordsTimer);
    unwritten = false;
    if (before !== null) void discardPending(before.id).catch(() => undefined);
  }

  // ── The microphone ───────────────────────────────────────────────────────

  function isAsking(id: string): boolean {
    return state.phase === 'asking' && state.capture?.id === id;
  }

  /** Show that the microphone has been asked for, unless this browser has none to ask. */
  function ask(capture: CaptureIdentity): void {
    send({ type: 'ask', capture });
    const support = recordingSupport();
    if (!support.ok) send({ type: 'refused', id: capture.id, reason: support.reason });
  }

  function refuse(id: string, reason: RefusalReason): void {
    send({ type: 'refused', id, reason });
  }

  /** `found` is what is already waiting on this device, or null when it could not be read. */
  async function listen(capture: CaptureIdentity, found: readonly PendingCapture[] | null): Promise<void> {
    // Looking took a moment, and a closed sheet keeps the state it closed in:
    // being open is a question of its own. No sheet, no microphone.
    if (!isOpen || !isAsking(capture.id)) return;
    // A device that cannot say what it holds cannot be trusted to hold more.
    if (found === null) return refuse(capture.id, 'no-store');
    if (found.filter((one) => one.audio !== null).length >= MAX_KEPT_RECORDINGS) return refuse(capture.id, 'full');

    const mine: Recording = {
      capture,
      permission: new AbortController(),
      recorder: null,
      keeper: null,
      pieces: [],
      words: null,
    };
    recording = mine;

    const start = await startRecorder(
      {
        onPiece: (piece, durationMs) => {
          mine.pieces.push(piece);
          mine.keeper?.add(piece, durationMs);
        },
        onEnd: (end) => void conclude(mine, end),
      },
      mine.permission.signal
    );
    if (!start.ok) {
      if (recording === mine) recording = null;
      updateHolds();
      if (start.reason !== 'abandoned') refuse(capture.id, start.reason);
      return;
    }

    const { recorder } = start;
    mine.recorder = recorder;
    // Told at the first piece this device will not store, and stopped there:
    // better a short recording that says so than three minutes of one that
    // was never going to be kept.
    mine.keeper = keepRecording(capture, recorder.mime, () => recorder.stop());
    heldSound = { id: capture.id, pieces: mine.pieces };
    send({ type: 'granted', id: capture.id });
    void hearAlong(mine);
  }

  /** Let a recogniser listen too, if the owner switched one on. The recording never waits for it. */
  async function hearAlong(mine: Recording): Promise<void> {
    try {
      const provider = await chosenProvider();
      if (!(await provider.availability()).available) return;
      // The recording may be over by the time that was read, or the sheet gone.
      if (!isOpen || recording !== mine || state.phase !== 'recording') return;
      const session = provider.start();
      if (session !== null) mine.words = { session, by: provider.label };
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to start a recogniser:', error);
    }
  }

  /** A recording has ended and its microphone is released. Write down what there is. */
  async function conclude(mine: Recording, end: { why: StopReason; durationMs: number }): Promise<void> {
    const { capture, words } = mine;
    const { id } = capture;
    if (recording === mine) recording = null;
    finishing.add(id);
    try {
      if (mine.pieces.length === 0 || end.durationMs < MIN_RECORDING_MS) {
        words?.session.abandon();
        await dropEmptyRecording(id).catch(() => undefined);
        send({ type: 'ended', id, clip: null, why: end.why });
        // Words typed beside it were stored on the record that just went.
        if (state.capture?.id === id && !isBlank(state.text)) changeWords();
        return;
      }

      const kept = (await mine.keeper?.finish(end.durationMs)) ?? false;
      const clip: Clip = { durationMs: end.durationMs, kept };
      send({ type: 'ended', id, clip, why: end.why, expecting: words !== null });
      if (words !== null) await takeWords(capture, words);
    } finally {
      finishing.delete(id);
      updateHolds();
      announceCaptureChanged();
    }
  }

  /** Put what a recogniser heard in the field, as a draft and under its own name. */
  async function takeWords(capture: CaptureIdentity, words: NonNullable<Recording['words']>): Promise<void> {
    const { id } = capture;
    const heard = await words.session.finish();
    if (heard === null || isBlank(heard.text)) {
      send({ type: 'unheard', id });
      return;
    }
    if (state.capture?.id !== id) {
      // The sheet has moved on. The words belong with their recording, which is
      // waiting on this device; if that was thrown away they are not kept.
      await keepWords(capture, { text: heard.text, heardBy: words.by }).catch(() => undefined);
      return;
    }
    send({ type: 'heard', id, text: heard.text, by: words.by, complete: heard.complete });
    if (state.text !== heard.text) return;
    unwritten = true;
    await writeWords();
  }

  /** Stop waiting for the browser's prompt. If it is answered later, the stream is released as it arrives. */
  function stopAsking(): void {
    recording?.permission.abort();
    recording = null;
  }

  // ── Coming and going ─────────────────────────────────────────────────────

  function look(): Promise<PendingCapture[] | null> {
    return reconcile().catch((error: unknown) => {
      if (import.meta.env.DEV) console.error('Failed to read what is waiting:', error);
      return null;
    });
  }

  function setWaiting(found: readonly PendingCapture[]): void {
    waiting = found;
    notify();
  }

  async function recount(): Promise<void> {
    const mine = opening;
    const found = await look();
    if (found !== null && isOpen && mine === opening) setWaiting(found);
  }

  /**
   * The sheet has come up: find what was left from last time, and otherwise go
   * where the tap was going.
   *
   * Unsaved words come first. They are the owner's from before, the sheet is
   * where they are finished, and opening a microphone over them would put them
   * out of sight again.
   */
  async function arrive(tapped: boolean): Promise<void> {
    const mine = opening;
    const capture = tapped ? begin() : null;
    if (capture !== null) ask(capture);

    const found = await look();
    if (!isOpen || mine !== opening) return;
    if (found !== null) setWaiting(found);

    const draft = found?.find((one) => !isBlank(one.text));
    if (draft !== undefined) {
      if (capture !== null && isAsking(capture.id)) send({ type: 'discard' });
      send({
        type: 'restored',
        capture: { id: draft.id, at: draft.at },
        text: draft.text,
        heardBy: draft.heardBy,
        clip: draft.audio === null ? null : { durationMs: draft.audio.durationMs, kept: true },
      });
      return;
    }
    if (capture !== null) await listen(capture, found);
  }

  function watchPage(): void {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') void writeWords();
    };
    const onPageHide = () => void writeWords();
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    const unsubscribe = onCaptureChanged(() => void recount());
    stopWatching = () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
      unsubscribe();
    };
  }

  function open({ tapped }: { tapped: boolean }): void {
    stopWatching();
    isOpen = true;
    opening += 1;
    heldSound = null;
    unwritten = false;
    const left = stranded;
    stranded = null;
    send({ type: 'opened' });
    updateHolds();
    watchPage();
    if (left !== null) {
      // This device would not take them last time. They are tried again as soon
      // as anything changes, and are on screen either way.
      send(left);
      changeWords();
      void recount();
      return;
    }
    void arrive(tapped);
  }

  function close(): void {
    if (!isOpen) return;
    isOpen = false;
    stopWatching();
    stopWatching = () => undefined;
    if (state.phase === 'asking') stopAsking();
    else if (state.phase === 'recording') recording?.recorder?.stop();
    void writeWords();
    updateHolds();
  }

  async function save(): Promise<CapturedNote | null> {
    if (!canSave(state) || state.capture === null) return null;
    const { capture, text, heardBy } = state;
    const { id, at } = capture;
    send({ type: 'save' });
    window.clearTimeout(wordsTimer);
    // Written down under the note's own id before the note is attempted. If the
    // page goes between the two, the next open finds either the pulse, and
    // clears this away, or these words, and offers them back.
    unwritten = false;
    await keepWords(capture, { text, heardBy }).catch(() => {
      unwritten = true;
    });
    try {
      const note = await saveNote({ id, at, text });
      unwritten = false;
      send({ type: 'saved', id, note });
      if (heldSound?.id === id) heldSound = null;
      void settle(id).catch(() => undefined);
      return note;
    } catch (error) {
      // Nothing was written. The words are still in the field, under the same
      // id, so the next attempt is the same note and not a second one.
      if (import.meta.env.DEV) console.error('Failed to save a captured note:', error);
      send({ type: 'saveFailed', id });
      return null;
    }
  }

  function discard(): void {
    const id = state.capture?.id;
    send({ type: 'discard' });
    if (id === undefined || state.capture !== null) return;
    window.clearTimeout(wordsTimer);
    unwritten = false;
    heldSound = null;
    void discardPending(id).catch(() => undefined);
  }

  return {
    getState: () => state,
    getWaiting: () => waiting.filter((one) => one.id !== state.capture?.id).length,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open,
    close,
    record: () => {
      if (!isOpen || !canRecord(state)) return;
      const capture = begin();
      ask(capture);
      void look().then((found) => listen(capture, found));
    },
    stop: () => {
      if (state.phase !== 'recording' || state.capture === null) return;
      send({ type: 'stop', id: state.capture.id });
      recording?.recorder?.stop();
    },
    cancel: () => {
      if (state.phase === 'asking') {
        stopAsking();
        send({ type: 'discard' });
        return;
      }
      if (state.phase !== 'recording' && state.phase !== 'stopping') return;
      recording?.recorder?.abandon();
      recording?.words?.session.abandon();
      recording = null;
      discard();
    },
    typeInstead: () => {
      if (state.phase === 'asking') {
        stopAsking();
        send({ type: 'discard' });
        return;
      }
      if (state.phase !== 'recording' || state.capture === null) return;
      // The owner has chosen their own words. A recogniser's would only arrive
      // on top of them.
      recording?.words?.session.abandon();
      if (recording !== null) recording.words = null;
      send({ type: 'stop', id: state.capture.id, toType: true });
      recording?.recorder?.stop();
    },
    type,
    save,
    discard,
    loadClip: async () => {
      const id = state.capture?.id;
      if (id === undefined) throw new Error('there is no recording here');
      if (heldSound?.id !== id) return loadSound(id);
      return joinSound(await Promise.all(heldSound.pieces.map((piece) => piece.arrayBuffer())));
    },
  };
}
