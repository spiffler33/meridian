/**
 * This week beside earlier ones — said only when the two are really alike.
 *
 * A comparison is where a gap in the record does the most harm: a week with
 * four blank days looks like a bad week. So this one is deliberately hard to
 * earn. It looks at one measured unit at a time, uses only days on which that
 * unit was recorded in full, sets the finished days of this week beside weeks
 * in which every single day was, and says how much of this week it rests on.
 * A blank day is never a zero, and neither is a meal nobody could size. When
 * there is not enough, the answer is null and nothing is shown.
 */

import { kcalLabel } from '../lib/ledger';
import { MONTH_DAYS, WEEK_DAYS } from './moment';
import type { DatedFact, Moment } from './moment';
import { estimateLabel, plural } from './text';
import type { Area, Evidence } from './types';

type Unit = NonNullable<Evidence['measure']>['unit'];

/** In the order they are preferred when two are recorded equally well. */
const UNITS: readonly Unit[] = ['minutes', 'kcal', 'proteinG'];

/**
 * How many of this week's six finished days must be recorded in full. More
 * than half: with fewer, an average describes the days that were logged and
 * not the week.
 */
const LEAST_DAYS = 4;

/** Today is not over, so it is not a day that can be compared yet. */
const FINISHED_THIS_WEEK = WEEK_DAYS - 1;

type DayTotal = { value: number; estimated: boolean };

export function comparisonFor(moment: Moment, area: Area): string | null {
  const facts = moment.facts.filter(fact => fact.kind !== 'planned' && fact.areas.includes(area));
  let best: { unit: Unit; recent: DayTotal[]; earlier: DayTotal[][] } | null = null;

  for (const unit of UNITS) {
    const totals = dayTotals(moment, facts, unit);
    const from = MONTH_DAYS - WEEK_DAYS;
    const recent = known(totals.slice(from, from + FINISHED_THIS_WEEK));
    const earlier = [0, 1, 2]
      .map(week => known(totals.slice(week * WEEK_DAYS, (week + 1) * WEEK_DAYS)))
      .filter(week => week.length === WEEK_DAYS);
    if (recent.length < LEAST_DAYS || earlier.length === 0) continue;
    if (best === null || recent.length > best.recent.length) best = { unit, recent, earlier };
  }
  if (best === null) return null;

  const { unit, recent, earlier } = best;
  const before = earlier.flat();
  const about = [...recent, ...before].some(day => day.estimated) ? 'About ' : '';
  const over = recent.length === FINISHED_THIS_WEEK ? 'this week' : `over the ${recent.length} days recorded in full this week`;
  return `${about}${amount(unit, mean(recent))} a day ${over}, beside ${amount(unit, mean(before))} across ${plural(earlier.length, 'earlier full week')}.`;
}

/**
 * Each of the twenty-eight days' total in one unit, or null where the day has
 * none or is known to be missing part of it.
 *
 * A fact with no measure is a missing part when it carries an activity that
 * other facts measured in this unit: a dinner with no figure among dinners
 * that have one. An unrelated note beside them takes nothing away. A day where
 * a corrected figure stands beside others without saying which it replaces is
 * unknown too: adding them could count the same meal twice.
 */
function dayTotals(moment: Moment, facts: readonly DatedFact[], unit: Unit): (DayTotal | null)[] {
  const activitiesOf = (fact: DatedFact) => fact.tags.flatMap(tags => (tags.activity === undefined ? [] : [tags.activity]));
  const measured = facts.filter(fact => fact.measure?.unit === unit);
  const alike = new Set(measured.flatMap(activitiesOf));
  const unsized = facts.filter(fact => fact.measure === undefined && activitiesOf(fact).some(activity => alike.has(activity)));

  return moment.month.map(day => {
    const onDay = measured.filter(fact => fact.day === day);
    if (onDay.length === 0 || unsized.some(fact => fact.day === day)) return null;
    if (onDay.length > 1 && onDay.some(fact => fact.looseCorrection)) return null;
    return {
      value: onDay.reduce((sum, fact) => sum + (fact.measure?.value ?? 0), 0),
      estimated: onDay.some(fact => fact.measure?.quality === 'estimated'),
    };
  });
}

function known(days: readonly (DayTotal | null)[]): DayTotal[] {
  return days.filter(day => day !== null);
}

function mean(days: readonly DayTotal[]): number {
  return days.reduce((sum, day) => sum + day.value, 0) / days.length;
}

function amount(unit: Unit, value: number): string {
  switch (unit) {
    case 'minutes':
      return estimateLabel(Math.round(value));
    case 'kcal':
      // To the nearest ten: the last digit of an average of meals is noise.
      return `${kcalLabel(Math.round(value / 10) * 10)} kcal`;
    case 'proteinG':
      return `${Math.round(value)} g protein`;
  }
}
