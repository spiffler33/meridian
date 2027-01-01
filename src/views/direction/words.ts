/**
 * How Direction puts things.
 *
 * Every sentence the screen builds out of a date, a window, a kind or a count
 * is built here, from structured values and never from the owner's own words.
 * The register is the plan's: plain, quiet, and exact about what is not known.
 *
 * A limit is always "at most". Nothing here can word one as something to
 * reach, as something remaining, or as a count so far.
 */

import { isHabit, isoWeekday } from '../../direction';
import type { Importance } from '../../direction/habitTypes';
import type { Area, Context, DayWindow, Goal, Provenance } from '../../direction/types';
import { AREAS, DEFAULT_AREA_LABELS } from '../../direction/types';
import { asksWords } from './goalForm';
import type { InboundVerdict, ShareOutcome } from './gateway';
import { MINUTES_IN_DAY, daysBetween, formatDay, isDay, timeOfMinutes } from './days';

// ============================================================================
// Small joins
// ============================================================================

/** `a`, `a and b`, `a, b and c`. */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** First letter up, the rest untouched. For the app's own words, never the owner's. */
export function sentence(text: string): string {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

// ============================================================================
// Areas
// ============================================================================

export function areaLabel(labels: Readonly<Record<Area, string>>, area: Area): string {
  return labels[area] || DEFAULT_AREA_LABELS[area];
}

/** In the fixed order of the water, whatever order they were picked in. */
export function inOrder(areas: readonly Area[]): Area[] {
  return AREAS.filter(area => areas.includes(area));
}

// ============================================================================
// Days
// ============================================================================

/**
 * How far a bare "4 January" can be from today before it could be read as the
 * one a year either side of it.
 */
const HALF_A_YEAR = 183;

/**
 * `4 January`, with the year only where the day and month alone could mean
 * another one. The spaces inside it do not break: a line may end before a date
 * and never in the middle of one.
 */
export function dateWords(day: string, today: string): string {
  if (!isDay(day)) return day;
  const far = Math.abs(daysBetween(today, day)) > HALF_A_YEAR;
  const words = formatDay(day, { day: 'numeric', month: 'long', ...(far ? { year: 'numeric' } : {}) });
  return words.split(' ').join('\u00a0');
}

/** The same day the way a person would say it from here: `today`, `tomorrow`, `Monday`, `4 January`. */
export function nearDayWords(day: string, today: string): string {
  const away = daysBetween(today, day);
  if (away === 0) return 'today';
  if (away === 1) return 'tomorrow';
  if (away === -1) return 'yesterday';
  if (away > 1 && away < 7) return WEEKDAYS[isoWeekday(day) - 1];
  return dateWords(day, today);
}

/** `31 December through 4 January`, `4 January`, `from 5 January, open-ended`. */
export function spanWords(context: Pick<Context, 'startDay' | 'endDay'>, today: string): string {
  const from = dateWords(context.startDay, today);
  if (context.endDay === undefined) return `from ${from}, open-ended`;
  if (context.endDay === context.startDay) return from;
  return `${from} through ${dateWords(context.endDay, today)}`;
}

/** `through Monday`, or `open-ended`. Text that is not a local day is shown as it came. */
export function throughWords(through: string | null, today: string): string {
  return through === null ? 'open-ended' : `through ${nearDayWords(through, today)}`;
}

/** `7 days`, `1 day`. */
export function daysWords(count: number): string {
  return count === 1 ? '1 day' : `${count} days`;
}

// ============================================================================
// Windows
// ============================================================================

export const WEEKDAYS: readonly string[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

/** `09:00`, and `midnight` for the end of the day. */
export function timeWords(minutes: number): string {
  return minutes === MINUTES_IN_DAY ? 'midnight' : timeOfMinutes(minutes);
}

/** ` on weekdays`, ` at weekends`, ` on Monday and Thursday`, or nothing for every day. */
function onDaysWords(days: readonly number[] | undefined): string {
  if (days === undefined || days.length === 0 || days.length === 7) return '';
  const sorted = [...days].sort((a, b) => a - b);
  const key = sorted.join('');
  if (key === '12345') return ' on weekdays';
  if (key === '67') return ' at weekends';
  return ` on ${listWords(sorted.map(day => WEEKDAYS[day - 1]))}`;
}

/** `19:00 to 22:00 on weekdays`, `all day at weekends`. */
export function windowWords(window: DayWindow): string {
  const allDay = window.startMin === 0 && window.endMin === MINUTES_IN_DAY;
  const times = allDay ? 'all day' : `${timeWords(window.startMin)} to ${timeWords(window.endMin)}`;
  return `${times}${onDaysWords(window.days)}`;
}

// ============================================================================
// Goals
// ============================================================================

const IMPORTANCE_WORDS: Readonly<Record<Importance, string | null>> = {
  essential: 'essential',
  // What everything is unless somebody says otherwise.
  important: null,
  nice: 'nice to have',
};

/**
 * What a goal is and what it asks, in the order it is worth reading. Nothing at
 * all for a sentence nobody has said anything more about: it has said it.
 */
export function goalFacts(goal: Goal): string[] {
  const habit = isHabit(goal);
  return [
    goal.importance === undefined
      ? goal.kind === 'commitment'
        ? 'protected'
        : null
      : IMPORTANCE_WORDS[goal.importance],
    asksWords(goal) ?? (!habit ? null : goal.outcome === true ? 'done once' : 'counted when it happens'),
    goal.window ? windowWords(goal.window) : null,
    goal.intentionYear === undefined ? null : `your intention for ${goal.intentionYear}`,
  ].filter(fact => fact !== null);
}

// ============================================================================
// Contexts
// ============================================================================

/** Where something came from, as "Why now?" says it. */
export const SOURCE_WORDS: Readonly<Record<Provenance['source'], string>> = {
  direction: 'set here',
  pulse: 'from a pulse',
  import: 'from your settings file',
  exchange: 'from the assistant',
  demo: 'demo data',
};

/** What a context asks for, up to the areas it asks it of. */
export function effectWords(effect: Context['effect'], hasAreas: boolean): string {
  switch (effect) {
    case 'protect':
      return hasAreas ? 'protecting this time for' : 'protecting this time';
    case 'emphasise':
      return hasAreas ? 'leaning toward' : 'leaning toward this';
    case 'ease':
      return hasAreas ? 'going easy on' : 'going easy on everything';
  }
}

// ============================================================================
// The assistant
// ============================================================================

export const VERDICT_WORDS: Readonly<Record<InboundVerdict, string>> = {
  new: 'new',
  duplicate: 'already here',
  stale: 'older than what is here',
  expired: 'out of date',
  echo: 'came from Meridian',
  cancelled: 'withdrawn',
  ambiguous: 'needs a choice',
  unreadable: 'could not be read',
};

/** What happened to a summary. Never "sent": nothing here can know that. */
export const SHARE_WORDS: Readonly<Record<ShareOutcome, string>> = {
  shared: 'Shared.',
  copied: 'Copied. Paste it wherever you like.',
  cancelled: 'Cancelled. Nothing was shared.',
  failed: 'It could not be shared. The text is below, to copy by hand.',
};
