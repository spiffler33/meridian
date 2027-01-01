/**
 * Habits inside the five lights — the shared contract for the compass build.
 *
 * A habit is not a new kind of record. It is a `Goal` that can be counted: one
 * with a cadence, a measurable target, a boundary or an explicit outcome. What
 * the owner did about it on a given local day is an `Observation`, and every
 * way of saying so — a tap on a circle, a spoken or typed report, a connected
 * source, a tick made in the old checklist — lands as one. One pure function
 * turns the observations for a goal and a day into a single `DayStatus`, so two
 * ways of reporting one thing are one counted result.
 *
 * The rules every implementation of these shapes keeps (NEXT.md):
 *
 *  - **Silence is never evidence.** A day with no observation is `unknown`. It
 *    is not a miss, it never breaks a run by itself, and nothing backfills it.
 *  - **A run breaks only on an explicit miss.** An unknown gap is not bridged
 *    either: the last confirmed run stays visible beside it, and a truthful
 *    report for the gap can join the two later.
 *  - **Enough is enough.** A target met is full. More than the target is still
 *    full. A ceiling is never a number to use up.
 *  - **Each area is judged alone.** Importance weighs goals inside one area and
 *    is never compared across areas. There is no combined score.
 *  - **Undo removes one assertion.** Taking back a tap removes the tap. Another
 *    independent confirmation of the same day still stands, and says where it
 *    came from.
 *
 * Pure shapes only. No clock, storage, DOM or reading of natural language.
 * Local days are `YYYY-MM-DD` in the profile's zone; months are `YYYY-MM`.
 */

import type { Area } from './types';

// ============================================================================
// Importance
// ============================================================================

/** How much a goal matters inside its own area. */
export type Importance = 'essential' | 'important' | 'nice';

/** First tuning values. A personal profile may override them; nothing asks the owner to. */
export const IMPORTANCE_WEIGHT: Readonly<Record<Importance, number>> = {
  essential: 5,
  important: 3,
  nice: 1,
};

/** What a goal with no stated importance is treated as. */
export const DEFAULT_IMPORTANCE: Importance = 'important';

export const IMPORTANCE_WORDS: Readonly<Record<Importance, string>> = {
  essential: 'Essential',
  important: 'Important',
  nice: 'Nice to have',
};

// ============================================================================
// Periods and units
// ============================================================================

/** The period a target or a ceiling is counted over. Weeks and months are real local ones for streaks and history. */
export type Per = 'day' | 'week' | 'month';

/**
 * What one unit of a target is.
 *
 *  - `days`  — distinct qualifying local days. At most one per day.
 *  - `times` — occurrences. Three sessions on two dates are three times and two days.
 *  - anything else — a quantity in the owner’s own unit (`hours`, `pages`),
 *    compared only with amounts in exactly that unit. There are no conversions.
 */
export type Unit = string;
export const UNIT_DAYS = 'days';
export const UNIT_TIMES = 'times';

/** Whether a unit is a quantity of something, rather than days or occurrences. */
export function isQuantity(unit: Unit | null | undefined): unit is Unit {
  return unit !== null && unit !== undefined && unit !== UNIT_DAYS && unit !== UNIT_TIMES;
}

/** How a goal is fed. */
export type HabitSources = {
  /** A circle the owner can tap. */
  manual: boolean;
  /**
   * What a spoken or typed report may do for this goal:
   *  - `off`    — nothing;
   *  - `ask`    — offer one confirmation;
   *  - `direct` — a clear report checks it off, with a receipt and an undo.
   */
  pulse: 'off' | 'ask' | 'direct';
};

export const DEFAULT_SOURCES: HabitSources = { manual: true, pulse: 'ask' };

/**
 * What a `Goal` gains in this build. Every field is optional and additive: a
 * goal that has none of them is exactly the goal it was.
 */
