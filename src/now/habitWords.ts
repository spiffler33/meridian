/**
 * What a habit's numbers are called.
 *
 * Every line a light's sheet makes out of a count, a run or a status is made
 * here, from structured values and never by reading anybody's words. Two rules
 * shape all of them:
 *
 *  - **A tally of nothing has no words.** A function that is asked about zero
 *    answers null and the line is left out, because "0 of 3" on a Monday
 *    morning is a reproach and not a fact.
 *  - **A ceiling is never counted toward.** What is counted aloud is the days
 *    that were clear. What happened is said plainly and apart from them, and
 *    nothing says what is left.
 */

import { UNIT_DAYS, UNIT_TIMES } from '../direction/habitTypes';
import type { DayStatus, HabitDay, HabitKind, HabitMonth, HabitSummary, Per, Streak, Unit } from '../direction/habitTypes';
import { standingOf } from './standing';
import type { Standing } from './standing';

// ============================================================================
// Dates
// ============================================================================

const MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long' });

/** `2027-01`, the month a local day is in. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** The month `count` months from one. Calendar arithmetic: no zone and no clock can touch it. */
export function addMonths(month: string, count: number): string {
  const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + count;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`;
}

/** `January`. */
export function monthName(month: string): string {
  const at = Date.parse(`${month}-01T00:00:00Z`);
  return Number.isFinite(at) ? MONTH.format(at) : month;
}

/** `January 2027`, for the head of a calendar. */
export function monthTitle(month: string): string {
  return `${monthName(month)} ${month.slice(0, 4)}`;
}

/** The day of the month, as it is printed: `1`, `28`. */
export function dayNumber(day: string): number {
  return Number(day.slice(8, 10));
}

/** `28 December`. */
function dateWords(day: string): string {
  return `${dayNumber(day)} ${monthName(monthOf(day))}`;
}

/** `6 to 28 December`, `28 December to 3 January`, `3 January` for a single day. */
export function spanWords(from: string, to: string): string {
  if (from === to) return dateWords(to);
  return monthOf(from) === monthOf(to) ? `${dayNumber(from)} to ${dateWords(to)}` : `${dateWords(from)} to ${dateWords(to)}`;
}

// ============================================================================
// Counts
// ============================================================================

const NUMBER = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });

/** One of them. Only the units the app itself has names for; the owner's own unit is printed as they wrote it. */
const ONE: Readonly<Record<string, string>> = {
  [UNIT_DAYS]: 'day',
  [UNIT_TIMES]: 'time',
  hours: 'hour',
  minutes: 'minute',
};

/** `9 days`, `1 day`, `6.5 hours`, `2,100 kcal`. */
export function countWords(count: number, unit: Unit): string {
  const noun = count === 1 && Object.hasOwn(ONE, unit) ? ONE[unit] : unit;
  return `${NUMBER.format(count)} ${noun}`;
}

/** The same for occurrences, the way they are said: `once`, `twice`, `3 times`. */
export function timesWords(count: number): string {
  if (count === 1) return 'once';
  return count === 2 ? 'twice' : countWords(count, UNIT_TIMES);
}

function amountWords(count: number, unit: Unit): string {
  return unit === UNIT_TIMES ? timesWords(count) : countWords(count, unit);
}

const PRESENT: Readonly<Record<Per, string>> = { day: 'today', week: 'this week', month: 'this month' };

/** Once a day, or one day a day: the circle beside it has already said so. */
function saidByTheCircle(per: Per, of: number | undefined, unit: Unit): boolean {
  return per === 'day' && of === 1 && (unit === UNIT_DAYS || unit === UNIT_TIMES);
}

/** That it happened, and how much: `it happened on 1 day`, `it happened twice`, `it happened: 3 hours`. */
function happenedWords(count: number, unit: Unit, about = ''): string {
  if (unit === UNIT_TIMES) return `it happened ${timesWords(count)}`;
  return unit === UNIT_DAYS ? `it happened on ${countWords(count, unit)}` : `it happened: ${about}${countWords(count, unit)}`;
}

/**
 * The present period, in real units: `2 of 3 this week`, `2 of 3 days this
 * week`, and `4 times this week` past enough. Of a ceiling, only what has
 * happened in it, if anything has, and never beside its number.
 */
export function periodWords({ kind, period }: Pick<HabitSummary, 'kind' | 'period'>): string | null {
  if (period === undefined || period.have <= 0) return null;
  const { have, of, per, unit, estimated } = period;
  const when = PRESENT[per];
  // Somebody's guess is said as one.
  const about = estimated === true ? 'about ' : '';
  if (kind === 'ceiling') return `${happenedWords(have, unit, about)} ${when}`;
  if (saidByTheCircle(per, of, unit)) return null;
  // Past enough there is nothing left to be a part of.
  if (of === undefined || have > of) return `${about}${amountWords(have, unit)} ${when}`;
  const wanted = NUMBER.format(of);
  return `${about}${NUMBER.format(have)} of ${unit === UNIT_TIMES ? wanted : `${wanted} ${unit}`} ${when}`;
}

/** The days in a month that were kept: `9 days`, or for a ceiling `9 clear days`. Nothing for none. */
export function keptWords(kind: HabitKind, days: number): string | null {
  if (days <= 0) return null;
  return kind === 'ceiling' ? `${days} clear ${days === 1 ? 'day' : 'days'}` : countWords(days, UNIT_DAYS);
}

/** How many days of a month were kept. A ceiling's are the ones expressly clear. */
export function keptDays(kind: HabitKind, counts: { days: number; missed?: number }): number {
  return kind === 'ceiling' ? (counts.missed ?? 0) : counts.days;
}

/** A whole year of it, or as much as there has been: `41 days in 2026`, `120 clear days in 2026`. Nothing for none. */
export function yearWords(kind: HabitKind, counts: { days: number; missed?: number }, year: number): string | null {
  const days = keptWords(kind, keptDays(kind, counts));
  return days === null ? null : `${days} in ${year}`;
}

/** What is said of a month beside the days kept: that a ceiling's thing happened in it, on its own and with no comment. */
export function besideWords(kind: HabitKind, { days, times }: HabitMonth['counts']): string | null {
  if (kind !== 'ceiling' || days <= 0) return null;
  const often = times > days ? `, ${timesWords(times)}` : '';
  return `${happenedWords(days, UNIT_DAYS)}${often}`;
}

/** What a month came to in the habit's own unit: `41 hours in all`, `about 9.5 hours in all`. */
export function sumWords({ amount }: Pick<HabitMonth, 'amount'>): string | null {
  if (amount === undefined || amount.value <= 0) return null;
  return `${amount.estimated === true ? 'about ' : ''}${countWords(amount.value, amount.unit)} in all`;
}

// ============================================================================
// Runs
// ============================================================================

const PERIODS: Readonly<Record<Per, readonly [one: string, many: string]>> = {
  day: ['day', 'days'],
  week: ['week', 'weeks'],
  month: ['month', 'months'],
};

/** `5 days`, `1 week`. */
export function runLength(length: number, unit: Per): string {
  return `${NUMBER.format(length)} ${PERIODS[unit][length === 1 ? 0 : 1]}`;
}

/** One is not yet a run, and nobody would say "one day in a row". */
const SHORTEST_RUN = 2;

export type Run = { length: number; unit: Per; from?: string; to?: string; current: boolean };

/**
 * The run worth showing: the one that reaches the present, else the last one
 * there was. The second is a fact about the past, said without saying why it
 * ended.
 */
export function runOf(streak: Streak): Run | null {
  const { unit, current, currentFrom, currentTo, last } = streak;
  if (current >= SHORTEST_RUN) return { length: current, unit, from: currentFrom, to: currentTo, current: true };
  if (last !== undefined && last.length >= SHORTEST_RUN)
    return { length: last.length, unit, from: last.from, to: last.to, current: false };
  return null;
}

/** `5 days in a row`, or `last run 23 days`, or nothing. */
export function runWords(streak: Streak): string | null {
  const run = runOf(streak);
  if (run === null) return null;
  const length = runLength(run.length, run.unit);
  return run.current ? `${length} in a row` : `last run ${length}`;
}

/**
 * The run there was before this one: `23 before that`. Beginning again takes
 * nothing away from it, so it stays, and nothing is said about what came between.
 */
export function beforeWords({ current, last }: Streak): string | null {
  if (current < SHORTEST_RUN || last === undefined || last.length < SHORTEST_RUN) return null;
  return `${NUMBER.format(last.length)} before that`;
}

// ============================================================================
// A day
// ============================================================================

/** A day in words. What a ceiling counts happened or it did not; neither is something that was done. */
const STANDS: Readonly<Record<'thing' | 'ceiling', Readonly<Record<Standing, string>>>> = {
  thing: { kept: 'done', against: 'not done', off: 'day off', blank: 'nothing recorded', ahead: 'not yet' },
  ceiling: { kept: 'clear', against: 'it happened', off: 'day off', blank: 'nothing recorded', ahead: 'not yet' },
};

export function statusWords(kind: HabitKind, status: DayStatus): string {
  return STANDS[kind === 'ceiling' ? 'ceiling' : 'thing'][standingOf(kind, status)];
}

/**
 * How a day stands, in words. Where something was recorded that does not settle
 * it — two hours of eight — what was recorded is what is said: calling that day
 * "nothing recorded" would be untrue, and calling it not done would be a guess.
 */
export function dayWords(kind: HabitKind, { status, partial }: Pick<HabitDay, 'status' | 'partial'>): string {
  if (status !== 'unknown' || partial === undefined) return statusWords(kind, status);
  const { have, of, unit } = partial;
  if (of === undefined || kind === 'ceiling') return `${amountWords(have, unit)} recorded`;
  const wanted = NUMBER.format(of);
  return `${NUMBER.format(have)} of ${unit === UNIT_TIMES ? wanted : `${wanted} ${unit}`} recorded`;
}

/** What a day amounted to, when it was more than the fact of it: `twice`, `45 minutes`, `about 6.5 hours`. */
export function dayAmountWords({ status, times, amount }: Pick<HabitDay, 'status' | 'times' | 'amount'>): string | null {
  if (status !== 'confirmed') return null;
  const parts: string[] = [];
  if (times > 1) parts.push(timesWords(times));
  if (amount !== undefined)
    parts.push(`${amount.quality === 'estimated' ? 'about ' : ''}${countWords(amount.value, amount.unit)}`);
  return parts.length === 0 ? null : parts.join(', ');
}

/** The other thing that can be said of a day, by a control of its own: that it was not done, or that it happened. */
export function againstWords(kind: HabitKind): string {
  return STANDS[kind === 'ceiling' ? 'ceiling' : 'thing'].against;
}

// ============================================================================
// A row
// ============================================================================

export type RowFacts = {
  /** The present period, or what was asked when nothing is known of it yet. */
  now: string | null;
  /** This month's days, the run, and the one before it: a quiet line that breaks between them and not in them. */
  history: string[];
};

/**
 * The two short lines under a habit's name.
 *
 * What was asked for ("3 a week") is said only where there is nothing to say
 * about how it is going: beside "2 of 3 this week" it is the same thing twice.
 * Where today stands is said in words as well as drawn, except that it is done:
 * the count beside it has just said so.
 */
export function rowFacts(habit: HabitSummary): RowFacts {
  const { kind, today, streak, month, cadenceWords } = habit;
  const days = keptWords(kind, keptDays(kind, month));
  const inMonth = days === null ? null : `${days} in ${monthName(month.month)}`;
  const history = [inMonth, runWords(streak), beforeWords(streak)].filter(words => words !== null);
  const standing = standingOf(kind, today.status);
  const said = standing === 'against' || standing === 'off' || (standing === 'kept' && kind === 'ceiling');
  const stands = said ? `${statusWords(kind, today.status)} today` : null;
  // Part of something with no number of its own to stand against: a morning two thirds covered.
  const part = habit.period === undefined && standing === 'blank' && today.partial !== undefined ? dayWords(kind, today) : null;
  const asked = kind === 'target' && habit.period?.per === 'day' && history.length > 0 ? null : cadenceWords;
  return { now: stands ?? periodWords(habit) ?? part ?? asked, history };
}
