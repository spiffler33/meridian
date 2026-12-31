/**
 * Goals — what the owner said "enough" means, and what counts toward it.
 *
 * Only a commitment or a wish with a cadence is ever counted. Everything else
 * is the owner's sentence and nothing more, and counts nothing: not the facts
 * in its area, and not the facts its tags name. A limit is a ceiling, so
 * nothing here counts against it, warns near it or turns it into a number to
 * reach; and a goal with no number cannot be met, or fallen short of. Both are
 * shown in their own words where the owner goes looking for them.
 */

import { compareCodeUnits } from '../lib/order';
import type { DatedFact, Moment } from './moment';
import { newestFirst } from './time';
import type { Evidence, EvidenceKind, Goal } from './types';

export function goalRef(id: string): string {
  return `goal:${id}`;
}

/** An estimate is a figure somebody guessed; it says something happened, not that a goal was met. */
const COUNTS: Readonly<Record<EvidenceKind, boolean>> = {
  corrected: true,
  confirmed: true,
  reported: true,
  estimated: false,
  planned: false,
};

/**
 * Whether a goal speaks today. A yearly intention speaks for its own year and
 * is history afterwards: last year's does not lean on the first of January.
 */
export function inForce(goal: Goal, today: string): boolean {
  if (!goal.active || goal.text.trim().length === 0) return false;
  return goal.intentionYear === undefined || goal.intentionYear === yearOf(today);
}

export function yearOf(day: string): number {
  return Number(day.slice(0, 4));
}

/** Whether a goal has a number that facts can count toward. A limit never has. */
export function isCounted(goal: Goal): boolean {
  return goal.kind !== 'limit' && goal.cadence !== undefined && goal.cadence.count > 0;
}

/**
 * The facts that count toward a goal's cadence on or after a day: by its own
 * tags when it names some, else everything in its area. None, for a goal that
 * has no cadence — the area is a way to read a number, not a stand-in for one.
 */
export function countedToward(moment: Moment, goal: Goal, fromDay: string): DatedFact[] {
  if (!isCounted(goal)) return [];
  const { activities = [], habits = [], domains = [] } = goal.counts ?? {};
  const byTag = activities.length + habits.length + domains.length > 0;
  const tagged = (tags: NonNullable<Evidence['tags']>) =>
    (tags.activity !== undefined && activities.includes(tags.activity)) ||
    (tags.habit !== undefined && habits.includes(tags.habit)) ||
    (tags.domain !== undefined && domains.includes(tags.domain));

  return moment.facts.filter(
    fact =>
      fact.activity &&
      COUNTS[fact.kind] &&
      fact.day >= fromDay &&
      (byTag ? fact.tags.some(tagged) : fact.areas.includes(goal.area))
  );
}

/**
 * The facts that met a goal's cadence, or null when it has none or it is not
 * met.
 *
 * "Per week" is the seven local days ending today. "Per day" is today alone:
 * asking it of all seven would let one missed Tuesday say "not enough" until
 * the following week.
 */
export function cadenceMetBy(moment: Moment, goal: Goal): DatedFact[] | null {
  const { cadence } = goal;
  if (cadence === undefined || !isCounted(goal)) return null;
  const counted = countedToward(moment, goal, cadence.per === 'day' ? moment.today : moment.week[0]);
  return counted.length >= cadence.count ? counted : null;
}

/** Most recently affirmed first, then by id: the order goals are considered in when nothing else separates them. */
export function compareGoals(a: Goal, b: Goal): number {
  return newestFirst(a.provenance.atMs, b.provenance.atMs) || compareCodeUnits(a.id, b.id);
}
