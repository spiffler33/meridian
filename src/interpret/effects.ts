/**
 * What a note that has been read should change, and what it should only offer.
 *
 * One checked interpretation goes in, beside what is already recorded and what
 * the owner lets notes do for each goal. Out comes everything the sheet can
 * show, sorted by how much say the owner gets:
 *
 *   recorded   checked off without another tap, because the words are clear and
 *              the owner opted this habit in. A receipt, each with an undo.
 *   offered    just as clear, for a habit that is not opted in: one tap.
 *   question   the one thing worth asking. Never two.
 *   proposals  anything that is not a habit check — the morning, a stretch of
 *              days, something undertaken. Always the owner's own tap.
 *   asides     understood, and deliberately not recorded.
 *
 * What it will not do is the point of it:
 *
 *   - **A plan is not a fact.** An intention is never a check, on any day.
 *   - **A mention is not evidence.** A person or a thing that is only named
 *     changes nothing and asks nothing.
 *   - **A "did not" never quietly undoes a "did".** Where something else has
 *     already confirmed the day, both are the owner's word, and the owner says
 *     which.
 *   - **A day nobody named is not filled in.**
 *
 * It writes nothing. `facts` is what a caller hands to the port that does, and
 * a fact already confirmed by hand is still in it: the note is a second source
 * for one counted day, and stands by itself if the first is taken back.
 */

import type { HabitDay, HabitSourceNote } from '../direction/habitTypes';
import type { Area } from '../direction/types';
import type { NoteFact } from '../now/habitPorts';
import { WHOLE_MORNING } from './contract';
import type { Counted, Interpretation, RequestPart, SaidCommitment, SaidContext, SaidObservation, When } from './contract';
import type { HeardGoal } from './request';
import { daysOf } from './validate';
import type { Refused } from './validate';

// ============================================================================
// What goes in
// ============================================================================

/** What already stands for one goal on one day. A day left out is one nothing is recorded on. */
export type Standing = { goalId: string; day: HabitDay };

/** Something the owner has undertaken to do, and could be talking about. `movable` when its day is theirs to change here. */
export type OpenCommitment = { ref: string; title: string; movable: boolean };

export type EffectsInput = {
  interpretation: Interpretation;
  /** What came back and could not be used. */
  refused: readonly Refused[];
  goals: readonly HeardGoal[];
  standing: readonly Standing[];
  /** The parts of a work morning there are, and what has been said of them already. */
  parts: readonly RequestPart[];
  covered: readonly { day: string; part: string }[];
  /** What is still open, likeliest first. */
  commitments: readonly OpenCommitment[];
};

// ============================================================================
// What comes out
// ============================================================================

/** One line of a receipt: one habit, on the days one statement gave it. */
export type HabitEffect = {
  /** Its own within one reading. */
  id: string;
  goalId: string;
  area: Area;
  title: string;
  counted: Counted;
  /** As the facts say it. For a ceiling, `missed` is a clear day. */
  state: NoteFact['state'];
  /** In order, each once. */
  days: string[];
  facts: NoteFact[];
  /** Something else had confirmed every one of these days. They are still counted once. */
  already: boolean;
  wording: string;
};

/** An assertion that stands against a "did not". */
export type Objection = { goalId: string; day: string; source: HabitSourceNote };

export type Question =
  /** Which habit this was, or whether it was one at all. One choice is a yes or no. */
  | { kind: 'which'; choices: HabitEffect[]; wording: string }
  /** The note says these did not happen, and they are already checked off. */
  | { kind: 'contradiction'; claims: HabitEffect[]; against: Objection[]; wording: string };

export type Proposal =
  | { kind: 'morning'; id: string; day: string; parts: RequestPart[]; whole: boolean; wording: string }
  | { kind: 'context'; id: string; context: SaidContext }
  /** `choices` is which of the open ones it could be. Empty for something new. */
  | { kind: 'commitment'; id: string; commitment: SaidCommitment; choices: OpenCommitment[] };