export type HabitFields = {
  /** A short name for a row ("Loom"). The owner's sentence stays in `text`. */
  name?: string;
  /** Other names the owner uses for it. Handed to an interpreter as context; never matched by code. */
  aliases?: string[];
  importance?: Importance;
  /** ISO weekdays it is asked on, 1 = Monday … 7 = Sunday. Absent = every day. Any other day is excused by schedule. */
  days?: number[];
  /**
   * What a day's measured amount has to be for that day to qualify — "eight
   * hours", "under forty pages". Only amounts in this exact unit are compared.
   */
  measure?: { unit: Unit; atLeast?: number; atMost?: number };
  /**
   * The owner has said that doing it is the whole of it: an explicit outcome,
   * asked once, or on each of `days` where it has them. Nothing becomes one by
   * being something that can be ticked: a habit with no number and without this
   * is counted when it happens, and is never weighed.
   */
  outcome?: boolean;
  sources?: HabitSources;
  /** The local day it starts being asked. Earlier days are not asked at all. */
  startDay?: string;
};

// ============================================================================
// Observations — what was said about a goal on a day, and by what
// ============================================================================

/**
 *  - `manual`    — the owner tapped it;
 *  - `pulse`     — derived from a note the owner spoke or typed;
 *  - `connected` — from a source that is genuinely connected;
 *  - `legacy`    — a tick in the old checklist, for a habit the owner mapped to this goal.
 */
export type ObservationSource = 'manual' | 'pulse' | 'connected' | 'legacy';

export type ObservationState = 'done' | 'missed' | 'excused';

/**
 * One assertion about one goal on one local day.
 *
 * Its `id` is its identity, and a replay writes the same id, which is what
 * makes a retry, a sync and an offline replay count once:
 *
 *  - a tap:            `m:<goalId>:<day>`
 *  - from a note:      `p:<pulseId>:<goalId>:<day>`
 *  - connected source: `c:<connector>:<sourceId>`
 *  - old checklist:    `l:<habitId>:<day>` (never stored; read through the mapping)
 */
export type Observation = {
  id: string;
  goalId: string;
  day: string;
  state: ObservationState;
  /** How many occurrences on that day it speaks for. Absent = it speaks for the day, not for a number. */
  times?: number;
  /** A measured amount for that day, in the source's own unit. */
  amount?: {
    value: number;
    unit: Unit;
    quality: 'stated' | 'estimated' | 'corrected';
    /** True when the source gave the day's total rather than one part of it. */
    total?: boolean;
  };
  source: ObservationSource;
  /** `pulse:<id>`, `habit:<habitId>:<day>`, or a connector's own ref. */
  sourceRef?: string;
  /** The revision of the source it was derived from: an opaque token that changes whenever the source's words do. */
  revision?: string;
  /** The words it came from, for a receipt. Shown, never parsed. */
  wording?: string;
  /** Two observations of one real occurrence share this, and are counted once. */
  sameAs?: string;
  /** For the work morning only (`morning.ts`): which part of it was covered, or `all`. */
  part?: string;
  assertedAtMs: number;
};

export function manualObservationId(goalId: string, day: string): string {
  return `m:${goalId}:${day}`;
}

export function pulseObservationId(pulseId: string, goalId: string, day: string): string {
  return `p:${pulseId}:${goalId}:${day}`;
}

// ============================================================================
// One goal, one day
// ============================================================================

/**
 *  - `confirmed` — at least one standing assertion says it was done (for a ceiling: the day had an occurrence);
 *  - `missed`    — the owner explicitly said it was not;
 *  - `excused`   — not asked that day: a scheduled day off, or an area and window explicitly excused;
 *  - `unknown`   — nothing is recorded. Not a miss;
 *  - `future`    — the day has not come.
 */
export type DayStatus = 'confirmed' | 'missed' | 'excused' | 'unknown' | 'future';

