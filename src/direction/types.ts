/**
 * Direction — the shared contract.
 *
 * Everything Now, Direction and the five lights say is computed from these
 * shapes by pure functions: no DOM, no network, no storage, no clock of their
 * own, and no reading of natural language. `nowMs` and `timeZone` are always
 * inputs, because a projection that reads the wall clock cannot be tested at
 * 23:59 on 31 December.
 *
 * Three families of type live here:
 *
 *   1. what the owner has said about how they want to live (`Preferences`,
 *      `Goal`, `Context`) — the *profile*;
 *   2. what is known to have happened or to be planned (`Evidence`,
 *      `Commitment`, `CalendarInput`) — the *facts*, each carrying how it is
 *      known;
 *   3. what the app concludes (`NowProjection`, `Explanation`, `LightDetail`).
 *
 * The rule that shapes all of it: **missing is unknown, and unknown is not
 * zero.** A blank day is not a day on which nothing happened. A calendar entry
 * is a plan, never proof. Nothing here awards a score.
 *
 * Instants are epoch milliseconds. Local days are `YYYY-MM-DD` strings in the
 * active zone. Times of day are minutes from local midnight (0–1440).
 */

import type { HabitFields, HabitSummary, Importance, LightLevel, Observation, Per, Unit } from './habitTypes';

// ============================================================================
// Areas
// ============================================================================

/** Five stable identities. Labels can be renamed; these keys and their order never move. */
export type Area = 'health' | 'work' | 'family' | 'build' | 'self';

/** Display order, left to right across the water. */
export const AREAS: readonly Area[] = ['health', 'work', 'family', 'build', 'self'];

/** What an area is called until the owner renames it. */
export const DEFAULT_AREA_LABELS: Readonly<Record<Area, string>> = {
  health: 'Health',
  work: 'Work',
  family: 'Family',
  build: 'Build',
  self: 'Self',
};

/**
 * One fixed colour per area (DESIGN.md). Colour identifies an area and nothing
 * else: red is always Self, never failure.
 */
export const AREA_COLORS: Readonly<Record<Area, string>> = {
  health: '#158555',
  work: '#1676CA',
  family: '#EEA01C',
  build: '#EE6B26',
  self: '#D9433E',
};

export function isArea(value: unknown): value is Area {
  return typeof value === 'string' && (AREAS as readonly string[]).includes(value);
}

// ============================================================================
// Shared small shapes
// ============================================================================

/** A window inside a local day. `endMin` is exclusive. `days` are ISO weekdays, 1 = Monday … 7 = Sunday; absent means every day. */
export type DayWindow = { startMin: number; endMin: number; days?: number[] };

/** Where a profile record came from, so "Why now?" can say so. */
export type Provenance = {
  source: 'direction' | 'pulse' | 'import' | 'exchange' | 'demo';
  /** The source record, when there is one: `pulse:<id>`, `exchange:<origin>:<id>`. */
  ref?: string;
  /** When it was created or last explicitly affirmed, epoch ms. */
  atMs: number;
};

/**
 * Whether a record lives only on this device or in the owner's journal.
 * A device-only profile stays device-only until the owner explicitly saves it.
 */
export type Scope = 'device' | 'journal';

// ============================================================================
// The profile — what the owner has said
// ============================================================================

/**
 * Exact-match lookups from a machine label to the areas it supports. Keys are
 * labels a machine already produced — the coder's vocabulary, a calendar's
 * name, a habit's id — compared whole and case-sensitively. This is a table,
 * never a rule over language.
 */
export type AreaMappings = {
  /** Pulse coding `domain` → areas. */
  domains: Record<string, Area[]>;
  /** Pulse coding `activity` → areas. Wins over the domain mapping when both match. */
  activities: Record<string, Area[]>;
  /** Calendar name (the mirror's `calendar` field) → areas. */
  calendars: Record<string, Area[]>;
  /** Old checklist habit id → areas. One with no entry here supports none, whatever it was filed under. */
  habits: Record<string, Area[]>;
};

/** One thing the optional work-morning lens looks for. Labels are the owner's. */
export type MorningPart = { id: string; label: string };

/**
 * The optional work-morning lens: a protected stretch of a working day with a
 * small number of things that make it "covered". One report can cover all of
 * them; nothing here is a checklist the owner must tick.
 */
export type WorkMorning = {
  enabled: boolean;
  /** The lens applies inside this window. `endMin` is the cutoff: routine suggestions stop there. */
  window: DayWindow;
  parts: MorningPart[];
};