export type Aside =
  /** Said to be coming. Nothing was checked off for it. */
  | { kind: 'plan'; title: string; when: When }
  /** It happened, and no day was said. */
  | { kind: 'no-day'; title: string }
  /** Already checked off, so there was nothing to offer. */
  | { kind: 'already'; title: string; days: string[] }
  /** Not clear enough to record, and one question is enough. */
  | { kind: 'unsure'; wording: string }
  /** Came back in a state that could not be used. */
  | { kind: 'unusable'; contradicted: boolean };

export type Effects = {
  recorded: HabitEffect[];
  offered: HabitEffect[];
  question: Question | null;
  proposals: Proposal[];
  asides: Aside[];
};

/** Nothing in the note was about anything kept here. A complete answer, and an ordinary one. */
export function isEmpty({ recorded, offered, question, proposals, asides }: Effects): boolean {
  return recorded.length + offered.length + proposals.length + asides.length === 0 && question === null;
}

/**
 * Whether this line is one the lake has its ring for: something done, or a
 * ceiling's clear day. Never a miss, and never an allowance being used up.
 */
export function isWelcome({ counted, state }: Pick<HabitEffect, 'counted' | 'state'>): boolean {
  return state === (counted === 'ceiling' ? 'missed' : 'done');
}

/** Every goal and day the interpretation puts something on, so that what stands there can be looked up first. */
export function daysAskedAbout({ observations }: Interpretation): { goalId: string; day: string }[] {
  const asked = new Map<string, { goalId: string; day: string }>();
  for (const said of observations) {
    for (const goalId of [said.goalId, ...said.alsoPossible]) {
      for (const day of daysOf(said)) asked.set(keyOf(goalId, day), { goalId, day });
    }
  }
  return [...asked.values()];
}

// ============================================================================
// Facts
// ============================================================================

const keyOf = (goalId: string, day: string): string => `${goalId} ${day}`;

/** Two accounts of one day in one note, as the one fact a note can hold about it. */
function together(a: NoteFact, b: NoteFact): NoteFact {
  const both: NoteFact = { goalId: a.goalId, day: a.day, state: a.state };
  const times = a.times !== undefined && b.times !== undefined ? a.times + b.times : (a.times ?? b.times);
  if (times !== undefined) both.times = times;
  const amount = togetherAmount(a.amount, b.amount);
  if (amount !== undefined) both.amount = amount;
  const wording = a.wording === b.wording ? a.wording : [a.wording, b.wording].filter((said) => said !== undefined).join(' · ');
  if (wording !== undefined) both.wording = wording;
  return both;
}

type Amount = NonNullable<NoteFact['amount']>;

/** A day's total already holds its parts. Parts are added up, and a sum is only as firm as its softest part. */
function togetherAmount(a: Amount | undefined, b: Amount | undefined): Amount | undefined {
  if (a === undefined || b === undefined) return a ?? b;
  if (a.total === true) return a;
  if (b.total === true) return b;
  const qualities = [a.quality, b.quality];
  const quality = qualities.includes('estimated') ? 'estimated' : qualities.includes('corrected') ? 'corrected' : 'stated';
  return { value: a.value + b.value, unit: a.unit, quality };
}

/** What one statement says of one goal on one day. An amount only in that goal's own unit: a second choice may be counted in another. */
function factOf(said: SaidObservation, goal: HeardGoal, day: string): NoteFact {
  const fact: NoteFact = { goalId: goal.id, day, state: said.state === 'done' ? 'done' : 'missed', wording: said.wording };
  if (said.times !== null) fact.times = said.times;
  if (said.amount !== null && said.amount.unit === goal.unit) {
    const { value, unit, quality, total } = said.amount;
    fact.amount = total ? { value, unit, quality, total } : { value, unit, quality };
  }
  return fact;
}

// ============================================================================
// The plan
// ============================================================================

/**
 * Everything one note should change or offer. The same note over the same
 * records always gives the same answer, in the order it was said.
 */
