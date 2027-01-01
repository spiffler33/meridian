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
import type { CapturedNote, NoteReader, Undo } from './contract';
import { MAX_KEPT_RECORDINGS, MIN_RECORDING_MS, WORDS_DELAY_MS } from './limits';
import { holdLive } from './live';
import { canAskForWords, canRecord, canSave, INITIAL, isBlank, reduce } from './machine';
import type { CaptureEvent, CaptureIdentity, CaptureState, Clip, RefusalReason, StopReason } from './machine';
import {
  discard as discardPending,
  dropEmptyRecording,
  joinSound,
  keepRecording,
  keepWords,
  loadSound,
  reconcile,
  settle,
} from './pending';
import type { PendingCapture, RecordingKeeper } from './pending';
import { recordingSupport, startRecorder } from './recorder';
import type { Recorder } from './recorder';
import { MISSED } from './receiptCopy';
import { saveNote } from './save';
import { recordingReader } from './reader';
import { chosenProvider } from './settings';
import { readsRecordings } from './transcription';
import type { RecordedSound, RecordingReader, TranscriptionSession } from './transcription';
import { habitLines, lineOf, QUESTION } from './understood';
import type { LineChange, ReadingEvent } from './understood';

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
  /**
   * Whether the recording in the sheet can be sent for its words: the owner
   * switched that on and gave it a key, there is a recording with nothing typed
   * beside it, and it is not already out.
   */
  getCanHear: () => boolean;
  /** Send the recording in the sheet for its words. The owner's tap, and one request. */
  hear: () => void;
  /** The sound of the recording in the sheet, for playing it back. */
  loadClip: () => Promise<ArrayBuffer>;

  // What can be done once the saved note has been read. Each does nothing when
  // there is no such line, and nothing while that line is busy.

  /** Ask again about a note that came back unread. The owner's tap, and one request. */
  readAgain: () => void;
  /** Record what one line offers, or take back what it recorded. */
  toggle: (line: string) => void;
  /** Answer the one question: with one of its answers, or with null to leave things as they are. */
  answer: (choice: string | null) => void;
  /** Carry out one proposal. `ref` is which open commitment it is about, where there is a choice. */
  accept: (line: string, ref: string | null) => void;
  /** Take back an answer, or a proposal that was carried out. */
  undo: (line: string) => void;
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
  /** The owner turned to the keyboard: their own words are coming, and nobody else's are wanted. */
  toType: boolean;
}

/** A new capture's identity: the id its pulse will carry, and the instant it began. */
function begin(): CaptureIdentity {
  return { id: newId(), at: new Date().toISOString() };
}

type Restored = Extract<CaptureEvent, { type: 'restored' }>;

/**
 * Words a sheet was closed on that this device would take neither as a draft
 * nor as a note. Memory is then the only place they are, and it is this
 * module's rather than the sheet's: each view has a sheet of its own, and going
 * from one to another puts the first away for good.
 */
let leftBehind: Restored | null = null;

