/**
 * What tapping a light shows: a plain account of this week, one dated reason,
 * one direction in the owner's own words, and the records under them.
 *
 * Counts here are counts of notes, and say so. "Noted on 3 days" is true of
 * the record; "3 of 7" would be a claim about the four days nobody wrote down,
 * and it is not made. A plan stays a plan until somebody says it happened.
 */

import { compareCodeUnits } from '../lib/order';
import { dueLabel, isPast } from './commitments';
import { comparisonFor } from './compare';
import { headingOf } from './contexts';
import { compareGoals, inForce, yearOf } from './goals';
import { factsIn, habitSummaries } from './habitView';
import { isHabit } from './habits';
import { dueIn, lightOf, morningCoverage, standingStance } from './lights';
import { labelOf, observedIn, readMoment } from './moment';
import type { DatedFact, DatedReport, Moment } from './moment';
import { compareNewestFirst } from './normalise';
import { STANCE_WORDS, explainRef, fromCommitment, fromFact } from './refs';
import { dayLabel, midSentence, titleOf } from './text';
import { addDays, clockLabel, newestFirst, startOfDayMs } from './time';
import type { Area, Commitment, DayCell, ExplainedRef, Goal, LightDetail, LightState, ProjectionInput } from './types';

export function lightDetail(input: ProjectionInput, area: Area): LightDetail {
  const moment = readMoment(input);
  const { state, refs } = lightOf(moment, area);
  const observed = observedIn(moment, area, moment.week[0]);
  const plans = plansToday(moment, area);
  const due = dueIn(moment, area);
  const reason = refs.length === 0 ? null : explainRef(moment, refs[0]);
  const direction = directionFor(moment, area);
  const intention = intentionFor(moment, area);

  return {
    area,
    label: labelOf(moment.preferences, area),
    state,
    account: [notedSentence(observed), nextSentence(moment, area, state, due, plans)]
      .filter(sentence => sentence !== undefined)
      .join(' '),
    ...(reason === null ? {} : { reason }),
    ...(direction === undefined ? {} : { direction }),
    week: moment.week.map(day => cellFor(moment, area, day)),
    month: moment.month.map(day => cellFor(moment, area, day)),
    comparison: comparisonFor(moment, area),
    ...(intention === undefined ? {} : { intention }),
    sources: sourcesOf(moment, due, [...plans, ...observed]),
    habits: habitSummaries(moment.habits, area),
    sentences: sentencesOf(moment, area),
    // Said however little there is to say. A comparison waits for more.
    facts: factsIn(moment.habits, area),
  };
}

/** Everything the account rests on, newest first. A commitment sits at the time it is due. */
function sourcesOf(moment: Moment, due: readonly Commitment[], facts: readonly DatedFact[]): ExplainedRef[] {
  const dueAt = (item: Commitment) =>
    item.dueMs ?? (item.dueDay === undefined ? moment.dayEndMs : startOfDayMs(addDays(item.dueDay, 1), moment.zone));
  return [
    ...due.map(item => ({ ref: item.ref, observedAt: dueAt(item), shown: fromCommitment(moment, item) })),
    ...facts.map(fact => ({ ref: fact.ref, observedAt: fact.observedAt, shown: fromFact(moment, fact) })),
  ]
    .sort(compareNewestFirst)
    .map(({ shown }) => shown);
}

/** Today's plans in an area that nothing has confirmed. Earlier ones are left to their day's cell. */
function plansToday(moment: Moment, area: Area): DatedFact[] {
  return moment.facts.filter(fact => fact.kind === 'planned' && fact.day === moment.today && fact.areas.includes(area));
}

/** One local day. Nothing recorded is `none`, which is unknown and not an empty day. */
function cellFor(moment: Moment, area: Area, day: string): DayCell {
  const facts = moment.facts.filter(fact => fact.day === day && fact.areas.includes(area));
  const observed = facts.filter(fact => fact.kind !== 'planned');
  const shown = observed.length > 0 ? observed : facts;
  return {
    day,
    state: observed.length > 0 ? 'some' : facts.length > 0 ? 'planned' : 'none',
    refs: shown.map(fact => fact.ref),
  };
}

// ============================================================================
// The account
// ============================================================================

/**
 * The second sentence, where there is one: what makes the light say what it
 * says when that is not simply the notes, else what is due, else what is
 * planned.
 */