export function planEffects(input: EffectsInput): Effects {
  const { interpretation } = input;
  const own = `pulse:${interpretation.noteId}`;
  const goals = new Map(input.goals.filter((goal) => goal.pulse !== 'off').map((goal) => [goal.id, goal]));
  const standing = new Map(input.standing.map(({ goalId, day }) => [keyOf(goalId, day.day), day]));

  /** What confirms this day besides this very note. */
  const confirmedBy = (goalId: string, day: string): HabitSourceNote[] => {
    const known = standing.get(keyOf(goalId, day));
    return known?.status === 'confirmed' ? known.sources.filter((source) => source.sourceRef !== own) : [];
  };
  /** A day it was not asked for. Saying it was not done then says nothing. */
  const isDayOff = (goalId: string, day: string): boolean => standing.get(keyOf(goalId, day))?.status === 'excused';

  /** A figure the day does not have yet. A day that is checked off can still have the wrong one. */
  const bringsFigure = ({ amount }: SaidObservation, goal: HeardGoal, day: string): boolean =>
    amount !== null && amount.unit === goal.unit && standing.get(keyOf(goal.id, day))?.amount?.value !== amount.value;

  const effectOf = (said: SaidObservation, goal: HeardGoal, days: readonly string[]): HabitEffect => ({
    id: `habit:${goal.id}:${days[0]}`,
    goalId: goal.id,
    area: goal.area,
    title: goal.title,
    counted: goal.counted,
    state: said.state === 'done' ? 'done' : 'missed',
    days: [...days],
    facts: days.map((day) => factOf(said, goal, day)),
    already: said.state === 'done' && days.every((day) => confirmedBy(goal.id, day).length > 0),
    wording: said.wording,
  });

  const effects: Effects = { recorded: [], offered: [], question: null, proposals: [], asides: [] };

  // ── What is clear ────────────────────────────────────────────────────────

  /** Where the fact for a goal and day already is, so that a second mention joins it. */
  const placed = new Map<string, HabitEffect>();
  const claims: HabitEffect[] = [];
  const against: Objection[] = [];
  const unclear: SaidObservation[] = [];

  for (const said of interpretation.observations) {
    const goal = goals.get(said.goalId);
    if (said.basis === 'mentioned') continue;
    if (said.basis === 'implied' || said.alsoPossible.length > 0) {
      unclear.push(said);
      continue;
    }
    // Not one of the goals a note may change. Nothing is said about it either.
    if (goal === undefined) continue;
    if (said.when.extent === 'unstated') {
      effects.asides.push({ kind: 'no-day', title: goal.title });
      continue;
    }

    const days: string[] = [];
    const disputed: string[] = [];
    for (const day of daysOf(said)) {
      const earlier = placed.get(keyOf(goal.id, day));
      if (earlier !== undefined) {
        earlier.facts = earlier.facts.map((fact) => (fact.day === day ? together(fact, factOf(said, goal, day)) : fact));
      } else if (said.state === 'done') {
        days.push(day);
      } else if (!isDayOff(goal.id, day)) {
        const objections = confirmedBy(goal.id, day);
        for (const source of objections) against.push({ goalId: goal.id, day, source });
        (objections.length > 0 ? disputed : days).push(day);
      }
    }

    if (disputed.length > 0) {
      const claim = effectOf(said, goal, disputed);
      claims.push(claim);
      for (const day of disputed) placed.set(keyOf(goal.id, day), claim);
    }
    if (days.length === 0) continue;
    const effect = effectOf(said, goal, days);
    for (const day of days) placed.set(keyOf(goal.id, day), effect);
    if (goal.pulse === 'direct') effects.recorded.push(effect);
    else if (effect.already && !days.some((day) => bringsFigure(said, goal, day))) effects.asides.push({ kind: 'already', title: goal.title, days });
    else effects.offered.push(effect);
  }

  // ── What is not ──────────────────────────────────────────────────────────

  const questions: Question[] = [];
  if (claims.length > 0) {
    // One clause can deny two things at once. It is quoted once.
    const wording = [...new Set(claims.map((claim) => claim.wording))].join(' · ');
    questions.push({ kind: 'contradiction', claims, against, wording });
  }
  const doubts: Question[] = [];
  for (const said of unclear) {
    const choices: HabitEffect[] = [];
    for (const id of [said.goalId, ...said.alsoPossible]) {
      const goal = goals.get(id);
      if (goal === undefined) continue;
      // Nobody is asked to confirm a miss they did not mention.
      if (said.basis === 'implied' && said.state === 'not-done' && goal.counted !== 'ceiling') continue;
      // Only the days this could still add something to. One the note has
      // already spoken for, or that is checked off, is not worth a question,
      // unless there is a figure in it: "it was six, not nine" is about a day
      // that the nine had checked off.
      const open = daysOf(said).filter((day) => {
        if (placed.has(keyOf(id, day))) return false;
        return (confirmedBy(id, day).length === 0 || bringsFigure(said, goal, day)) && !(said.state === 'not-done' && isDayOff(id, day));
      });
      if (open.length > 0) choices.push(effectOf(said, goal, open));
    }
    if (choices.length > 0) doubts.push({ kind: 'which', choices, wording: said.wording });
  }
  // Something already on record comes first, then a choice the owner has to
  // make, then a plain yes or no. Within each, the order it was said.
  const [asked, ...unasked] = [
    ...questions,
    ...doubts.filter((doubt) => doubt.kind === 'which' && doubt.choices.length > 1),
    ...doubts.filter((doubt) => doubt.kind === 'which' && doubt.choices.length === 1),
  ];
  effects.question = asked ?? null;

  // ── What is not a habit ──────────────────────────────────────────────────

  effects.proposals.push(...morningsOf(input), ...contextsOf(interpretation), ...commitmentsOf(input));

  // ── What was understood and left alone ───────────────────────────────────

  for (const { goalId, when } of interpretation.intentions) {
    const goal = goalId === null ? undefined : goals.get(goalId);
    if (goal !== undefined) effects.asides.push({ kind: 'plan', title: goal.title, when });
  }
  for (const { wording } of unasked) effects.asides.push({ kind: 'unsure', wording });
  if (input.refused.length > 0) {
    effects.asides.push({ kind: 'unusable', contradicted: input.refused.some((one) => one.why === 'conflict') });
  }
  return effects;
}

