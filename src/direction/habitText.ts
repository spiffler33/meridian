/**
 * What a habit is called in words: what it asks, where a check came from, and
 * what a month held.
 *
 * Every line here is made from structured values — a count, a weekday, a unit
 * the owner chose — and the owner's own title is carried through it whole. No
 * title is ever taken apart to be made plural: "Three gyms" is what comes of
 * that, so a sentence counts days, which the app does know how to count.
 *
 * What is said is what was recorded. A blank month has no sentence, a day
 * nobody spoke for is never mentioned, and nothing here says what would have
 * been better.
 */

import { UNIT_DAYS, UNIT_TIMES } from './habitTypes';
import type { Observation, Per, Unit } from './habitTypes';
import type { Ask, DayMeasure } from './habits';
import { capitalise, dateLabel, inWords, joinWords, monthLabel, quantityLabel } from './text';
import { clockLabel, localDay } from './time';

// ============================================================================
// What it asks
// ============================================================================

const WEEKDAYS = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'] as const;
const WORKING = '1,2,3,4,5';
const WEEKEND = '6,7';
const EVERY = 7;

/** One of it, where the unit is one the app has a word of its own for. The owner's own units are printed as they wrote them. */
const ONE_OF: Readonly<Record<string, string>> = { [UNIT_DAYS]: 'day', hours: 'hour', minutes: 'minute' };

/** `3 days`, `1 hour`, `2,200 metres`. */
export function amountWords(value: number, unit: Unit): string {
  const noun = value === 1 && Object.hasOwn(ONE_OF, unit) ? ONE_OF[unit] : unit;
  return `${quantityLabel(value)} ${noun}`;
}

/** `weekdays`, `weekends`, `Mondays and Thursdays`, or null for every day. */
export function weekdayWords(weekdays: readonly number[]): string | null {
  const named = weekdays.join(',');
  if (weekdays.length === 0 || weekdays.length === EVERY) return null;
  if (named === WORKING) return 'weekdays';
  return named === WEEKEND ? 'weekends' : joinWords(weekdays.map(weekday => WEEKDAYS[weekday - 1]));
}

/** How often, without a judgement in it: `Once a week`, `3 a week`, `3 days a week`, `10 hours a week`. */
function oftenWords(count: number, unit: Unit, per: Per): string {
  if (unit === UNIT_TIMES) return `${count === 1 ? 'Once' : count === 2 ? 'Twice' : quantityLabel(count)} a ${per}`;
  return `${amountWords(count, unit)} a ${per}`;
}

function measureWords({ unit, atLeast, atMost }: DayMeasure): string {
  if (atLeast !== undefined && atMost !== undefined) return `${quantityLabel(atLeast)} to ${amountWords(atMost, unit)}`;
  return atLeast !== undefined ? `at least ${amountWords(atLeast, unit)}` : `at most ${amountWords(atMost ?? 0, unit)}`;
}

/**
 * What a goal asks, in one line: `3 a week`, `Every weekday`, `At most 2 days
 * a week`. Null when it asks nothing that could be put in a number.
 */
export function cadenceWords(ask: Ask, weekdays: readonly number[]): string | null {
  const on = weekdayWords(weekdays);
  const onThose = on === null ? '' : `, on ${on}`;
  switch (ask.kind) {
    case 'target': {
      const { per, count, unit, measure } = ask;
      if (per !== 'day') {
        const each = measure === null ? '' : `, ${measureWords(measure)} a day`;
        return `${oftenWords(count, unit, per)}${each}${onThose}`;
      }
      if (measure !== null) return `${capitalise(measureWords(measure))}${on === null ? ' a day' : onThose}`;
      if (count > 1) return `${oftenWords(count, unit, per)}${onThose}`;
      return on === null ? 'Every day' : on === 'weekdays' ? 'Every weekday' : capitalise(on);
    }
    case 'ceiling': {
      const { per, max, unit } = ask;
      if (max === 0) return `Not at all${onThose}`;
      const often = oftenWords(max, unit, per);
      return `At most ${often.slice(0, 1).toLowerCase()}${often.slice(1)}${onThose}`;
    }
    case 'outcome':
      return on === null ? null : on === 'weekdays' ? 'Every weekday' : capitalise(on);
    case 'qualitative':
      return null;
  }
}