export type Preferences = {
  /** IANA zone every local day is computed in. */
  timeZone: string;
  labels: Record<Area, string>;
  mappings: AreaMappings;
  workMorning: WorkMorning | null;
  /**
   * How many local days an open-ended soft context keeps influencing after its
   * last explicit affirmation. A tuning choice, documented and editable.
   */
  openContextFadeDays: number;
  /**
   * The ISO weekday the owner's week starts on, 1 = Monday … 7 = Sunday.
   * Weekly targets, weekly ceilings and weekly runs are counted in these weeks.
   * Absent = Monday.
   */
  weekStart?: number;
  /**
   * How much each importance counts for inside one area, where the owner's
   * profile says something other than the app does (`IMPORTANCE_WEIGHT`).
   */
  weights?: Partial<Record<Importance, number>>;
};

export const DEFAULT_OPEN_CONTEXT_FADE_DAYS = 7;

/**
 * What "enough" means for an area, in the owner's own words, optionally with a
 * structured part the app can count against.
 *
 * `commitment` is something protected; `wish` is optional; `limit` is a ceiling
 * that must never be presented as a target.
 */
export type Goal = {
  id: string;
  area: Area;
  kind: 'commitment' | 'wish' | 'limit';
  /** Plain language. Never parsed. */
  text: string;
  /**
   * "At least `count` per day/week/month" — only for `commitment` and `wish`.
   * `unit` says what is counted (habitTypes.ts): absent means what it always
   * meant, one per piece of evidence.
   */
  cadence?: { count: number; per: Per; unit?: Unit };
  /**
   * "At most `max` per day/week/month" — only for `limit`. Never a target.
   *
   * `cap` is the one way a ceiling can hold its own light down, and it is off
   * unless the owner set it: a brightness (0.30 … 1) the area cannot exceed
   * while the ceiling is known to be broken in the current period. It lifts by
   * itself when that period ends.
   */
  limit?: { max: number; per: Per; unit?: Unit; cap?: number };
  /** When in the day or week it applies. */
  window?: DayWindow;
  /**
   * Which evidence counts toward the cadence or limit: exact machine tags.
   * With none, every piece of evidence in the goal's area counts.
   */
  counts?: { activities?: string[]; habits?: string[]; domains?: string[] };
  /** The year this is the area's yearly intention for, when it is one. */
  intentionYear?: number;
  active: boolean;
  scope: Scope;
  provenance: Provenance;
} & HabitFields;

/**
 * A context — what an earlier design called a season. An editable,
 * time-bounded influence with a free label. Several can be active at once;
 * none is mandatory; there is no fixed list of kinds.
 */
export type Context = {
  id: string;
  /** Free text, the owner's. */
  label: string;
  /**
   * An optional broad direction to show while this context is what the moment
   * is about ("Time together"). The owner's words; never generated.
   */
  heading?: string;
  /** Inclusive start instant. */
  startMs: number;
  /** Exclusive end instant. Absent = open-ended. */
  endMs?: number;
  /** The zone its local dates were chosen in. */
  zone: string;
  /** Original local dates, for display. `endDay` is the LAST included day ("through Monday" = that Monday). */
  startDay: string;
  endDay?: string;
  /** Areas it touches. Empty = the whole day. */
  areas: Area[];
  /** Narrow it to a part of the day or week. */
  window?: DayWindow;
  /**
   * What it asks for:
   *  - `protect`   — keep this time for these areas; routine suggestions from
   *                  other areas step back, real commitments still surface;
   *  - `emphasise` — lean toward these areas when the moment is open;
   *  - `ease`      — expect less of these areas for now (no nudges, no "attention").
   */
  effect: 'protect' | 'emphasise' | 'ease';
  /** A soft wish can be outranked; a commitment is fixed and can only conflict. */
  strength: 'soft' | 'commitment';
  /** The owner pinned this above other soft influences. */
  pinned: boolean;
  /** Last explicit affirmation, epoch ms. Open-ended soft contexts fade from here. */
  affirmedAtMs: number;
  /** Set when the owner ended it. A dated context is never ended silently. */
  endedAtMs?: number;
  scope: Scope;
  provenance: Provenance;
};

/** Everything the owner has said, merged from device and journal. */
export type Profile = {
  preferences: Preferences;
  goals: Goal[];
  contexts: Context[];
};

// ============================================================================
// The facts — what is known, and how
// ============================================================================

/**
 * How a fact is known.
 *  - `confirmed` — the owner did an explicit thing in the app (ticked, completed);
 *  - `reported`  — the owner said so (a pulse, an explicit report);
 *  - `planned`   — scheduled or intended; never proof it happened, even once past;
 *  - `estimated` — a figure the app or coder estimated;
 *  - `corrected` — the owner corrected an earlier figure; outranks what it supersedes.
 */
