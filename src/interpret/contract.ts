/**
 * Interpretation — what is asked about one saved note, and what may be answered.
 *
 * The owner says something once, naturally, and it can hold several facts at a
 * time: what was done, what was not, for how long, on which days, what is only
 * planned. Reading that takes judgment about language, and there is none in
 * this codebase: no word list, no pattern, no rule about what a phrase means. A
 * PROVIDER reads the note, and this file is the whole of what passes between
 * the two. Which provider it is, whether one is switched on at all, and when it
 * may be asked are all decided elsewhere (`services/interpretation.ts`).
 *
 *     request  ──▶  a provider reads the words  ──▶  reply
 *                                                      │ validate.ts
 *                                                      ▼
 *     effects  ◀──  effects.ts  ◀──  one Interpretation for that revision
 *
 * Three rules shape every type here.
 *
 *  - **The request is the minimum.** The note, when and where it was said, and
 *    what the owner calls the things it may be about. No history, no targets,
 *    no calendar, no commitments, no names of people.
 *  - **A reply has an honest way to say every awkward thing.** A plan, a day
 *    nobody named, a habit two goals could claim, a person mentioned in passing:
 *    each has a place of its own, so that none has to be squeezed into "done".
 *  - **Nothing in a reply is an instruction.** It says what the note says. What
 *    follows from that is this app's to decide and the owner's to confirm.
 *
 * Shapes and limits only: no clock, no storage, no network, no page.
 */

import type { Area } from '../direction/types';

export const INTERPRETATION_FORMAT = 'meridian.interpretation';
/** Raised when a request or a reply stops meaning what it meant. Another version is refused, not half-read. */
export const INTERPRETATION_VERSION = 1;

// ============================================================================
// What is asked
// ============================================================================

/**
 * How a goal is counted, as far as somebody reading a note has to know. It is
 * there to help with the reading and for nothing else: whether a goal is sent
 * at all, and what may be recorded about it, is never decided by this.
 *
 *  - `target`  — something to do, or an amount to reach;
 *  - `ceiling` — something to stay under. An occurrence uses it up, and a day
 *                said to have had none is a clear day;
 *  - `plain`   — done or not done, and nobody has said what enough would be.
 */
export type Counted = 'target' | 'ceiling' | 'plain';

/** One goal a note may be about. Its number, its importance and its history stay here. */
export type RequestGoal = {
  id: string;
  area: Area;
  /** What the owner calls it. */
  title: string;
  /** Other names the owner gave it. */
  aliases: string[];
  counted: Counted;
  /** The unit an amount for it is given in (`hours`, `g`), or null when all that matters is whether it happened. */
  unit: string | null;
};

/** One part of the owner's work morning. */
export type RequestPart = { id: string; label: string };

/** The part that stands for all of them: "finished my morning work". */
export const WHOLE_MORNING = 'all';

export type InterpretationRequest = {
  format: typeof INTERPRETATION_FORMAT;
  version: typeof INTERPRETATION_VERSION;
  noteId: string;
  /** Which wording of the note this is (`revision.ts`). Opaque to whoever reads it. */
  revision: string;
  text: string;
  /** ISO instant the owner began. "Today" in the note means this day, however late it is read. */
  at: string;
  /** IANA zone the owner's days are counted in. */
  zone: string;
  /** The local day of `at` in that zone, `YYYY-MM-DD`. */
  day: string;
  goals: RequestGoal[];
  /** Empty when the owner keeps no work morning. */
  morning: RequestPart[];
};

// ============================================================================
// What may be answered
// ============================================================================

/**
 * When something was, or will be.
 *
 *  - `day`       — one day the words name or plainly mean;
 *  - `every-day` — each day of a stretch, both ends included, because the words
 *                  say every day of it: "no sweets at all this week";
 *  - `unstated`  — which day, or from when, was not said: "recently", "lately",
 *                  "three times this week". Nothing is recorded from it, and
 *                  nobody has to invent a day in order to answer.
 */
export type When =
  | { extent: 'day'; day: string }
  | { extent: 'every-day'; from: string; to: string }
  | { extent: 'unstated' };

/**
 * What the words say about it.
 *
 *  - `stated`    — they say that it happened, or that it did not;
 *  - `implied`   — it is likely from what they say, and they do not say it;
 *  - `mentioned` — the thing or the person is named and nothing is claimed.
 *                  Mentioning somebody is never proof of time spent with them.
 */
