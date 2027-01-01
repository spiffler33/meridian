/**
 * Capture — the contract between the Pulse sheet and the rest of the app.
 *
 * The sheet is opened from the lake, from the Field Journal's dock, and from
 * the Pulse page. Whoever mounts it hands it these props; it owns everything
 * about getting one utterance safely onto the device — the microphone, the
 * recording, the transcript where one is genuinely available, the typed
 * alternative, and the pending note that survives a crash.
 *
 * What it never does is decide what a note MEANS. After a note is saved it can
 * show `suggestions`: structured actions the app derived from its own state
 * (the commitment currently in the sky, the five areas, the parts of a work
 * morning). They are offered, never applied; one tap accepts one, exactly
 * once. None of them is produced by reading the note's words.
 *
 * Where the owner has switched on something that reads notes, the sheet is also
 * given a `NoteReader`, and shows what the note itself said (the last section
 * here). The suggestions are then the way to do it by hand.
 */

import type { Area } from '../direction/types';
import type { Effects, HabitEffect, Proposal, Question } from '../interpret/effects';
import type { NoAnswer } from '../interpret/provider';

/** The note a suggestion is being accepted against. */
export interface CapturedNote {
  /** The saved pulse's id. */
  id: string;
  /** ISO instant of capture — the moment the owner began, not the moment it was saved. */
  at: string;
  text: string;
}

export type CaptureSuggestionKind = 'complete' | 'area' | 'morning' | 'stance' | 'context';

export interface CaptureSuggestion {
  /**
   * Stable for the proposal AND the source revision it was made against, e.g.
   * `complete:tower:<id>@<rev>`. A suggestion whose source has since changed
   * arrives with a different id, which is how a stale one is told apart.
   */
  id: string;
  kind: CaptureSuggestionKind;
  /** Display-ready: "Mark Project sign-off done", "Health", "Morning covered". */
  label: string;
  /** For `area`: the area's fixed colour, so the chip can carry its dot. */
  color?: string;
  /**
   * Accept it against the saved note. Resolves once the change is durable on
   * the device. Safe to call twice — the second call does nothing — but the
   * sheet must not rely on that: it disables the chip while one is in flight.
   */
  apply: (note: CapturedNote) => Promise<void>;
  /** Take it back. Present only where taking it back is safe. */
  undo?: (note: CapturedNote) => Promise<void>;
}

export interface PulseSheetProps {
  open: boolean;
  onClose: () => void;
  /**
   * Offered after a note is saved. Built by the caller at the moment the sheet
   * opened; the sheet does not refresh them.
   */
  suggestions: CaptureSuggestion[];
  /** "Pulse history" — the existing Pulse page. */
  onOpenHistory: () => void;
  /** Told after every durable save, so the caller can re-read what it shows. */
  onSaved?: (note: CapturedNote) => void;
  /** Reads a saved note, when the owner has switched that on. One for the life of the sheet. */
  reader?: NoteReader;
}

// ============================================================================
// Reading a saved note for what it says
// ============================================================================

/*
 * The suggestions above come from the app's own state and know nothing of the
 * note. This is the other path: the note itself, read by something the owner
 * switched on, and what it says checked off or offered. Off by default, and
 * with it off the sheet is exactly what it was.
 */

/**
 * Why a note was not read. The first five are a provider's own
 * (`interpret/provider.ts`); the rest are this app's.
 *
 *  - `unusable` an answer came back, and it was not a reading
 *  - `too-long` the note is longer than one is ever sent
 *  - `changed`  the note was corrected or deleted while it was out
 *  - `off`      nothing is switched on that could read it
 */
export type Unread = Exclude<NoAnswer, 'abandoned'> | 'unusable' | 'too-long' | 'changed' | 'off';

/**
 * How a recorded line stands, as the habit's own sheet would show the day.
 *
 *  - `check` it is checked off; for a ceiling, a clear day
 *  - `noted` it is on record and does not by itself make the day: five hours of
 *            a night that is asked to be seven, or a ceiling being used up
 *  - `miss`  it is recorded as not done
 */
export type Mark = 'check' | 'noted' | 'miss';

/** What was read in a note, and what has been done about it so far. */
export type Understood = {
  read: true;
  /** Names who read it: "Read by <by>". */
  by: string;
  /** The zone the days in `effects` are counted in. */
  zone: string;
  /** What the owner calls each area. */
  labels: Readonly<Record<Area, string>>;
  effects: Effects;
  /** False when this device would not store what was clear. Nothing was recorded, and each line can be tried again. */
  stored: boolean;
  /** For each line that was recorded, by its id. */
  marks: Readonly<Record<string, Mark>>;
};

export type NoteRead = Understood | { read: false; why: Unread };

/** Takes one change back. Rejects when it no longer can, having changed nothing. */
export type Undo = () => Promise<void>;

/**
 * What the sheet needs in order to show what a note said and to act on it.
 *
 * Everything here is called for the owner's own tap, or for the note they have
 * just saved with one. Every promise resolves once the change is durable on
 * this device and rejects without having made it.
 */
export interface NoteReader {
  /** Whether the owner switched on something that can read a note right now. */
  isOn: () => Promise<boolean>;
  /**
   * Read one note that has just been saved: one request, and never a second for
   * the same words unless the first came to nothing. What is clear, for habits
   * the owner opted in, is recorded before this resolves. Never rejects.
   */
  read: (note: CapturedNote) => Promise<NoteRead>;
  /** Record one line that was offered, or that was taken back. Says how it stands. */
  keep: (note: CapturedNote, effect: HabitEffect) => Promise<Mark>;
  /** Take back what one line recorded, and nothing else. */
  drop: (note: CapturedNote, effect: HabitEffect) => Promise<void>;
  /** The owner says that what was checked off did not happen. Null when that cannot be taken back. */
  overrule: (note: CapturedNote, question: Contradiction) => Promise<Undo | null>;
  /** Do what was proposed. `ref` is which open commitment it is about, where there was a choice. */
  carryOut: (note: CapturedNote, proposal: Proposal, ref: string | null) => Promise<Undo>;
}

export type Contradiction = Extract<Question, { kind: 'contradiction' }>;