export type EvidenceKind = 'confirmed' | 'reported' | 'planned' | 'estimated' | 'corrected';

/** An explicit report about how an area is going. Only the owner makes these. */
export type Stance = 'ease' | 'strain' | 'attention' | 'enough' | 'rest';

export type Evidence = {
  /** Stable source kind + source id: `pulse:<id>`, `habit:<habitId>:<day>`, `tower:<id>`, `cal:<id>`, `report:<id>`. */
  ref: string;
  areas: Area[];
  /** When it happened (or is planned for), epoch ms. */
  observedAt: number;
  kind: EvidenceKind;
  /** The ref of an earlier fact this one replaces. */
  supersedes?: string;
  /**
   * Two facts describing one real occurrence share this (a pulse that claimed a
   * calendar event carries the event's ref). They are counted once.
   */
  sameAs?: string;
  /** A short label in the source's own words, for explanations. Never parsed. */
  label?: string;
  /** Exact machine tags from the source, for goal counting. */
  tags?: { activity?: string; domain?: string; habit?: string };
  /** A quantity in a named unit, when the source has one. */
  measure?: { unit: 'minutes' | 'kcal' | 'proteinG'; value: number; quality: 'stated' | 'estimated' };
  /** Present only on an explicit report. */
  stance?: Stance;
  /** Part of the work-morning lens this covers, or `all`. Only on an explicit report. */
  morningPart?: string;
};

/**
 * A real, editable obligation with a source the app can act on.
 *
 * `dueMs` and `estimateMin` exist only when the owner recorded them. An
 * expected-by date or an effort category alone never becomes a due time or a
 * number of minutes.
 */
export type Commitment = {
  /** `tower:<id>` or `exchange:<origin>:<id>`. */
  ref: string;
  title: string;
  areas: Area[];
  status: 'open' | 'done' | 'waiting' | 'held';
  /** A hard due instant, explicitly recorded. */
  dueMs?: number;
  /** A due local day with no time on it. */
  dueDay?: string;
  /** Explicitly recorded minutes. */
  estimateMin?: number;
  pinned: boolean;
  /** True for something to show up to rather than do; it has no completion. */
  isEvent: boolean;
  doneAtMs?: number;
  /** The source's revision: an opaque token that changes whenever the source does. */
  rev: string;
};

/** A timed thing on the calendar today. Plans, not facts. */
export type CalendarAnchor = {
  /** `cal:<id>` */
  ref: string;
  title: string;
  startMs: number;
  endMs: number;
  areas: Area[];
  calendar: string;
};

/**
 * The calendar as far as it can honestly be read.
 *  - `current`     — a mirror is present and fresh;
 *  - `stale`       — a mirror is present but has gone quiet while it should be running;
 *  - `unavailable` — not connected, never synced, or unreadable.
 *
 * An empty `current` calendar is a free day. An `unavailable` one is not.
 */
export type CalendarInput = {
  status: 'current' | 'stale' | 'unavailable';
  reason?: 'not-connected' | 'never-synced' | 'unreadable';
  /** The local days the mirror says it covers, inclusive. */
  coversFromDay?: string;
  coversToDay?: string;
  /** When the mirror was last written, where it says. A stale note can then say how old it is. */
  syncedAtMs?: number;
  /** Timed events touching today or tomorrow, cancelled ones already removed. */
  events: CalendarAnchor[];
  /** All-day entries for today: context, never a countdown. */
  allDay: { ref: string; title: string; calendar: string }[];
};

/** The last successful command, kept so exactly that action can be undone. */
export type LastCommand = {
  /** Unique per command; a double tap or a retry reuses it. */
  id: string;
  kind: 'complete';
  /** The commitment acted on. */
  ref: string;
  title: string;
  areas: Area[];
  atMs: number;
  /** What the source looked like before, so undo restores rather than guesses. */
  prior: { status: Commitment['status']; rev: string };
  /** The source's revision right after the command. Undo is offered only while the source still matches it. */
  revAfter: string;
};

/** Everything a projection is computed from. */
export type ProjectionInput = {
  nowMs: number;
  profile: Profile;
  evidence: Evidence[];
  commitments: Commitment[];
  calendar: CalendarInput;
  lastCommand: LastCommand | null;
  /**
   * What has been asserted about goals on local days (habitTypes.ts). Absent is
   * the same as none: an input built before this field existed still projects.
   */
  observations?: Observation[];
};

// ============================================================================
// The conclusions
// ============================================================================

