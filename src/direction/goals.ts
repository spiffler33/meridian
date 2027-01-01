/**
 * Goals — what the owner said "enough" means, and what counts toward it.
 *
 * Only a commitment or a wish with something to count is ever met. Everything
 * else is the owner's sentence and nothing more, and counts nothing: not the
 * facts in its area, and not the facts its tags name. A limit is a ceiling, so
 * nothing here counts against it, warns near it or turns it into a number to
 * reach; and a goal with no number cannot be met, or fallen short of. Both are
 * shown in their own words where the owner goes looking for them.
 *
 * **One thing counts toward a goal: its own record** (`habits.ts`) — a check, a
 * note read for it, a record the owner mapped to it. There is one exception,
 * and it is for goals from before they could be habits. Until anything at all
 * has been said about one, whatever used to count toward it still does, so that
 * an area does not fall back on the day the app is updated. From the first
 * thing said, that is what counts and the rest no longer does: never both. And
 * the old way only ever answers "has this been met". It has no days to give, so
 * no circle, no month and no run comes of it.
 */

import { compareCodeUnits } from '../lib/order';
import { isOlder } from './habits';
import type { Habit } from './habits';
import { WEEK_DAYS } from './moment';
import type { DatedFact, Moment } from './moment';
import { eachDay, rollingMonthDays } from './periods';
import { neededIn, unitsOn } from './runs';
import { addDays, newestFirst } from './time';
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

/** Whether a goal is still met the way it was before goals could be habits: it is one of those, and nobody has spoken of it. */
function isCountedTheOldWay(moment: Moment, goal: Goal): boolean {
  return isCounted(goal) && isOlder(goal) && (moment.habits.of(goal.id)?.spoken.length ?? 0) === 0;
}

/**
 * The facts that count toward an older goal's cadence on or after a day: by its
 * own tags when it names some, else everything in its area that was not said
 * about some other goal. None, for a goal that has no cadence — the area is a
 * way to read a number, not a stand-in for one.
 */
function countedToward(moment: Moment, goal: Goal, fromDay: string): DatedFact[] {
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
      fact.goalId === undefined &&
      fact.day >= fromDay &&
      (byTag ? fact.tags.some(tagged) : fact.areas.includes(goal.area))
  );
}

/**
 * The facts that met what a goal asks, or null when it asks nothing that can
 * be met, or it is not.
 *
 * "Per week" is the seven local days ending today, and "per month" the month
 * ending today. "Per day" is today alone: asking it of all seven would let one
 * missed Tuesday say "not enough" until the following week. An outcome is as
 * current as anything else the lights look at: reached in the last seven days.
 */
export function metBy(moment: Moment, goal: Goal): DatedFact[] | null {
  if (!isCountedTheOldWay(moment, goal)) {
    const habit = moment.habits.of(goal.id);
    return habit === undefined ? null : ownRecordMetBy(moment, habit);
  }
  const { count, per } = goal.cadence ?? { count: Number.POSITIVE_INFINITY, per: 'week' };
  const counted = countedToward(moment, goal, per === 'day' ? moment.today : moment.week[0]);
  return counted.length >= count ? counted : null;
}

/** The same, asked of nothing but what was said about the goal itself. */
function ownRecordMetBy(moment: Moment, habit: Habit): DatedFact[] | null {
  const { ask, goal, on } = habit;
  const { today } = moment;
  const isDone = (day: string) => on(day).shown.status === 'confirmed';
  let from = today;
  if (ask.kind === 'target' && ask.per !== 'day') {
    from = addDays(today, 1 - (ask.per === 'week' ? WEEK_DAYS : rollingMonthDays(today)));
    const held = eachDay({ from, to: today }).reduce((sum, day) => sum + unitsOn(ask, on(day)), 0);
    if (held < neededIn(habit)) return null;
  } else if (ask.kind === 'target' || (ask.kind === 'outcome' && goal.days !== undefined)) {
    if (!isDone(today)) return null;
  } else if (ask.kind === 'outcome' && isReached(habit)) {
    from = moment.week[0];
  } else {
    return null;
  }

  const refs = new Set(eachDay({ from, to: today }).filter(isDone).flatMap(day => on(day).shown.sources.map(one => one.sourceRef)));
  const behind = moment.facts.filter(
    fact =>
      fact.day >= from &&
      fact.activity &&
      (fact.goalId === goal.id || (fact.goalId === undefined && fact.areas.includes(goal.area) && refs.has(fact.ref)))
  );
  return behind.length > 0 ? behind : null;
}

/** Whether an outcome has been reached, by the last word on it. Nothing more is asked of it then. */
function isReached({ ask, goal, spoken, on }: Habit): boolean {
  const last = spoken.at(-1);
  return ask.kind === 'outcome' && goal.days === undefined && last !== undefined && on(last).shown.status === 'confirmed';
}

/**
 * Whether there is nothing more to ask about a goal today: it was done, or the
 * owner said it would not be, or today is not one of its days, or it was begun
 * today and has the rest of its week or month.
 */
export function isSettledToday(moment: Moment, goal: Goal): boolean {
  const habit = moment.habits.of(goal.id);
  if (habit !== undefined) {
    const { status } = habit.on(moment.today).shown;
    if (status === 'confirmed' || status === 'missed' || status === 'excused' || isReached(habit)) return true;
  }
  return (
    isCountedTheOldWay(moment, goal) && goal.cadence?.per === 'week' && countedToward(moment, goal, moment.today).length > 0
  );
}

/** Most recently affirmed first, then by id: the order goals are considered in when nothing else separates them. */
export function compareGoals(a: Goal, b: Goal): number {
  return newestFirst(a.provenance.atMs, b.provenance.atMs) || compareCodeUnits(a.id, b.id);
}