/** The status in words, for an accessible name. Meaning is never carried by colour alone. */
export const DAY_STATUS_WORDS: Readonly<Record<DayStatus, string>> = {
  confirmed: 'done',
  missed: 'not done',
  excused: 'day off',
  unknown: 'nothing recorded',
  future: 'not yet',
};

/** Where one standing assertion came from, as a person can read it. */
export type HabitSourceNote = {
  source: ObservationSource;
  /** The observation's id, which is what a correction acts on. */
  observationId: string;
  sourceRef?: string;
  /** "You checked it", "From a note at 08:14", "From the old checklist". */
  label: string;
  wording?: string;
  atMs: number;
};

export type HabitDay = {
  day: string;
  status: DayStatus;
  /** Occurrences counted on that day, after deduplication. 0 unless `confirmed`. */
  times: number;
  /** The day's amount in the goal's own unit, when it has one and a source gave it. */
  amount?: { value: number; unit: Unit; quality: 'stated' | 'estimated' | 'corrected' };
  /**
   * Something was recorded and it does not reach what the day asks: one of two
   * walks, two hours of eight. Only on a day that is otherwise `unknown`, which
   * it stays: nothing says the rest was not done. `of` is left out when what
   * the day asks is to stay under something.
   */
  partial?: { have: number; of?: number; unit: Unit };
  /**
   * Every standing assertion behind the status, newest first. On an `unknown`
   * day, whatever was said and does not settle it (see `partial`), which is
   * usually nothing. Empty when `future` or excused by schedule.
   */
  sources: HabitSourceNote[];
  /**
   * True when the owner's own tap is among them, so a tap on the circle takes
   * exactly that back. For a ceiling, whichever of the two they said: its circle
   * is an express "none today".
   */
  checkedByHand: boolean;
};

// ============================================================================
// Runs
// ============================================================================

/**
 * A run of qualifying periods — days for a daily habit, weeks for a weekly
 * target, months for a monthly one.
 *
 * `current` counts back from the present period while every period is
 * confirmed or excused, and the present one is left open until it ends: an
 * unfinished today never breaks a run. It stops at the first `unknown` without
 * that being a break: `last` then holds the run behind the gap.
 */
export type Streak = {
  unit: Per;
  /** Periods in the run that reaches the present. 0 when there is none. */
  current: number;
  /** The first and last local day of that run. */
  currentFrom?: string;
  currentTo?: string;
  /**
   * The most recent confirmed run that does not reach the present, when
   * `current` is 0 or shorter because of an unknown gap. Shown as "last run",
   * never as a debt.
   */
  last?: { length: number; from: string; to: string; endedBy: 'unknown' | 'missed' };
};

// ============================================================================
// What a light's sheet shows
// ============================================================================

/** How a goal is counted, which decides what its row can say. */
export type HabitKind =
  /** Counted toward a target: a cadence, or a day's measured amount. */
  | 'target'
  /** A ceiling. Never a number to reach; compliance only with explicit coverage. */
  | 'ceiling'
  /** An explicit outcome (`HabitFields.outcome`), with no number behind it. */
  | 'outcome'
  /**
   * Nobody has said what enough would be. Where its sources allow it can still
   * be checked, counted, and have runs, like any other; it is never weighted,
   * and no number of checks makes it "enough".
   */
  | 'qualitative';