/**
 *  - `commitment` — a real obligation warrants attention now;
 *  - `intention`  — a broad heading from a context, the work morning, or a goal;
 *  - `open`       — nothing warrants one; there is room;
 *  - `conflict`   — two real commitments cannot both be met; one short choice;
 *  - `unknown`    — not enough is known to say anything but the date.
 */
export type DirectionKind = 'commitment' | 'intention' | 'open' | 'conflict' | 'unknown';

export type Direction = {
  kind: DirectionKind;
  title: string;
  detail?: string;
  areas: Area[];
  /** Dated, local, inspectable inputs. */
  reasonRefs: string[];
  /** The commitment a completion would act on. Absent for a pure observation. */
  actionRef?: string;
  /** For `conflict`: the two things in tension, each a commitment ref and its title. */
  choices?: { ref: string; title: string }[];
};

export type Anchor = { ref: string; title: string; startMs: number; endMs?: number; areas: Area[]; calendar?: string };

export type LightState = 'unknown' | 'some' | 'enough' | 'attention';

export type Light = { state: LightState; refs: string[] };

/** One projection feeds both positions of Now. Ephemeral: recomputed, never stored. */
export type NowProjection = {
  localDay: string;
  direction: Direction;
  /** The earliest relevant timed anchor: ongoing, or next to start. */
  anchor?: Anchor;
  /** True when `anchor` has started and not ended. */
  anchorOngoing: boolean;
  /** What follows today, chronological, `anchor` first when present. */
  later: Anchor[];
  /** All-day context for today. */
  allDay: { ref: string; title: string }[];
  calendar: CalendarInput['status'];
  lights: Record<Area, Light>;
  /**
   * How each light stands, from its own goals alone (habitTypes.ts). For
   * drawing only: never shown as a number and never combined across areas.
   * Optional while the build that introduces it is in flight; `project` always
   * supplies it once the engine lands.
   */
  levels?: Record<Area, LightLevel>;
  /** Contexts influencing this moment, strongest first. */
  influences: string[];
  /** The command that can be undone right now, if any. */
  undo: LastCommand | null;
  /** When this projection stops being true at the latest: the next minute, anchor edge, context edge or local midnight. */
  reevaluateAtMs: number;
};

/** A fact as an explanation shows it. */
export type ExplainedRef = {
  ref: string;
  label: string;
  /** Local day it belongs to. */
  day: string;
  kind: EvidenceKind | 'commitment' | 'context' | 'goal' | 'anchor';
};

/** What "Why now?" shows. One short reason; everything else is one tap deeper. */
export type Explanation = {
  /** One sentence. Describes real evidence; never motivates. */
  reason: string;
  /** How firm the ground is. */
  confidence: 'verified' | 'reported' | 'broad' | 'none';
  refs: ExplainedRef[];
  /** Active influences with their source, each editable where it lives. */
  influences: { contextId: string; label: string; through?: string; source: Provenance['source'] }[];
  /** Why the calendar part can or cannot be trusted, when that matters. */
  calendarNote?: string;
};

/** One local day in a light's short view. */
export type DayCell = {
  day: string;
  /** `none` is unknown, never zero. `planned` is a future or unconfirmed plan. */
  state: 'none' | 'some' | 'planned';
  refs: string[];
};

/** What tapping a light shows. */
export type LightDetail = {
  area: Area;
  label: string;
  state: LightState;
  /** A plain account of this week. */
  account: string;
  /** One dated reason. */
  reason?: ExplainedRef;
  /** One relevant direction: the goal or context that speaks to this area. */
  direction?: { text: string; goalId?: string; contextId?: string };
  /** Seven local days ending today, oldest first. */
  week: DayCell[];
  /** Twenty-eight local days ending today, oldest first. Shown on demand. */
  month: DayCell[];
  /**
   * A like-with-like comparison across the 28 days, or null when coverage is
   * too sparse to compare honestly.
   */
  comparison: string | null;
  /** The area's yearly intention, when one is recorded. */
  intention?: { text: string; year: number; goalId: string };
  /** Sources behind this week's account, newest first, each a route to correct it. */
  sources: ExplainedRef[];
  /**
   * The area's countable goals as of now, in the order the sheet lists them:
   * today's circle, this month's days and the run. Empty for an area with none.
   * Optional while the build that introduces it is in flight.
   */
  habits?: HabitSummary[];
  /**
   * The area's goals in force that are not habits: the owner's own sentences,
   * as they wrote them, in the order they were written. Words, and never a row.
   */
  sentences?: { goalId: string; text: string }[];
  /**
   * Sparse, honest sentences about this month, one habit at a time, said as
   * soon as there is anything to say and however little that is. They are what
   * there is to read where `comparison` has too little to compare.
   */
  facts?: string[];
};
