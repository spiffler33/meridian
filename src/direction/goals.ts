/**
 * Goals — what the owner said "enough" means, and what counts toward it.
 *
 * A commitment or a wish can be met. A limit cannot: it is a ceiling the owner
 * named, and nothing here counts against it, warns near it or turns it into a
 * number to reach. It is shown in their words where they go looking for it,
 * and that is all it does.
 */

import { compareCodeUnits } from '../lib/order';
import type { DatedFact, Moment } from './moment';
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

/** The facts that count toward a goal on or after a day: by its own tags when it names some, else its area. */
export function countedToward(moment: Moment, goal: Goal, fromDay: string): DatedFact[] {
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
  const cadence = goal.kind === 'limit' ? undefined : goal.cadence;
  if (cadence === undefined || !(cadence.count > 0)) return null;
  const counted = countedToward(moment, goal, cadence.per === 'day' ? moment.today : moment.week[0]);
  return counted.length >= cadence.count ? counted : null;
}

/** Most recently affirmed first, then by id: the order goals are considered in when nothing else separates them. */
export function compareGoals(a: Goal, b: Goal): number {
  if (a.provenance.atMs !== b.provenance.atMs) return b.provenance.atMs - a.provenance.atMs;
  return compareCodeUnits(a.id, b.id);
}
