/**
 * The capture sheet, as a machine.
 *
 *            ask            granted             stop
 *   ready ────────▶ asking ────────▶ recording ───────▶ stopping
 *     ▲  ▲            │                  │                  │
 *     │  └─ refused ──┘   cancelled ─────┤   ended: empty ──┤
 *     │  └──────────────────────────────◀┴──────────────────┘
 *     │                                       ended: a clip │
 *     │ discard                                             ▼
 *     └───────────────────────────────────────────────── recorded
 *
 *   ready    ─┐  save            saved
 *   recorded ─┴───────▶ saving ───────▶ saved
 *      ▲                  │
 *      └──── saveFailed ──┘
 *
 * `ready` is the field with nothing recorded beside it; `recorded` is the same
 * field with a clip beside it. Typing is an event in both and a phase of its
 * own in neither, which is what keeps it equal to speaking rather than a
 * fallback from it. It is honoured in `stopping` too: an owner who turned from
 * the microphone to the keyboard does not wait for the recorder to finish.
 *
 * `saved` is the end of it: the note is durable and nothing that follows can
 * change that. Where the owner has switched on something that reads notes, what
 * it makes of this one is a small machine of its own beside the saved note
 * (`understood.ts`), held here as `reading`.
 *
 * The microphone, the store and the clock all answer late, and an answer can
 * arrive for a capture that has since been closed, cancelled or replaced. So
 * every such event names the capture it is about, and an event about any other
 * one — or one that makes no sense in the current phase — changes nothing.
 *
 * Pure: no clock, no storage, no React. The words for a `Notice` are in
 * `copy.ts`.
 */

import type { CapturedNote } from './contract';
import type { Unheard } from './transcription';
import { reduceReading } from './understood';
import type { Reading, ReadingEvent } from './understood';

export type Phase = 'ready' | 'asking' | 'recording' | 'stopping' | 'recorded' | 'saving' | 'saved';

/** Minted when the owner begins. The id becomes the pulse's id, the instant its `at`. */
export interface CaptureIdentity {
  id: string;
  /** ISO instant. */
  at: string;
}

/** What is known about a recording once it is over. Never what was said in it. */
export interface Clip {
  durationMs: number;
  /** False when this device refused to store it, so it lasts only as long as the sheet. */
  kept: boolean;
}

/** Why the microphone did not start. */
export type RefusalReason =
  | 'insecure'
  | 'unsupported'
  | 'blocked'
  | 'dismissed'
  | 'not-allowed'
  | 'no-device'
  | 'busy'
  | 'mic-failed'
  | 'full'
  | 'no-store';

/** Why a recording ended. `stopped` is the owner; everything else happened to them. */
export type StopReason = 'incomplete' | 'stopped' | 'interrupted' | 'hidden' | 'too-long' | 'too-big' | 'recorder-failed';

/** The last thing worth one plain line. */
export type Notice =
  | RefusalReason
  | Exclude<StopReason, 'stopped'>
  | 'empty'
  | 'not-kept'
  | 'no-words'
  | 'part-heard'
  /** The recording was to be sent for its words, and they did not come back. One for each reason worth telling apart. */
  | 'words-offline'
  | 'words-key'
  | 'words-credit'
  | 'words-busy'
  | 'words-model'
  | 'words-timeout'
  | 'words-failed'
  | 'restored'
  | 'not-saved';

export interface CaptureState {
  phase: Phase;
  /** Null until the owner has begun: nothing said, nothing typed. */
  capture: CaptureIdentity | null;
  text: string;
  /**
   * The label of the recogniser that produced `text`, or null for the owner's
   * own words. It stays through corrections: a corrected transcript is still
   * one, and the owner is still the one checking it.
   */
  heardBy: string | null;
  clip: Clip | null;
  /** The owner chose to type while a recording was running, and the recorder has not finished with it yet. */
  typing: boolean;
  /** Words have been asked for — a recogniser was listening, or the recording has been sent — and have not come yet. */
  expecting: boolean;
  /** Ephemeral, never savable and never written to the journal. */
  preview?: string;
  notice: Notice | null;
  /** The saved note. Set only once its write is durable. */
  note: CapturedNote | null;
  /** What has become of reading it. Null until there is a note, and for good when nothing reads notes here. */
  reading: Reading | null;
}