function nextSentence(
  moment: Moment,
  area: Area,
  state: LightState,
  due: readonly Commitment[],
  plans: readonly DatedFact[]
): string | undefined {
  const { stance, reports } = standingStance(moment, area);
  const said = (state === 'attention' && stance === 'need') || (state === 'enough' && stance === 'settled');
  if (said) return stanceSentence(moment, reports[0]);
  if (state === 'enough' && area === 'work' && morningCoverage(moment).covered) return 'The work morning is covered today.';
  return due.length > 0 ? dueSentence(moment, due) : planSentence(moment, plans);
}

function stanceSentence(moment: Moment, report: DatedReport): string | undefined {
  if (report.stance === undefined) return undefined;
  return `${STANCE_WORDS[report.stance]} ${report.day === moment.today ? 'today' : `on ${dayLabel(report.day)}`}.`;
}

function notedSentence(facts: readonly DatedFact[]): string {
  const count = facts.length;
  if (count === 0) return 'Nothing noted this week.';
  const days = new Set(facts.map(fact => fact.day)).size;
  const guessed = estimatedClause(count, facts.filter(fact => fact.kind === 'estimated').length);
  if (count === 1) return `Noted once this week${guessed}.`;
  const times = count === 2 ? 'twice' : `${count} times`;
  if (days === 1) return `Noted ${times} this week, on one day${guessed}.`;
  return count === days ? `Noted on ${days} days this week${guessed}.` : `Noted ${times} on ${days} days this week${guessed}.`;
}

/** How much of what was noted is somebody's figure rather than a plain fact. */
function estimatedClause(count: number, estimated: number): string {
  if (estimated === 0) return '';
  if (count === 1) return ', as an estimate';
  return estimated === count ? ', all of it estimated' : `, ${estimated} of them estimated`;
}

function dueSentence(moment: Moment, due: readonly Commitment[]): string {
  const [first] = due;
  if (due.length > 1) return `${due.length} open items are due today or before.`;
  const when = midSentence(dueLabel(moment, first) ?? '');
  return isPast(moment, first) ? `${titleOf(first)} ${when} and is still open.` : `${titleOf(first)} is ${when}.`;
}

function planSentence(moment: Moment, plans: readonly DatedFact[]): string | undefined {
  if (plans.length === 0) return undefined;
  if (plans.length > 1) return `${plans.length} things are planned today, not confirmed.`;
  const [plan] = plans;
  const verb = plan.observedAt > moment.nowMs ? 'is' : 'was';
  return `${fromFact(moment, plan).label} ${verb} planned for ${clockLabel(plan.observedAt, moment.zone)}, not confirmed.`;
}

// ============================================================================
// The owner's own words
// ============================================================================

/**
 * The one thing the owner has said that speaks to this area now: a context in
 * force that names it, then a goal, then a context that covers the whole day.
 * A limit is quoted like any other goal, after them, and nothing is said about
 * where the week stands against it.
 */
function directionFor(moment: Moment, area: Area): LightDetail['direction'] {
  const naming = moment.contexts.find(active => active.context.areas.includes(area) && headingOf(active.context) !== null);
  if (naming !== undefined) return { text: headingOf(naming.context) ?? '', contextId: naming.context.id };

  const [goal] = moment.profile.goals
    .filter(item => item.area === area && inForce(item, moment.today))
    .sort((a, b) => GOAL_ORDER[a.kind] - GOAL_ORDER[b.kind] || compareGoals(a, b));
  if (goal !== undefined) return { text: goal.text.trim(), goalId: goal.id };

  const whole = moment.contexts.find(active => active.context.areas.length === 0 && headingOf(active.context) !== null);
  return whole === undefined ? undefined : { text: headingOf(whole.context) ?? '', contextId: whole.context.id };
}

const GOAL_ORDER: Readonly<Record<Goal['kind'], number>> = { commitment: 0, wish: 1, limit: 2 };

/** What they wrote that is not a habit, in the order it was written. Nothing is counted for it and nothing is said about it. */
function sentencesOf(moment: Moment, area: Area): { goalId: string; text: string }[] {
  return moment.profile.goals
    .filter(goal => goal.area === area && inForce(goal, moment.today) && !isHabit(goal))
    .sort((a, b) => newestFirst(b.provenance.atMs, a.provenance.atMs) || compareCodeUnits(a.id, b.id))
    .map(goal => ({ goalId: goal.id, text: goal.text.trim() }));
}

/** The area's intention for the local year it is now. */
function intentionFor(moment: Moment, area: Area): LightDetail['intention'] {
  const year = yearOf(moment.today);
  const [goal] = moment.profile.goals
    .filter(item => item.area === area && item.intentionYear === year && inForce(item, moment.today))
    .sort(compareGoals);
  return goal === undefined ? undefined : { text: goal.text.trim(), year, goalId: goal.id };
}
