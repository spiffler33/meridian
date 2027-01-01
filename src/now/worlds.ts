/**
 * What makes each light its own place.
 *
 * One paper, one hand, one way of ticking a circle; and five places. Three
 * things are decided here, each from structured values and none from anybody's
 * words:
 *
 *  - **What leads.** An area's habits are of three sorts — what is done from day
 *    to day, a boundary that is kept clear, and something to finish — and each
 *    place puts first the sort that is most itself.
 *  - **What it opens with.** One quiet line, true now, in the terms of the place:
 *    what was last done in Health, what is standing clear in Work, when the
 *    family was last together. It names one thing and never adds several up, and
 *    where there is nothing to say it says nothing.
 *  - **How its days are traced.** The same few days under each name, drawn with
 *    the place's own mark. A trace shows what was recorded. A blank day leaves
 *    the line bare, because nothing is known about it.
 */

import type { IconName } from '../components/lake/icons';
import type { HabitDay, HabitKind, HabitMonth, HabitSummary } from '../direction/habitTypes';
import type { Area } from '../direction/types';
import { addMonths, dayNumber, monthName, monthOf, runLength } from './habitWords';
import { isMorning } from './morning';
import { standingOf } from './standing';
import type { Standing } from './standing';

// ============================================================================
// The places
// ============================================================================

/** The sorts of habit a sheet keeps apart. */
export type Sort = 'morning' | 'practice' | 'clear' | 'finish';

export interface World {
  emblem: IconName;
  order: readonly Sort[];
  /** What days from day to day are drawn as, and how many of them. */
  trace: { mark: 'lamp' | 'dash' | 'pair' | 'stroke' | 'seed'; days: number };
}

export const WORLDS: Readonly<Record<Area, World>> = {
  // A rhythm: lamps along a shore.
  health: { emblem: 'dumbbell', order: ['practice', 'finish', 'clear'], trace: { mark: 'lamp', days: 14 } },
  // A day with edges: what is kept clear of it comes first.
  work: { emblem: 'list-checks', order: ['morning', 'clear', 'practice', 'finish'], trace: { mark: 'dash', days: 14 } },
  // Being together: two to a mark.
  family: { emblem: 'house', order: ['practice', 'finish', 'clear'], trace: { mark: 'pair', days: 14 } },
  // Things made: the work itself first, then the strokes that went into it.
  build: { emblem: 'hammer', order: ['finish', 'practice', 'clear'], trace: { mark: 'stroke', days: 21 } },
  // Room: what the owner wrote, and very little else.
  self: { emblem: 'coffee', order: ['practice', 'finish', 'clear'], trace: { mark: 'seed', days: 14 } },
};

const SORT: Readonly<Record<HabitKind, Exclude<Sort, 'morning'>>> = {
  target: 'practice',
  qualitative: 'practice',
  ceiling: 'clear',
  outcome: 'finish',
};

/** The work morning is a habit of no sort but its own. */
function sortOf(row: HabitSummary): Sort {
  return isMorning(row) ? 'morning' : SORT[row.kind];
}

const SORT_WORDS: Readonly<Record<Exclude<Sort, 'morning'>, string>> = {
  practice: 'Day to day',
  clear: 'Kept clear',
  finish: 'To finish',
};

export interface Group {
  sort: Sort;
  /** Said over it only where there is another to tell it from, and never over the morning, whose row says it. */
  title: string | null;
  rows: HabitSummary[];
}

/** An area's habits by sort, in the order its place puts them. Within one they stay as they came. */
export function groupsOf(area: Area, rows: readonly HabitSummary[]): Group[] {
  const groups = WORLDS[area].order
    .map(sort => ({ sort, rows: rows.filter(row => sortOf(row) === sort) }))
    .filter(group => group.rows.length > 0);
  return groups.map(group => ({ ...group, title: group.sort !== 'morning' && groups.length > 1 ? SORT_WORDS[group.sort] : null }));
}

// ============================================================================
// Days gone by
// ============================================================================

type MonthOf = (goalId: string, month: string) => HabitMonth | null;