export type CaptureEvent =
  /** The sheet has opened: start clean. */
  | { type: 'opened' }
  /** Something kept from last time, offered back. */
  | { type: 'restored'; capture: CaptureIdentity; text: string; heardBy: string | null; clip: Clip | null }
  | { type: 'ask'; capture: CaptureIdentity }
  | { type: 'refused'; id: string; reason: RefusalReason }
  | { type: 'granted'; id: string }
  /** `toType` when what stopped it was the owner turning to the keyboard. */
  | { type: 'stop'; id: string; toType?: boolean }
  /**
   * The recorder is finished and every track is released. A null clip had
   * nothing in it. `expecting` when a recogniser still owes an answer about it.
   */
  | { type: 'ended'; id: string; clip: Clip | null; why: StopReason; expecting?: boolean }
  /** A recogniser the owner switched on heard something. Never sent for anything less than its actual text. */
  | { type: 'preview'; id: string; text: string }
  | { type: 'heard'; id: string; text: string; by: string; complete: boolean }
  /** It heard nothing, or never said. `why` when what was asked can say why not. */
  | { type: 'unheard'; id: string; why?: Unheard }
  /** The owner has asked for the words of the recording beside the field, and it is on its way to be read. */
  | { type: 'expect'; id: string }
  /** Thrown away on purpose, at any point before a save. */
  | { type: 'discard' }
  /** `capture` is used only when this is what begins one. */
  | { type: 'type'; text: string; capture: CaptureIdentity }
  | { type: 'save' }
  /** `reading` when the note is on its way to be read as this is said. */
  | { type: 'saved'; id: string; note: CapturedNote; reading?: boolean }
  | { type: 'saveFailed'; id: string }
  /** Something about the saved note being read. What may follow what is `understood.ts`'s to say. */
  | { type: 'reading'; id: string; event: ReadingEvent };

export const INITIAL: CaptureState = {
  phase: 'ready',
  capture: null,
  text: '',
  heardBy: null,
  clip: null,
  typing: false,
  expecting: false,
  notice: null,
  note: null,
  reading: null,
};

/** Whether there are any words here at all. The only question ever asked about them. */
export function isBlank(text: string): boolean {
  return text.trim().length === 0;
}

/** The field can be typed into: before, or beside, a recording — never during a save. */
export function isWriting(state: CaptureState): boolean {
  return state.phase === 'ready' || state.phase === 'recorded';
}

/** The microphone is in use, or has been asked for. */
export function isListening(state: CaptureState): boolean {
  return state.phase === 'asking' || state.phase === 'recording' || state.phase === 'stopping';
}

/** The recording controls are what to show. Otherwise it is the field. */
export function showsRecorder(state: CaptureState): boolean {
  return isListening(state) && !state.typing;
}

/**
 * A new recording can begin only from an empty sheet. A capture is one
 * utterance, spoken or typed; recording over words already in the field would
 * leave audio that the saved text says nothing about.
 */
export function canRecord(state: CaptureState): boolean {
  return state.phase === 'ready' && state.clip === null && isBlank(state.text);
}

/**
 * The last answer was not about this attempt but about this browser, or about
 * what is already waiting, and asking again would only repeat it.
 */
const NOT_WORTH_ASKING: readonly Notice[] = ['insecure', 'unsupported', 'full'];

/** Whether to put the microphone in front of the owner. */
export function offersRecording(state: CaptureState): boolean {
  return canRecord(state) && (state.notice === null || !NOT_WORTH_ASKING.includes(state.notice));
}

export function canSave(state: CaptureState): boolean {
  return isWriting(state) && state.capture !== null && !isBlank(state.text);
}

/**
 * What to say when words were asked for and did not come. Null for the one
 * reason that needs no saying: the owner threw the recording away meanwhile.
 */
export const UNHEARD_NOTICE: Readonly<Record<Unheard, Notice | null>> = {
  offline: 'words-offline',
  model: 'words-model',
  timeout: 'words-timeout',
  key: 'words-key',
  credit: 'words-credit',
  busy: 'words-busy',
  failed: 'words-failed',
  silent: 'no-words',
  abandoned: null,
};

/** A recording with nothing typed beside it, whose words can be asked for: once, and not while they are on their way. */
export function canAskForWords(state: CaptureState): boolean {
  return state.phase === 'recorded' && state.clip !== null && isBlank(state.text) && !state.expecting;
}

function isCurrent(state: CaptureState, id: string): boolean {
  return state.capture !== null && state.capture.id === id;
}

/** Where the field goes back to: beside its clip when there is one. */
function resting(clip: Clip | null): Phase {
  return clip === null ? 'ready' : 'recorded';
}

function type(state: CaptureState, text: string, begun: CaptureIdentity): CaptureState {
  if (!isWriting(state) && state.phase !== 'stopping') return state;
  // These two are about a moment, and typing on is the owner moving past it.
  // The rest describe how things stand, and stay until that changes.
  const notice = state.notice === 'not-saved' || state.notice === 'restored' ? null : state.notice;
  // Once there are words of the owner's own, nothing is being waited for.
  const expecting = state.expecting && isBlank(text);
  const heardBy = isBlank(text) ? null : state.heardBy;
  if (isBlank(text) && state.phase === 'ready') {
    // An emptied field with nothing recorded is a capture that never happened.
    return { ...state, text, capture: null, heardBy, expecting, notice };
  }
  return { ...state, text, capture: state.capture ?? begun, heardBy, expecting, preview: expecting ? state.preview : undefined, notice };
}

