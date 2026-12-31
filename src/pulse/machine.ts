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
 * fallback from it.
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
export type StopReason = 'stopped' | 'interrupted' | 'hidden' | 'too-long' | 'too-big' | 'recorder-failed';

/** The last thing worth one plain line. */
export type Notice =
  | RefusalReason
  | Exclude<StopReason, 'stopped'>
  | 'empty'
  | 'not-kept'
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
  notice: Notice | null;
  /** The saved note. Set only once its write is durable. */
  note: CapturedNote | null;
}

export type CaptureEvent =
  /** The sheet has opened: start clean. */
  | { type: 'opened' }
  /** Something kept from last time, offered back. */
  | { type: 'restored'; capture: CaptureIdentity; text: string; heardBy: string | null; clip: Clip | null }
  | { type: 'ask'; capture: CaptureIdentity }
  | { type: 'refused'; id: string; reason: RefusalReason }
  | { type: 'granted'; id: string }
  | { type: 'stop'; id: string }
  /** The recorder is finished and every track is released. A null clip had nothing in it. */
  | { type: 'ended'; id: string; clip: Clip | null; why: StopReason }
  /** A recogniser the owner switched on heard something. Never sent for anything less than its actual text. */
  | { type: 'heard'; id: string; text: string; by: string }
  /** Thrown away on purpose, at any point before a save. */
  | { type: 'discard' }
  /** `capture` is used only when this is what begins one. */
  | { type: 'type'; text: string; capture: CaptureIdentity }
  | { type: 'save' }
  | { type: 'saved'; id: string; note: CapturedNote }
  | { type: 'saveFailed'; id: string };

export const INITIAL: CaptureState = {
  phase: 'ready',
  capture: null,
  text: '',
  heardBy: null,
  clip: null,
  notice: null,
  note: null,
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

/**
 * A new recording can begin only from an empty sheet. A capture is one
 * utterance, spoken or typed; recording over words already in the field would
 * leave audio that the saved text says nothing about.
 */
export function canRecord(state: CaptureState): boolean {
  return state.phase === 'ready' && state.clip === null && isBlank(state.text);
}

export function canSave(state: CaptureState): boolean {
  return isWriting(state) && state.capture !== null && !isBlank(state.text);
}

function isCurrent(state: CaptureState, id: string): boolean {
  return state.capture !== null && state.capture.id === id;
}

/** Where the field goes back to: beside its clip when there is one. */
function resting(clip: Clip | null): Phase {
  return clip === null ? 'ready' : 'recorded';
}

function type(state: CaptureState, text: string, begun: CaptureIdentity): CaptureState {
  if (!isWriting(state)) return state;
  // A failure notice is about an attempt, and typing on is the owner moving
  // past it. The rest describe how things stand and stay until they change.
  const notice = state.notice === 'not-saved' || state.notice === 'restored' ? null : state.notice;
  if (isBlank(text) && state.clip === null) {
    // An emptied field with nothing recorded is a capture that never happened.
    return { ...state, text, capture: null, heardBy: null, notice };
  }
  return { ...state, text, capture: state.capture ?? begun, notice };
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
      return { ...state, phase: 'stopping' };

    case 'ended': {
      const live = state.phase === 'asking' || state.phase === 'recording' || state.phase === 'stopping';
      if (!live || !isCurrent(state, event.id)) return state;
      if (event.clip === null) return { ...INITIAL, notice: 'empty' };
      return {
        ...state,
        phase: 'recorded',
        clip: event.clip,
        // That the recording could not be stored matters more than why it
        // stopped: it is the one the owner has to act on now.
        notice: !event.clip.kept ? 'not-kept' : event.why === 'stopped' ? null : event.why,
      };
    }

    case 'heard':
      // Into an empty field only. Words the owner has started typing are
      // theirs, and a recogniser that answers late does not get to replace them.
      if (state.phase !== 'recorded' || !isCurrent(state, event.id)) return state;
      if (!isBlank(state.text) || isBlank(event.text)) return state;
      return { ...state, text: event.text, heardBy: event.by };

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
      return { ...state, phase: 'saved', clip: null, notice: null, note: event.note };

    case 'saveFailed':
      if (state.phase !== 'saving' || !isCurrent(state, event.id)) return state;
      return { ...state, phase: resting(state.clip), notice: 'not-saved' };
  }
}
