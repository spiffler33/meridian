/**
 * The five lights — one of four states each, and the facts that produced it.
 *
 * Read in this order, and the order is the design:
 *
 *  1. `attention` — the owner said so and has not said otherwise since, or
 *     something in the area is due. Never from silence, never from a low count.
 *  2. `enough`    — the owner said so, or what they called enough was met. Of
 *     several habits that is all of them that matter: one small thing is not a week
 *     of the rest, and "nice to have" is exactly that.
 *  3. `some`      — something is known to have happened this week.
 *  4. `unknown`   — nothing is recorded, which says nothing about the days.
 *
 * Each area is judged alone. There is no score, no percentage and no order
 * among the five, and nothing here compares one with another.
 */

import { isDue } from './commitments';
import { isEased } from './contexts';
import { compareGoals, inForce, metBy } from './goals';
import { isOlder } from './habits';
import { observedIn } from './moment';
import type { DatedFact, DatedReport, Moment } from './moment';
import { AREAS } from './types';
import type { Area, Commitment, Goal, Light, MorningPart, Stance } from './types';

const NEEDS: readonly Stance[] = ['attention', 'strain'];
const SETTLED: readonly Stance[] = ['enough', 'rest'];

export function lightsOf(moment: Moment): Record<Area, Light> {
  const lights = AREAS.map(area => [area, lightOf(moment, area)] as const);
  return Object.fromEntries(lights) as Record<Area, Light>;
}

export function lightOf(moment: Moment, area: Area): Light {
  const needs = needsIn(moment, area);
  if (needs.length > 0) return { state: 'attention', refs: needs };

  const enough = enoughIn(moment, area);
  if (enough.length > 0) return { state: 'enough', refs: enough };

  const refs = observedIn(moment, area, moment.week[0]).map(fact => fact.ref);
  return { state: refs.length > 0 ? 'some' : 'unknown', refs };
}

// ============================================================================
// What the owner said
// ============================================================================

/**
 * What the owner's reports leave standing for an area this week.
 *
 * A need stands until a later word that settles it: `ease`, `enough` or
 * `rest`. Two reports at one instant do not make a need, so on a tie the calm
 * one stands.
 */
export function standingStance(
  moment: Moment,
  area: Area
): { stance: 'need' | 'settled' | 'eased' | null; reports: DatedReport[] } {
  const reports = moment.reports.filter(report => report.stance !== undefined && report.areas.includes(area));
  const said = (stances: readonly Stance[]) =>
    reports.filter(report => report.stance !== undefined && stances.includes(report.stance));
  const latest = (items: readonly DatedReport[]) => (items.length > 0 ? items[0].observedAt : Number.NEGATIVE_INFINITY);

  const calm = latest(said(['ease', ...SETTLED]));
  const needs = said(NEEDS).filter(report => report.observedAt > calm);
  if (needs.length > 0) return { stance: 'need', reports: needs };

  const lastNeed = latest(said(NEEDS));
  const settled = said(SETTLED).filter(report => report.observedAt >= lastNeed);
  if (settled.length > 0) return { stance: 'settled', reports: settled };
  const eased = said(['ease']);
  return eased.length > 0 ? { stance: 'eased', reports: eased } : { stance: null, reports: [] };
}

/** The refs behind `attention`: standing reports newest first, then what is due, soonest first. */
function needsIn(moment: Moment, area: Area): string[] {
  if (isEased(moment.contexts, area)) return [];
  const { stance, reports } = standingStance(moment, area);
  const said = stance === 'need' ? reports.map(report => report.ref) : [];
  return [...said, ...dueIn(moment, area).map(item => item.ref)];
}

/** Open commitments in an area that are due today or overdue, in their stable order. */
export function dueIn(moment: Moment, area: Area): Commitment[] {
  return moment.commitments.filter(item => item.status === 'open' && item.areas.includes(area) && isDue(moment, item));
}

// ============================================================================
// Enough
// ============================================================================

/** The refs behind `enough`, or none. Said first, then counted. */
function enoughIn(moment: Moment, area: Area): string[] {
  const { stance, reports } = standingStance(moment, area);
  if (stance === 'settled') return reports.map(report => report.ref);

  if (area === 'work') {
    const morning = morningCoverage(moment);
    if (morning.covered) return morning.refs;
  }
  const goals = moment.profile.goals
    .filter(goal => goal.area === area && inForce(goal, moment.today))
    .sort(compareGoals)
    .map(goal => ({ goal, met: metBy(moment, goal) }));
  // A goal from before goals could be habits says it for its area alone, as it always did.
  const older = goals.find(({ goal, met }) => met !== null && isOlder(goal));
  const behind = older?.met ?? allThatMatters(moment, goals);
  const refs = new Set(behind.map(fact => fact.ref));
  return moment.facts.filter(fact => refs.has(fact.ref)).map(fact => fact.ref);
}

/**
 * What met every habit in an area that matters to it, or nothing while one of
 * them is not met. What is not waited for: whatever asks nothing that could be
 * met (a ceiling, a sentence, something counted only when it happens), what
 * today is not a day for, an outcome, which has no day of its own to be reached
 * by, and "nice to have" wherever there is anything that is more.
 */
function allThatMatters(moment: Moment, goals: readonly { goal: Goal; met: DatedFact[] | null }[]): DatedFact[] {
  const asked = goals.filter(({ goal, met }) => met !== null || asksToday(moment, goal));
  const matter = asked.filter(({ goal }) => goal.importance !== 'nice');
  const needed = matter.length > 0 ? matter : asked;
  return needed.every(({ met }) => met !== null) ? needed.flatMap(({ met }) => met ?? []) : [];
}

/** Whether there is something a goal has to come to by now, and nobody has suspended it. */
function asksToday(moment: Moment, goal: Goal): boolean {
  const habit = moment.habits.of(goal.id);
  if (habit === undefined || (goal.startDay !== undefined && goal.startDay > moment.today)) return false;
  const { eased, asked } = habit.on(moment.today);
  if (eased) return false;
  switch (habit.ask.kind) {
    case 'target':
      return habit.ask.per !== 'day' || asked;
    case 'outcome':
      return goal.days !== undefined && asked;
    case 'ceiling':
    case 'qualitative':
      return false;
  }
}

// ============================================================================
// The work morning
// ============================================================================

export type MorningCoverage = {
  covered: boolean;
  /** The parts nothing has covered today, in the owner's order. */
  open: MorningPart[];
  /** The parts something has, in the owner's order. */
  done: MorningPart[];
  /** Today's reports, newest first. */
  refs: string[];
};

/** The mark that covers every part at once. */
const ALL_PARTS = 'all';

/**
 * What today's explicit reports cover of the work morning.
 *
 * Today's only: yesterday's morning was yesterday's, and an uncovered one is
 * not carried over. One report can cover everything; a part can be covered on
 * its own; nothing has to be ticked.
 */
export function morningCoverage(moment: Moment): MorningCoverage {
  const parts = moment.preferences.workMorning?.parts ?? [];
  const reports = moment.reports.filter(report => report.morningPart !== undefined && report.day === moment.today);
  const marked = new Set(reports.map(report => report.morningPart));

  const all = marked.has(ALL_PARTS);
  const done = parts.filter(part => all || marked.has(part.id));
  const relevant = reports.filter(report => report.morningPart === ALL_PARTS || parts.some(part => part.id === report.morningPart));
  return {
    covered: all || (parts.length > 0 && done.length === parts.length),
    open: parts.filter(part => !done.includes(part)),
    done,
    refs: relevant.map(report => report.ref),
  };
}