export function reduce(state: CaptureState, event: CaptureEvent): CaptureState {
  switch (event.type) {
    case 'opened':
      return INITIAL;

    case 'restored':
      // Only into an untouched sheet. The owner may have started typing, or
      // talking, in the moment it took to look.
      if (!canRecord(state) || state.capture !== null) return state;
      return {
        ...INITIAL,
        phase: resting(event.clip),
        capture: event.capture,
        text: event.text,
        heardBy: event.heardBy,
        clip: event.clip,
        notice: 'restored',
      };

    case 'ask':
      if (!canRecord(state)) return state;
      return { ...INITIAL, phase: 'asking', capture: event.capture };

    case 'refused':
      if (state.phase !== 'asking' || !isCurrent(state, event.id)) return state;
      return { ...INITIAL, notice: event.reason };

    case 'granted':
      if (state.phase !== 'asking' || !isCurrent(state, event.id)) return state;
      return { ...state, phase: 'recording' };

    case 'stop':
      if (state.phase !== 'recording' || !isCurrent(state, event.id)) return state;
      return { ...state, phase: 'stopping', typing: event.toType ?? false };

    case 'ended': {
      if (!isListening(state) || !isCurrent(state, event.id)) return state;
      if (event.clip === null) {
        // Turning straight to the keyboard is not an attempt at recording that
        // came to nothing, so there is nothing to report about it.
        const notice = state.typing ? null : 'empty';
        if (isBlank(state.text)) return { ...INITIAL, notice };
        return { ...state, phase: 'ready', typing: false, notice };
      }
      return {
        ...state,
        phase: 'recorded',
        clip: event.clip,
        typing: false,
        expecting: (event.expecting ?? false) && isBlank(state.text),
        // That the recording could not be stored matters more than why it
        // stopped: it is the one the owner has to act on now.
        notice: !event.clip.kept ? 'not-kept' : event.why === 'stopped' ? null : event.why,
      };
    }

    case 'preview':
      if (state.phase !== 'recorded' || !state.expecting || !isCurrent(state, event.id)) return state;
      return { ...state, preview: event.text };

    case 'heard':
      // Into an empty field only. Words the owner has started typing are
      // theirs, and a recogniser that answers late does not get to replace them.
      if (state.phase !== 'recorded' || !isCurrent(state, event.id)) return state;
      if (!isBlank(state.text) || isBlank(event.text)) return state;
      return {
        ...state,
        text: event.text,
        heardBy: event.by,
        preview: undefined,
        expecting: false,
        notice: event.complete ? state.notice : (state.notice ?? 'part-heard'),
      };

    case 'unheard': {
      if (state.phase !== 'recorded' || !isCurrent(state, event.id) || !state.expecting) return state;
      if (event.why === undefined) return { ...state, expecting: false, preview: undefined, notice: state.notice ?? 'no-words' };
      const told = UNHEARD_NOTICE[event.why];
      // A reason is news about this attempt, so it replaces what was said about
      // the last one. Except that the recording is not stored: that is still
      // the thing the owner has to act on first.
      const notice = told === null || state.notice === 'not-kept' ? state.notice : told;
      return { ...state, expecting: false, preview: undefined, notice };
    }

    case 'expect':
      if (!isCurrent(state, event.id) || !canAskForWords(state)) return state;
      // Asking again is moving past whatever the last attempt came to.
      return { ...state, expecting: true, notice: state.notice === 'not-kept' ? state.notice : null };

    case 'discard':
      if (state.phase === 'saving' || state.phase === 'saved') return state;
      return INITIAL;

    case 'type':
      return type(state, event.text, event.capture);

    case 'save':
      if (!canSave(state)) return state;
      return { ...state, phase: 'saving', notice: null };

    case 'saved':
      if (state.phase !== 'saving' || !isCurrent(state, event.id)) return state;
      return {
        ...state,
        phase: 'saved',
        clip: null,
        expecting: false,
        notice: null,
        note: event.note,
        reading: event.reading ? reduceReading(null, { type: 'reading' }) : null,
      };

    case 'saveFailed':
      if (state.phase !== 'saving' || !isCurrent(state, event.id)) return state;
      return { ...state, phase: resting(state.clip), notice: 'not-saved' };

    case 'reading': {
      if (state.phase !== 'saved' || !isCurrent(state, event.id)) return state;
      const reading = reduceReading(state.reading, event.event);
      return reading === state.reading ? state : { ...state, reading };
    }
  }
}