export type Basis = 'stated' | 'implied' | 'mentioned';

/**
 * A measured amount, for each day it is said of.
 *
 * `quality` is how it is known: the owner's own number, a typical-portion guess
 * by whoever read the note, or the owner putting an earlier number right. They
 * are never the same thing and are kept apart all the way down.
 */
export type SaidAmount = {
  value: number;
  /** Exactly the goal's own unit. */
  unit: string;
  quality: 'stated' | 'estimated' | 'corrected';
  /** True when the words give the day's total rather than one part of it. */
  total: boolean;
};

/** One thing the note says about one goal. */
export type SaidObservation = {
  goalId: string;
  /** Other goals the same words could just as well be about. Not empty means: ask. */
  alsoPossible: string[];
  /**
   * `done`: what the goal counts happened; for a ceiling, there was an
   * occurrence. `not-done`: the words expressly say it did not. "Not yet" is
   * neither, and is not an observation at all.
   */
  state: 'done' | 'not-done';
  basis: Basis;
  when: When;
  /** How many times on each of those days, when the words give a number. Null when they only say that it happened. */
  times: number | null;
  /** How much on each of those days. "Slept five hours" is `done` with five hours: whether that was enough is not the note's to say. */
  amount: SaidAmount | null;
  /** The words it rests on, for the receipt. */
  wording: string;
};

/** Something that has not happened. Never recorded as done, whatever day it is about. */
export type SaidIntention = { goalId: string | null; when: When; wording: string };

/** Parts of the work morning the words say are finished. One sentence can cover several. */
export type SaidMorning = { partIds: string[]; day: string; wording: string };

/** A stretch of days with a character of its own: "visitors until Monday". */
export type SaidContext = {
  label: string;
  from: string;
  /** The last day included, or null when no end was said. */
  to: string | null;
  areas: Area[];
  effect: 'protect' | 'emphasise' | 'ease';
  wording: string;
};

/**
 * A change to something the owner has undertaken to do. The reader is never
 * told what those things are, so it can only say what the words call this one,
 * and the owner picks which it is.
 */
export type SaidCommitment = {
  change: 'finished' | 'new' | 'moved';
  /** What the words call it, in a few of them. */
  title: string;
  dueDay: string | null;
  /** Minutes from local midnight, when the words give a time. */
  dueMinute: number | null;
  wording: string;
};

/**
 * One note, read. The only thing the rest of the app ever sees: everything in
 * it has been checked, and there is at most one for a revision.
 */
export type Interpretation = {
  noteId: string;
  revision: string;
  observations: SaidObservation[];
  intentions: SaidIntention[];
  morning: SaidMorning[];
  contexts: SaidContext[];
  commitments: SaidCommitment[];
};

export const READING_LISTS = ['observations', 'intentions', 'morning', 'contexts', 'commitments'] as const;
export type ReadingList = (typeof READING_LISTS)[number];

/**
 * What comes back over the wire: whose words were read, and what was read in
 * them. The first two are written by the code that carried the request and not
 * by whatever read the note, so an answer cannot name a note it was not given.
 */
export type InterpretationReply = { noteId: string; revision: string; reading: unknown };

// ============================================================================
// Limits
// ============================================================================

/** About ten minutes of talking. Longer than any note, and short enough to be one small request. */
export const MAX_NOTE_CHARS = 8_000;
export const MAX_GOALS = 200;
/** Of one kind, in one note. Past it, what came back is not a reading of a note. */
export const MAX_STATEMENTS = 24;
/** The words behind one statement: a clause, not the note over again. */
export const MAX_WORDING_CHARS = 280;
/** What an area, a context or a part of a morning may be called (`directionRows.ts` holds the same line). */
export const MAX_LABEL_CHARS = 60;
export const MAX_TITLE_CHARS = 120;
/** Nobody does one thing more often than this in a day and then says so. */
export const MAX_TIMES = 50;
export const MAX_AMOUNT = 1_000_000;

/**
 * The longest stretch one statement may cover, and the most days one note may
 * speak for in all. A quarter is a long truthful report, and every day of it is
 * a line in a journal that is never rewritten.
 */
export const MAX_RANGE_DAYS = 92;
export const MAX_DAYS_PER_NOTE = 200;

/**
 * How far from the note's own day a statement may point. A year, and the
 * reason is January: a day placed in the wrong year is a year out, and lands
 * outside this.
 */
export const MAX_DAYS_AWAY = 360;