/** `notes` reads a saved note, where the owner has switched that on. Without it a sheet ends at the note being saved. */
export function createCapture(notes?: NoteReader): Capture {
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
  let heldSound: { id: string; pieces: readonly Blob[]; mime: string } | null = null;

  /**
   * What the owner switched on to read a finished recording, once it has been
   * looked up and found usable. Null until then, and null when there is none:
   * either way nothing is sent.
   */
  let reader: RecordingReader | null = null;
  /** Recordings that are out being read, and the way to call each back. */
  const reading = new Map<string, AbortController>();

  /**
   * The words on screen are at one version, and the device has another. They are
   * the same number exactly when everything typed is written down; a write that
   * fails, or has yet to finish, leaves them apart without anyone having to
   * remember that it did.
   */
  let wordsNow = 0;
  let wordsWritten = 0;
  let wordsTimer = 0;

  /**
   * Whether a note saved here will be read. Looked up when the sheet comes up,
   * so that a saved note can say at once what is happening to it, and kept as
   * the question itself for the save that is quicker than the answer.
   */
  let reads = false;
  let asksWhether: Promise<boolean> = Promise.resolve(false);
  /** The way back from whatever a line has carried out. */
  const undos = new Map<string, Undo>();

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
   * anyone's hands: a phone put away, the sheet closed. A page can go without
   * asking, so "a moment ago" is as far behind as the device is ever allowed
   * to be.
   */
  async function writeWords(): Promise<void> {
    window.clearTimeout(wordsTimer);
    wordsTimer = 0;
    const { capture, text, heardBy } = state;
    if (wordsNow === wordsWritten || capture === null) return;
    const version = wordsNow;
    try {
      await keepWords(capture, { text, heardBy });
      wordsWritten = Math.max(wordsWritten, version);
    } catch (error) {
      // Still on screen, or in memory if the sheet has gone: the next change
      // tries again, and so does the next open.
      if (import.meta.env.DEV) console.error('Failed to keep a draft:', error);
    }
  }

  function changeWords(): void {
    wordsNow += 1;
    // One already on its way will take these with it. Starting it again would
    // put it off for as long as the typing lasts.
    if (wordsTimer !== 0) return;
    wordsTimer = window.setTimeout(() => void writeWords(), WORDS_DELAY_MS);
  }

  /** Nothing in the sheet is owed to the device: it was saved, or thrown away, or is no longer this sheet's. */
  function forgetWords(): void {
    window.clearTimeout(wordsTimer);
    wordsTimer = 0;
    wordsWritten = wordsNow;
  }

  /** The words in this sheet, when this device never took them. */
  function stranded(): Restored | null {
    const { phase, capture, text, heardBy, clip } = state;
    if (wordsNow === wordsWritten || phase === 'saved' || capture === null || isBlank(text)) return null;
    // A recording it would not take either is gone, and does not come back as
    // something that can be played.
    return { type: 'restored', capture, text, heardBy, clip: clip?.kept ? clip : null };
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
    forgetWords();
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
      toType: false,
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
    heldSound = { id: capture.id, pieces: mine.pieces, mime: recorder.mime };
    send({ type: 'granted', id: capture.id });
    void hearAlong(mine);
  }

  /** Let a recogniser listen too, if the owner switched one on. The recording never waits for it. */
  async function hearAlong(mine: Recording): Promise<void> {
    try {
      const provider = await chosenProvider();
      // One that reads the finished recording has nothing to do until it is.
      if (readsRecordings(provider)) return;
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
        if (state.capture?.id === id && !isBlank(state.text)) {
          changeWords();
          await writeWords();
        }
        return;
      }

      const kept = (await mine.keeper?.finish(end.durationMs)) ?? false;
      const clip: Clip = { durationMs: end.durationMs, kept };
      // Words are expected only where something is really about to fetch them:
      // a sheet that says it is waiting has to be waiting for something.
      const mime = mine.recorder?.mime;
      const sendNow = words === null && mime !== undefined ? readerFor(mine, end.why) : null;
      send({ type: 'ended', id, clip, why: end.why, expecting: words !== null || sendNow !== null });
      if (words !== null) await takeWords(capture, words);
      else if (sendNow !== null && mime !== undefined) {
        await readSound(capture, sendNow, { blob: new Blob(mine.pieces, { type: mime }), mime, durationMs: end.durationMs });
      }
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
    await putHeard(capture, heard.text, words.by, heard.complete);
  }

  /** Words that came back for a recording: into the field if it is still this sheet's, and written down either way. */
  async function putHeard(capture: CaptureIdentity, text: string, by: string, complete: boolean): Promise<void> {
    const { id } = capture;
    if (state.capture?.id !== id) {
      // The sheet has moved on. The words belong with their recording, which is
      // waiting on this device; if that was thrown away they are not kept.
      await keepWords(capture, { text, heardBy: by }).catch(() => undefined);
      return;
    }
    send({ type: 'heard', id, text, by, complete });
    if (state.text !== text) return;
    changeWords();
    await writeWords();
  }

  // ── A recording sent for its words ───────────────────────────────────────

  /** Look up what reads a finished recording here, if the owner switched anything on. Asked when the sheet comes up. */
  async function findReader(): Promise<void> {
    const mine = opening;
    let found: RecordingReader | null = null;
    try {
      found = await recordingReader();
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to look up what reads a recording:', error);
    }
    if (mine !== opening || found === reader) return;
    reader = found;
    notify();
  }

  /**
   * Whether the recording that has just ended goes for its words by itself.
   *
   * Only when stopping it was the owner asking for a note: they stopped it, or
   * it ran to its limit under their hand, with the sheet still open on it and
   * no turn to the keyboard. A recording that ended because a call came in, or
   * because Meridian left the screen, waits — sending is charged for, and
   * nobody was there to want it. It is one tap away when they come back.
   */
  function readerFor(mine: Recording, why: StopReason): RecordingReader | null {
    if (reader === null || mine.toType) return null;
    if (why !== 'stopped' && why !== 'too-long') return null;
    if (!isOpen || state.capture?.id !== mine.capture.id) return null;
    return reader;
  }

  /** Send one recording, once, and put what comes back where the owner can correct it. */
  async function readSound(capture: CaptureIdentity, by: RecordingReader, sound: RecordedSound): Promise<void> {
    const { id } = capture;
    const out = new AbortController();
    reading.set(id, out);
    try {
      const read = await by.transcribe(sound, out.signal);
      if (read.text === null) send({ type: 'unheard', id, why: read.why });
      else if (isBlank(read.text)) send({ type: 'unheard', id, why: 'silent' });
      else await putHeard(capture, read.text, by.label, true);
    } catch (error) {
      // A provider is asked never to reject. One that does has still not returned words.
      if (import.meta.env.DEV) console.error('Failed to read a recording:', error);
      send({ type: 'unheard', id, why: 'failed' });
    } finally {
      if (reading.get(id) === out) reading.delete(id);
    }
  }

  /** The sound of the recording in the sheet, with what the recorder called it. */
  async function soundInSheet(id: string, durationMs: number): Promise<RecordedSound | null> {
    try {
      if (heldSound?.id === id) {
        const { mime } = heldSound;
        return { blob: new Blob([...heldSound.pieces], { type: mime }), mime, durationMs };
      }
      const mime = waiting.find((one) => one.id === id)?.audio?.mime ?? (await look())?.find((one) => one.id === id)?.audio?.mime;
      if (mime === undefined) return null;
      return { blob: new Blob([await loadSound(id)], { type: mime }), mime, durationMs };
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to load a recording to be read:', error);
      return null;
    }
  }

  /** The owner's tap on "turn into words": one request for the recording beside the field. */
  function hear(): void {
    const by = reader;
    const { capture, clip } = state;
    if (!isOpen || by === null || capture === null || clip === null || !canAskForWords(state)) return;
    const { id } = capture;
    // Already out, for this recording: a second tap is not a second request.
    if (reading.has(id) || finishing.has(id)) return;
    send({ type: 'expect', id });
    if (!state.expecting) return;
    finishing.add(id);
    updateHolds();
    void (async () => {
      try {
        const sound = await soundInSheet(id, clip.durationMs);
        if (sound === null) send({ type: 'unheard', id, why: 'failed' });
        else await readSound(capture, by, sound);
      } finally {
        finishing.delete(id);
        updateHolds();
        announceCaptureChanged();
      }
    })();
  }

  /** Stop waiting for the browser's prompt. If it is answered later, the stream is released as it arrives. */
  function stopAsking(): void {
    recording?.permission.abort();
    recording = null;
  }

  // ── A saved note sent for what it says ───────────────────────────────────

  /** Look up whether notes are read here. Asked when the sheet comes up. */
  function findWhetherRead(): void {
    const mine = opening;
    reads = false;
    asksWhether = notes === undefined ? Promise.resolve(false) : notes.isOn().catch(() => false);
    void asksWhether.then((on) => {
      if (mine === opening) reads = on;
    });
  }

  const aboutNote = (id: string, event: ReadingEvent): void => send({ type: 'reading', id, event });

  /**
   * Have the note that has just been saved read, once.
   *
   * It is the save that leads here, or the owner's own "try again", and nothing
   * else does. The sheet may be closed long before the answer comes: what is
   * clear in it is recorded all the same, because that is what was switched on,
   * and it is then on the habit's own sheet with a way to correct it.
   */
  async function understand(id: string, note: CapturedNote): Promise<void> {
    if (notes === undefined) return;
    try {
      const came = await notes.read(note);
      aboutNote(id, came.read ? { type: 'understood', came } : { type: 'unread', why: came.why });
    } catch (error) {
      // A reader is asked never to reject. One that does has still not read it.
      if (import.meta.env.DEV) console.error('Failed to have a note read:', error);
      aboutNote(id, { type: 'unread', why: 'failed' });
    }
  }

  /** One control on one line. The line is busy from the tap, and ends where the work left it. */
  async function act(line: string, work: (reader: NoteReader, note: CapturedNote) => Promise<LineChange>): Promise<void> {
    const { capture, note } = state;
    const now = lineOf(state.reading, line);
    if (notes === undefined || capture === null || note === null || now === null || now.busy) return;
    const { id } = capture;
    aboutNote(id, { type: 'acting', line });
    try {
      const change = await work(notes, note);
      aboutNote(id, { type: 'acted', line, change });
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to act on what a note said:', error);
      aboutNote(id, { type: 'notActed', line });
    }
  }

  /** What was understood, while it is on the sheet. */
  const understood = () => (state.reading?.phase === 'back' ? state.reading.came.effects : null);

  function toggle(line: string): void {
    const effects = understood();
    const effect = effects === null ? undefined : habitLines(effects).find((one) => one.id === line);
    if (effect === undefined) return;
    void act(line, async (reader, note) => {
      if (lineOf(state.reading, line)?.standing === 'done') {
        await reader.drop(note, effect);
        return { standing: 'offered' };
      }
      return { standing: 'done', mark: await reader.keep(note, effect), undoable: true };
    });
  }

  function answer(choice: string | null): void {
    const question = understood()?.question ?? null;
    if (question === null) return;
    if (choice === null) {
      void act(QUESTION, async () => ({ standing: 'declined' }));
      return;
    }
    if (question.kind === 'contradiction') {
      if (choice !== MISSED) return;
      void act(QUESTION, async (reader, note) => {
        const undo = await reader.overrule(note, question);
        if (undo !== null) undos.set(QUESTION, undo);
        const clear = question.claims.every((claim) => claim.counted === 'ceiling');
        return { standing: 'done', mark: clear ? 'check' : 'miss', chose: choice, undoable: undo !== null };
      });
      return;
    }
    const picked = question.choices.find((one) => one.id === choice);
    if (picked === undefined) return;
    void act(QUESTION, async (reader, note) => {
      const mark = await reader.keep(note, picked);
      undos.set(QUESTION, () => reader.drop(note, picked));
      return { standing: 'done', mark, chose: choice, undoable: true };
    });
  }

  function accept(line: string, ref: string | null): void {
    const proposal = understood()?.proposals.find((one) => one.id === line);
    if (proposal === undefined || lineOf(state.reading, line)?.standing === 'done') return;
    void act(line, async (reader, note) => {
      undos.set(line, await reader.carryOut(note, proposal, ref));
      return { standing: 'done', chose: ref, undoable: true };
    });
  }

  function undo(line: string): void {
    const back = undos.get(line);
    if (back === undefined || lineOf(state.reading, line)?.undoable !== true) return;
    void act(line, async () => {
      await back();
      undos.delete(line);
      return { standing: 'offered' };
    });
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
    const left = stranded() ?? leftBehind;
    leftBehind = null;
    forgetWords();
    send({ type: 'opened' });
    updateHolds();
    watchPage();
    undos.clear();
    void findReader();
    findWhetherRead();
    if (left !== null) {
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
    void writeWords().then(() => {
      if (!isOpen) leftBehind = stranded() ?? leftBehind;
    });
    updateHolds();
  }

  async function save(): Promise<CapturedNote | null> {
    if (!canSave(state) || state.capture === null) return null;
    const { capture, text } = state;
    const { id, at } = capture;
    const whether = asksWhether;
    send({ type: 'save' });
    // Written down under the note's own id as well, and asked for first. If the
    // page goes before the note lands, the next open finds either the pulse, and
    // clears this away, or these words, and offers them back. Not waited for:
    // drafts are in a database of their own, and trouble there is no reason to
    // hold up a note the journal would take.
    void writeWords();
    try {
      const note = await saveNote({ id, at, text });
      // Unless the sheet has since been opened on something else.
      if (state.capture?.id === id) forgetWords();
      if (leftBehind?.capture.id === id) leftBehind = null;
      const known = reads;
      send({ type: 'saved', id, note, reading: known });
      if (heldSound?.id === id) heldSound = null;
      void settle(id).catch(() => undefined);
      // Saved, and said to be. Only now is anybody asked what it says.
      if (known) void understand(id, note);
      else {
        void whether.then((on) => {
          if (!on) return;
          aboutNote(id, { type: 'reading' });
          void understand(id, note);
        });
      }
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
    forgetWords();
    heldSound = null;
    // Out being read: called back. Whatever it would have said is not wanted.
    reading.get(id)?.abort();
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
      if (recording !== null) {
        recording.words = null;
        recording.toType = true;
      }
      send({ type: 'stop', id: state.capture.id, toType: true });
      recording?.recorder?.stop();
    },
    type,
    save,
    discard,
    getCanHear: () => reader !== null && isOpen && canAskForWords(state),
    hear,
    readAgain: () => {
      const { capture, note, reading } = state;
      if (capture === null || note === null || reading?.phase !== 'unread') return;
      aboutNote(capture.id, { type: 'reading' });
      void understand(capture.id, note);
    },
    toggle,
    answer,
    accept,
    undo,
    loadClip: async () => {
      const id = state.capture?.id;
      if (id === undefined) throw new Error('there is no recording here');
      if (heldSound?.id !== id) return loadSound(id);
      return joinSound(await Promise.all(heldSound.pieces.map((piece) => piece.arrayBuffer())));
    },
  };
}