export type HabitSummary = {
  goalId: string;
  area: Area;
  /** `name`, else the goal's sentence. */
  title: string;
  kind: HabitKind;
  importance: Importance;
  /** "3 a week", "Every weekday", "At most 2 days a week", or null when there is nothing to state. */
  cadenceWords: string | null;
  /** Whether a circle is offered today: fed by hand and asked today, whatever its kind. */
  checkable: boolean;
  /**
   * Whether the owner's own taps feed it at all. `checkable` is about today; a
   * day in its month can be tapped on a day it is not asked. Absent = yes.
   */
  byHand?: boolean;
  today: HabitDay;
  /**
   * This local calendar month: distinct confirmed days, and occurrences.
   * `missed` is the days expressly said to have had none, which for a ceiling
   * are its clear days and what there is to be glad of.
   */
  month: { month: string; days: number; times: number; missed?: number };
  streak: Streak;
  /**
   * The present period against its target, in real units, when there is a
   * target: `{ have: 2, of: 3, per: 'week', unit: 'times' }`. Never a percentage.
   * For a ceiling: what has been recorded, with no `of` to invite using the rest.
   */
  period?: {
    have: number;
    of?: number;
    per: Per;
    unit: Unit;
    /** Every day of the period that has gone by was spoken for, and at least one was. Without it, "none" is not known. */
    covered: boolean;
    /** Some of `have` is somebody's estimate, so it is said with an "about". */
    estimated?: boolean;
  };
};

/** One real local calendar month of one habit. */
export type HabitMonth = {
  goalId: string;
  /** `YYYY-MM` */
  month: string;
  title: string;
  /** Every local day of the month, in order. */
  days: HabitDay[];
  /** ISO weekday of the 1st, 1 = Monday … 7 = Sunday, so a grid can be laid out under the configured start of week. */
  firstWeekday: number;
  /**
   * ISO weekday the owner's week starts on, which is the grid's first column.
   * It is given with the month so that the grid and a weekly run cannot be
   * counting two different weeks. Absent = Monday.
   */
  weekStart?: number;
  counts: { days: number; times: number; missed: number };
  /**
   * What the month came to in the habit's own unit, where adding its days up
   * means anything: ten hours a week does, a daily measure does not.
   */
  amount?: { value: number; unit: Unit; estimated?: boolean };
  streak: Streak;
  /**
   * Every run that touches this month, oldest first, as the local days it
   * spans: both inclusive, and free to begin before the month or end after it.
   * They are the runs `streak` counts, for a grid to draw; what joins two days
   * is decided where the run is counted, never again where it is drawn.
   */
  runs?: { from: string; to: string }[];
  /** Sparse, honest sentences: "Three walks recorded this month." Never a judgement of a blank. */
  facts: string[];
  /** Whether there is a month before and after this one worth offering. */
  hasPrevious: boolean;
  hasNext: boolean;
};

// ============================================================================
// Brightness — how one light stands, from its own goals alone
// ============================================================================

/** Floor: a light is never darker than this, whatever is known. */
export const BRIGHTNESS_FLOOR = 0.3;
/** What an area with nothing weighted shows. */
export const BRIGHTNESS_NEUTRAL = 0.65;
/** A contribution nothing is known about yet, and what a stale one drifts back toward. */
export const CONTRIBUTION_NEUTRAL = 0.5;
/** Eligible days a contribution is carried unchanged with no new information. */
export const CARRY_DAYS = 3;
/** The eligible day by which a carried contribution has fully returned to neutral. */
export const NEUTRAL_BY_DAY = 14;

/** One goal's share in its light. For explanations and tests; never shown as a number. */
export type Contribution = {
  goalId: string;
  weight: number;
  /** 0 … 1 after bounding, carry and any drift toward neutral. */
  value: number;
  /** What it rests on. */
  basis: 'observed' | 'carried' | 'drifting' | 'neutral';
};

/**
 * The hidden quantities a light is drawn from.
 *
 *   brightness = 0.30 + 0.70 × weighted mean of the bounded contributions
 *
 * with 0.65 when nothing in the area is weighted, and never below 0.30. These
 * are for drawing only. They are never shown as a percentage, never summed
 * across areas, and never written to the journal.
 */
export type LightLevel = {
  brightness: number;
  /** 0 … 1: how tall the light stands. Responds to meaningful recent engagement and saturates at enough. */
  height: number;
  /** False when nothing in the area is weighted, and `brightness` is the neutral value. */
  weighted: boolean;
  contributions: Contribution[];
};