/** The last `count` days of a habit, oldest first and today last. Days before anything is kept of are left out. */
export function lastDays({ goalId, today }: HabitSummary, month: MonthOf, count: number): HabitDay[] {
  const present = monthOf(today.day);
  const back = Math.ceil(count / 28);
  const months = Array.from({ length: back + 1 }, (_, at) => addMonths(present, at - back));
  return months
    .flatMap(one => month(goalId, one)?.days ?? [])
    .filter(day => day.day <= today.day)
    .slice(-count);
}

export interface Traced {
  day: string;
  standing: Standing;
  isToday: boolean;
}

/** What is drawn under a name, or nothing where nothing at all was recorded in those days. */
export function traceOf(habit: HabitSummary, month: MonthOf, count: number): Traced[] {
  // Something finished has no days to speak of.
  if (sortOf(habit) === 'finish') return [];
  const days = lastDays(habit, month, count).map(({ day, status }) => ({
    day,
    standing: standingOf(habit.kind, status),
    isToday: day === habit.today.day,
  }));
  return days.some(({ standing }) => standing === 'kept' || standing === 'against') ? days : [];
}

// ============================================================================
// The opening line
// ============================================================================

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' });
const MS_PER_DAY = 86_400_000;

/** `today`, `yesterday`, `on Sunday`, `on 3 January`. */
export function whenWords(day: string, today: string): string {
  const at = Date.parse(`${day}T00:00:00Z`);
  const ago = Math.round((Date.parse(`${today}T00:00:00Z`) - at) / MS_PER_DAY);
  if (ago === 0) return 'today';
  if (ago === 1) return 'yesterday';
  return ago < 7 ? `on ${WEEKDAY.format(at)}` : `on ${dayNumber(day)} ${monthName(monthOf(day))}`;
}

/** How far back "last" is worth saying. Past this it would be saying how long it has been. */
const RECENT = 7;

interface Last {
  title: string;
  day: string;
}

/** The latest thing recorded as done among these, and the first listed of several on one day. */
function latest(rows: readonly HabitSummary[], month: MonthOf): Last | null {
  let found: Last | null = null;
  for (const row of rows) {
    if (sortOf(row) === 'clear' || sortOf(row) === 'morning') continue;
    const day = lastDays(row, month, RECENT)
      .filter(({ status }) => status === 'confirmed')
      .at(-1)?.day;
    if (day !== undefined && (found === null || day > found.day)) found = { title: row.title, day };
  }
  return found;
}

/** The boundary that has stood longest up to now. */
function standing(rows: readonly HabitSummary[]): HabitSummary | null {
  const held = rows.filter(row => SORT[row.kind] === 'clear' && row.streak.current >= 2);
  return held.reduce<HabitSummary | null>(
    (most, row) => (most === null || (row.streak.unit === most.streak.unit && row.streak.current > most.streak.current) ? row : most),
    null
  );
}

/** What the area opens with, or nothing. Each place has its own way of putting one plain fact. */
export function openingOf(area: Area, rows: readonly HabitSummary[], month: MonthOf): string | null {
  const last = latest(rows, month);
  const today = rows[0]?.today.day;
  const when = last === null || today === undefined ? null : whenWords(last.day, today);
  switch (area) {
    case 'work': {
      // A covered morning is the whole of it, and is said before anything else there is.
      const morning = rows.find(isMorning);
      if (morning !== undefined && standingOf(morning.kind, morning.today.status) === 'kept') return 'The morning is covered.';
      const held = standing(rows);
      if (held !== null) return `${held.title}: clear for ${runLength(held.streak.current, held.streak.unit)}.`;
      return last === null ? null : `Last seen to ${when}: ${last.title}.`;
    }
    case 'health':
      return last === null ? null : `${last.title}, ${when}.`;
    case 'family':
      return last === null ? null : `Together ${when}: ${last.title}.`;
    case 'build':
      return last === null ? null : `Last worked on ${when}: ${last.title}.`;
    case 'self':
      return last === null ? null : `There was time ${when}: ${last.title}.`;
  }
}