// ============================================================================
// Where it came from
// ============================================================================

const BY_HAND: Readonly<Record<Observation['state'], string>> = {
  done: 'You checked it',
  missed: 'You said it was not',
  excused: 'You took the day off',
};

/** What a ceiling counts is not something anybody does, and a day without it is good news. */
const BY_HAND_ON_A_CEILING: Readonly<Record<Observation['state'], string>> = {
  ...BY_HAND,
  done: 'You said it happened',
  missed: 'You said it was clear',
};

/** Where one assertion came from, as a person can read it. */
export function sourceLabel({ source, state, day, assertedAtMs }: Observation, zone: string, isCeiling: boolean): string {
  switch (source) {
    case 'manual':
      return (isCeiling ? BY_HAND_ON_A_CEILING : BY_HAND)[state];
    case 'legacy':
      return 'From the old checklist';
    case 'connected':
      return 'From a connected source';
    case 'pulse': {
      // A record with no readable time reads as the epoch, which is not when anybody said anything.
      if (!Number.isFinite(assertedAtMs) || assertedAtMs <= 0) return 'From a note';
      const said = localDay(assertedAtMs, zone);
      return said === day ? `From a note at ${clockLabel(assertedAtMs, zone)}` : `From a note on ${dateLabel(said)}`;
    }
  }
}

// ============================================================================
// What a month held
// ============================================================================

export type MonthTally = {
  /** Days it was done on, or, for a ceiling, days it happened. */
  days: number;
  times: number;
  /** For a ceiling, the days expressly said to have had none. Null for anything else, whose "not done" is not news. */
  clear: number | null;
  /** What the days came to in the goal's own unit, where adding them up means anything. */
  amount: { value: number; unit: Unit; estimated: boolean } | null;
};

/**
 * Sparse, honest sentences about one habit in one month, and none about a
 * month with nothing in it.
 *
 * Said from the first day that was recorded: two days are two days, and need no
 * other week to be set beside. A ceiling's clear days come first, because they
 * are what it is for; what happened is said after them, and never beside what
 * was allowed.
 */
export function monthFacts(title: string, tally: MonthTally, month: string, today: string): string[] {
  const when = monthWords(month, today);
  const { days, times, clear, amount } = tally;
  const facts: string[] = [];
  if (clear !== null && clear > 0) facts.push(`${title}: ${inWords(clear)} clear ${dayOrDays(clear)} ${when}.`);
  if (days > 0) {
    const counted = `${inWords(days)} ${dayOrDays(days)}`;
    if (clear === null) facts.push(`${title}: ${counted} recorded ${when}.`);
    else facts.push(facts.length > 0 ? `It happened on ${counted}.` : `${title}: it happened on ${counted} ${when}.`);
  }
  if (times > days) facts.push(`${capitalise(inWords(times))} times in all.`);
  if (amount !== null && amount.value > 0) {
    const sum = amountWords(amount.value, amount.unit);
    facts.push(amount.estimated ? `About ${sum} in all.` : `${capitalise(sum)} in all.`);
  }
  return facts;
}

function dayOrDays(count: number): string {
  return count === 1 ? 'day' : 'days';
}

/** `this month`, `in December`, or `in December 2026` once the year has changed. */
function monthWords(month: string, today: string): string {
  if (month === today.slice(0, 7)) return 'this month';
  const year = month.slice(0, 4);
  return year === today.slice(0, 4) ? `in ${monthLabel(month)}` : `in ${monthLabel(month)} ${year}`;
}