/** One offer for each morning spoken of, for whatever of it was not already covered. */
function morningsOf({ interpretation, parts, covered }: EffectsInput): Proposal[] {
  const every = parts.filter((part) => part.id !== WHOLE_MORNING);
  const mornings = new Map<string, { said: Set<string>; wordings: string[] }>();
  for (const { day, partIds, wording } of interpretation.morning) {
    const morning = mornings.get(day) ?? { said: new Set<string>(), wordings: [] };
    for (const id of partIds) morning.said.add(id);
    if (!morning.wordings.includes(wording)) morning.wordings.push(wording);
    mornings.set(day, morning);
  }

  const proposals: Proposal[] = [];
  for (const [day, { said, wordings }] of mornings) {
    const known = new Set(covered.filter((one) => one.day === day).map((one) => one.part));
    if (known.has(WHOLE_MORNING)) continue;
    // Said part by part until nothing is left, it is the whole of it all the same.
    const whole = said.has(WHOLE_MORNING) || (every.length > 0 && every.every((part) => said.has(part.id) || known.has(part.id)));
    const fresh = every.filter((part) => said.has(part.id) && !known.has(part.id));
    if (!whole && fresh.length === 0) continue;
    // Every part had been reported one at a time. There is nothing left to cover.
    if (every.length > 0 && every.every((part) => known.has(part.id))) continue;
    proposals.push({ kind: 'morning', id: `morning:${day}`, day, parts: fresh, whole, wording: wordings.join(' · ') });
  }
  return proposals;
}

function contextsOf({ contexts }: Interpretation): Proposal[] {
  return contexts.map((context, at) => ({ kind: 'context', id: `context:${at}`, context }));
}

/** Something finished or moved is one of the open ones, and only the owner knows which. With none open there is nothing to ask about. */
function commitmentsOf({ interpretation, commitments }: EffectsInput): Proposal[] {
  const proposals: Proposal[] = [];
  interpretation.commitments.forEach((commitment, at) => {
    const { change } = commitment;
    const choices = change === 'new' ? [] : commitments.filter((open) => change === 'finished' || open.movable);
    if (change !== 'new' && choices.length === 0) return;
    proposals.push({ kind: 'commitment', id: `commitment:${at}`, commitment, choices });
  });
  return proposals;
}
