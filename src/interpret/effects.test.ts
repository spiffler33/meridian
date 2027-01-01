/**
 * From what a note says to what it changes.
 *
 * Every test starts from one set of records and one owner, so that whatever is
 * different in the answer came from the words.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import type { Goal } from '../direction/types';
import { dayAfter } from './days';
import { daysAskedAbout, isEmpty, isWelcome, planEffects } from './effects';
import type { Effects, EffectsInput, HabitEffect } from './effects';
import {
  asked,
  checkedByHand,
  did,
  didNot,
  DID_NEITHER,
  didNeither,
  each,
  FIVE_FACTS,
  fiveFacts,
  GOALS,
  goal,
  MONDAY,
  MORNING_PARTS,
  on,
  reply,
  SWAM_WALKED_MIGHT,
  swamWalkedMight,
  TODAY,
  TOMORROW,
  unstated,
  YESTERDAY,
} from './fixtures';
import type { ReadingOnWire } from './fixtures';
import { validateReply } from './validate';

const TUESDAY = '2027-01-12';

type Around = Partial<Pick<EffectsInput, 'standing' | 'covered' | 'commitments'>> & { goals?: readonly Goal[] };

function effectsOf(text: string, said: Partial<ReadingOnWire>, { goals, ...around }: Around = {}): Effects {
  const { request, goals: heard } = asked(text, goals);
  const answer = validateReply(reply(request, said), request, request.revision);
  if (!answer.ok) throw new Error(`the whole reply was refused: ${answer.why}`);
  return planEffects({
    interpretation: answer.interpretation,
    refused: answer.refused,
    goals: heard,
    parts: request.morning,
    standing: [],
    covered: [],
    commitments: [],
    ...around,
  });
}

/** A receipt as somebody would read it out. */
const told = (effects: readonly HabitEffect[]) => effects.map(({ title, state, days }) => [title, state, ...days]);

describe('two notes from one starting screen', () => {
  it('"I swam yesterday, walked today and might swim tomorrow" checks off two days, and not tomorrow', () => {
    const effects = effectsOf(SWAM_WALKED_MIGHT, swamWalkedMight);
    expect(told(effects.recorded)).toEqual([
      ['Swim', 'done', YESTERDAY],
      ['Walk', 'done', TODAY],
    ]);
    expect(effects.recorded.flatMap((one) => one.facts).every((fact) => fact.day < TOMORROW)).toBe(true);
    expect(effects.asides).toEqual([{ kind: 'plan', title: 'Swim', when: { extent: 'day', day: TOMORROW } }]);
    expect(effects.offered).toEqual([]);
    expect(effects.question).toBeNull();
    expect(effects.proposals).toEqual([]);
  });

  it('"I did neither today" says both were not done, and suggests nothing', () => {
    const effects = effectsOf(DID_NEITHER, didNeither);
    expect(told(effects.recorded)).toEqual([
      ['Swim', 'missed', TODAY],
      ['Walk', 'missed', TODAY],
    ]);
    expect(effects.recorded.some(isWelcome)).toBe(false);
    expect({ ...effects, recorded: [] }).toEqual({ recorded: [], offered: [], question: null, proposals: [], asides: [] });
  });

  it('and a note about neither changes nothing', () => {
    expect(isEmpty(effectsOf('the kettle is on', {}))).toBe(true);
  });
});

describe('five facts in one breath', () => {
  it('update several records, and leave the one that is not a habit to the owner', () => {
    const effects = effectsOf(FIVE_FACTS, fiveFacts);
    expect(told(effects.recorded)).toEqual([
      ['Sleep', 'done', TODAY],
      ['Rowing', 'done', TODAY],
      ['Breakfast', 'done', TODAY],
      ['Sweets', 'missed', MONDAY, TUESDAY, YESTERDAY, TODAY],
    ]);
    expect(effects.recorded[0].facts).toEqual([
      { goalId: 'sleep', day: TODAY, state: 'done', amount: { value: 7.5, unit: 'hours', quality: 'stated', total: true }, wording: 'Seven and a half hours asleep' },
    ]);
    expect(effects.recorded.every(isWelcome)).toBe(true);
    expect(effects.proposals).toEqual([
      { kind: 'morning', id: `morning:${TODAY}`, day: TODAY, parts: [], whole: true, wording: 'the whole boatyard morning cleared by lunch' },
    ]);
    expect(effects.question).toBeNull();
    expect(effects.asides).toEqual([]);
  });
});

describe('what the owner lets notes do', () => {
  const set = (pulse: 'off' | 'ask' | 'direct') =>
    GOALS.map((one) => (one.id === 'swim' ? { ...one, sources: { manual: true, pulse } } : one));
  const swam = { observations: [did('swim', on(TODAY), 'swam')] };

  it('checks it off, offers to, or has never heard of it', () => {
    expect(told(effectsOf('swam', swam, { goals: set('direct') }).recorded)).toEqual([['Swim', 'done', TODAY]]);
    const offered = effectsOf('swam', swam, { goals: set('ask') });
    expect(offered.recorded).toEqual([]);
    expect(told(offered.offered)).toEqual([['Swim', 'done', TODAY]]);
    // The goal was never sent, so an answer naming it is one that was made up.
    const off = effectsOf('swam', swam, { goals: set('off') });
    expect(off.asides).toEqual([{ kind: 'unusable', contradicted: false }]);
    expect({ ...off, asides: [] }).toEqual({ recorded: [], offered: [], question: null, proposals: [], asides: [] });
  });

  it('asks unless told otherwise', () => {
    const plain = [goal({ id: 'swim', name: 'Swim', cadence: { count: 3, per: 'week' } })];
    expect(told(effectsOf('swam', swam, { goals: plain }).offered)).toEqual([['Swim', 'done', TODAY]]);
  });
});

describe('a mention', () => {
  it('of somebody is not time spent with them, whatever the owner opted into', () => {
    const goals = GOALS.map((one) => ({ ...one, sources: { manual: true, pulse: 'direct' as const } }));
    for (const state of ['done', 'not-done']) {
      const effects = effectsOf('Priya’s ferry is late again', { observations: [did('supper', on(TODAY), 'Priya', { basis: 'mentioned', state })] }, { goals });
      expect(isEmpty(effects)).toBe(true);
    }
  });
});

describe('a day', () => {
  it('nobody named is not filled in', () => {
    const effects = effectsOf('been swimming a lot lately', { observations: [did('swim', unstated, 'swimming a lot lately')] });
    expect(effects.recorded).toEqual([]);
    expect(effects.offered).toEqual([]);
    expect(effects.question).toBeNull();
    expect(effects.asides).toEqual([{ kind: 'no-day', title: 'Swim' }]);
  });

  it('inside a stretch is filled in one fact at a time, and only inside it', () => {
    const [{ facts }] = effectsOf('swam every day since Tuesday', { observations: [did('swim', each(TUESDAY, TODAY), 'every day since Tuesday')] }).recorded;
    expect(facts.map((fact) => fact.day)).toEqual([TUESDAY, YESTERDAY, TODAY]);
  });

  it('on which it was not asked for is not a miss', () => {
    const dayOff = { goalId: 'swim', day: { day: TODAY, status: 'excused' as const, times: 0, sources: [], checkedByHand: false } };
    expect(isEmpty(effectsOf('no swim today', { observations: [didNot('swim', on(TODAY), 'no swim today')] }, { standing: [dayOff] }))).toBe(true);
    // Having gone anyway is worth recording.
    expect(told(effectsOf('swam', { observations: [did('swim', on(TODAY), 'swam')] }, { standing: [dayOff] }).recorded)).toEqual([['Swim', 'done', TODAY]]);
  });
});

describe('two accounts of one day in one note', () => {
  it('are one fact, with sessions added up and the day on one line', () => {
    const { recorded } = effectsOf('rowed before work, rowed after', {
      observations: [did('row', on(TODAY), 'rowed before work', { times: 1 }), did('row', on(TODAY), 'rowed after', { times: 1 })],
    });
    expect(recorded).toHaveLength(1);
    expect(recorded[0].facts).toEqual([{ goalId: 'row', day: TODAY, state: 'done', times: 2, wording: 'rowed before work · rowed after' }]);
  });

  it('add parts of an amount, as firm as the softer one, and never add to a total', () => {
    const slept = (value: number, quality: string, total: boolean, wording: string) =>
      did('sleep', on(TODAY), wording, { amount: { value, unit: 'hours', quality, total } });
    const amount = (...observations: unknown[]) => effectsOf('slept', { observations }).recorded[0].facts[0].amount;
    expect(amount(slept(6, 'stated', false, 'six'), slept(1, 'estimated', false, 'and a nap'))).toEqual({ value: 7, unit: 'hours', quality: 'estimated' });
    expect(amount(slept(6, 'stated', false, 'six'), slept(1, 'corrected', false, 'and a nap'))).toEqual({ value: 7, unit: 'hours', quality: 'corrected' });
    expect(amount(slept(6, 'stated', false, 'six'), slept(9, 'stated', true, 'nine in all'))).toEqual({ value: 9, unit: 'hours', quality: 'stated', total: true });
    expect(amount(slept(9, 'stated', true, 'nine in all'), slept(6, 'stated', false, 'six'))).toEqual({ value: 9, unit: 'hours', quality: 'stated', total: true });
  });
});

describe('a day already checked off', () => {
  const standing = [checkedByHand('swim', TODAY)];

  it('is recorded beside the tap and said to be counted once', () => {
    const { recorded } = effectsOf('swam', { observations: [did('swim', on(TODAY), 'swam')] }, { standing });
    expect(recorded).toHaveLength(1);
    expect(recorded[0].already).toBe(true);
    expect(recorded[0].facts).toHaveLength(1);
  });

  it('is not offered again for a habit that has to be asked about', () => {
    const effects = effectsOf('supper at the long table', { observations: [did('supper', on(TODAY), 'supper')] }, { standing: [checkedByHand('supper', TODAY)] });
    expect(effects.offered).toEqual([]);
    expect(effects.asides).toEqual([{ kind: 'already', title: 'Supper together', days: [TODAY] }]);
  });

  it('by this same note is no objection to it', () => {
    const own = checkedByHand('swim', TODAY);
    own.day.checkedByHand = false;
    own.day.sources = [{ source: 'pulse', observationId: `p:note-1:swim:${TODAY}`, sourceRef: 'pulse:note-1', label: 'From a note', atMs: 1 }];
    const effects = effectsOf('no swim', { observations: [didNot('swim', on(TODAY), 'no swim')] }, { standing: [own] });
    expect(effects.question).toBeNull();
    expect(told(effects.recorded)).toEqual([['Swim', 'missed', TODAY]]);
  });
});

describe('a "did not" against a "did"', () => {
  it('asks, and leaves the day alone until it is answered', () => {
    const effects = effectsOf('no swim today', { observations: [didNot('swim', on(TODAY), 'no swim today')] }, { standing: [checkedByHand('swim', TODAY)] });
    expect(effects.recorded).toEqual([]);
    expect(effects.question).toMatchObject({
      kind: 'contradiction',
      claims: [{ goalId: 'swim', state: 'missed', days: [TODAY] }],
      against: [{ goalId: 'swim', day: TODAY, source: { observationId: `m:swim:${TODAY}`, source: 'manual' } }],
    });
  });

  it('asks only about the day in dispute, and records the rest of the stretch', () => {
    const effects = effectsOf('no sweets this week', fiveFactsSweets, { standing: [checkedByHand('sweets', TUESDAY)] });
    expect(told(effects.recorded)).toEqual([['Sweets', 'missed', MONDAY, YESTERDAY, TODAY]]);
    expect(effects.question).toMatchObject({ kind: 'contradiction', claims: [{ days: [TUESDAY] }] });
  });

  it('is one question however many habits it is about', () => {
    const effects = effectsOf(DID_NEITHER, didNeither, { standing: [checkedByHand('swim', TODAY), checkedByHand('walk', TODAY)] });
    expect(effects.recorded).toEqual([]);
    expect(effects.question).toMatchObject({ kind: 'contradiction', claims: [{ goalId: 'swim' }, { goalId: 'walk' }], wording: 'did neither today' });
    expect(effects.asides).toEqual([]);
  });

  it('the other way round needs no question: saying it was done takes nothing away', () => {
    const missed = { goalId: 'swim', day: { day: TODAY, status: 'missed' as const, times: 0, sources: [], checkedByHand: false } };
    const effects = effectsOf('swam after all', { observations: [did('swim', on(TODAY), 'swam after all')] }, { standing: [missed] });
    expect(effects.question).toBeNull();
    expect(told(effects.recorded)).toEqual([['Swim', 'done', TODAY]]);
  });
});

const fiveFactsSweets = { observations: [didNot('sweets', each(MONDAY, TODAY), 'no sweets this week')] };

describe('the one question', () => {
  const which = (goalId: string, others: string[], wording: string) => did(goalId, on(TODAY), wording, { alsoPossible: others });
  const implied = (goalId: string, wording: string, over: Parameters<typeof did>[3] = {}) => did(goalId, on(TODAY), wording, { basis: 'implied', ...over });

  it('is a yes or no for something likely and not said, even where habits are checked off directly', () => {
    const effects = effectsOf('arms like rope', { observations: [implied('row', 'arms like rope')] });
    expect(effects.recorded).toEqual([]);
    expect(effects.question).toMatchObject({ kind: 'which', choices: [{ goalId: 'row', days: [TODAY] }], wording: 'arms like rope' });
  });

  it('is a choice where two habits could claim the same words', () => {
    const effects = effectsOf('got some exercise', { observations: [which('walk', ['swim', 'row'], 'got some exercise')] });
    expect(effects.question).toMatchObject({ kind: 'which', choices: [{ goalId: 'walk' }, { goalId: 'swim' }, { goalId: 'row' }] });
  });

  it('is never two: a contradiction first, then a choice, then a yes or no, and the rest is said plainly', () => {
    const observations = [implied('sleep', 'feel rested'), which('swim', ['row'], 'out on the water'), didNot('walk', on(TODAY), 'no walk')];
    const standing = [checkedByHand('walk', TODAY)];
    expect(effectsOf('a day', { observations }, { standing })).toMatchObject({
      question: { kind: 'contradiction' },
      asides: [
        { kind: 'unsure', wording: 'out on the water' },
        { kind: 'unsure', wording: 'feel rested' },
      ],
    });
    expect(effectsOf('a day', { observations: observations.slice(0, 2) })).toMatchObject({
      question: { kind: 'which', wording: 'out on the water' },
      asides: [{ kind: 'unsure', wording: 'feel rested' }],
    });
  });

  it('is not asked about something the note says outright elsewhere, or that is already checked off', () => {
    const effects = effectsOf('rowed, arms like rope', { observations: [did('row', on(TODAY), 'rowed'), implied('row', 'arms like rope')] });
    expect(effects.question).toBeNull();
    expect(effects.recorded).toHaveLength(1);
    expect(isEmpty(effectsOf('arms like rope', { observations: [implied('row', 'arms like rope')] }, { standing: [checkedByHand('row', TODAY)] }))).toBe(true);
  });

  it('is still asked of a day that is checked off when there is another figure in it, sure of its habit or not', () => {
    const six = { amount: { value: 6, unit: 'hours', quality: 'corrected', total: true } };
    const held = (value: number): EffectsInput['standing'] => {
      const { goalId, day } = checkedByHand('sleep', TODAY);
      return [{ goalId, day: { ...day, amount: { value, unit: 'hours', quality: 'stated' } } }];
    };
    const unsure = { observations: [implied('sleep', 'it was six', six)] };
    expect(effectsOf('it was six', unsure, { standing: held(9) }).question).toMatchObject({ kind: 'which', choices: [{ goalId: 'sleep', facts: [six] }] });
    expect(isEmpty(effectsOf('it was six', unsure, { standing: held(6) }))).toBe(true);

    const goals = GOALS.map((one) => (one.id === 'sleep' ? { ...one, sources: { manual: true, pulse: 'ask' as const } } : one));
    const sure = { observations: [did('sleep', on(TODAY), 'slept six', six)] };
    expect(effectsOf('slept six', sure, { goals, standing: held(9) }).offered).toMatchObject([{ goalId: 'sleep', facts: [six] }]);
    expect(effectsOf('slept six', sure, { goals, standing: held(6) })).toMatchObject({ offered: [], asides: [{ kind: 'already' }] });
  });

  it('is not whether something was missed, when nobody said so', () => {
    const likely = (goalId: string) => didNot(goalId, on(TODAY), 'stayed in bed', { basis: 'implied' });
    expect(isEmpty(effectsOf('stayed in bed', { observations: [likely('swim')] }))).toBe(true);
    // For a ceiling it is a clear day, which is worth a yes or no.
    expect(effectsOf('stayed in bed', { observations: [likely('sweets')] }).question).toMatchObject({ kind: 'which', choices: [{ goalId: 'sweets', state: 'missed' }] });
  });

  it('keeps an amount only for the habit that is counted in it', () => {
    const effects = effectsOf('a good six of it', {
      observations: [which('sleep', ['row'], 'a good six of it')].map((one) => ({ ...one, amount: { value: 6, unit: 'hours', quality: 'stated', total: true } })),
    });
    const [sleep, row] = effects.question?.kind === 'which' ? effects.question.choices : [];
    expect(sleep.facts[0].amount).toMatchObject({ value: 6, unit: 'hours' });
    expect(row.facts[0].amount).toBeUndefined();
  });

  it('never offers a goal notes may not touch', () => {
    const goals = GOALS.map((one) => (one.id === 'row' ? { ...one, sources: { manual: true, pulse: 'off' as const } } : one));
    const { request } = asked('out on the water', goals);
    expect(request.goals.some((one) => one.id === 'row')).toBe(false);
  });
});

describe('what is not a habit check', () => {
  it('a morning is offered whole when every part of it is accounted for, and by its parts when not', () => {
    const morning = (partIds: string[], covered: EffectsInput['covered'] = []) =>
      effectsOf('the morning', { morning: [{ partIds, day: TODAY, wording: 'done' }] }, { covered }).proposals;
    expect(morning(['orders', 'yard'])).toMatchObject([{ kind: 'morning', whole: false, parts: [{ id: 'orders' }, { id: 'yard' }] }]);
    expect(morning(['orders', 'yard', 'plank'])).toMatchObject([{ whole: true }]);
    expect(morning(['yard', 'plank'], [{ day: TODAY, part: 'orders' }])).toMatchObject([{ whole: true, parts: [{ id: 'yard' }, { id: 'plank' }] }]);
    expect(morning(['orders', 'yard'], [{ day: TODAY, part: 'orders' }])).toMatchObject([{ whole: false, parts: [{ id: 'yard' }] }]);
    // Another day's morning is another morning.
    expect(morning(['orders'], [{ day: YESTERDAY, part: 'all' }])).toHaveLength(1);
  });

  it('a morning already covered is not offered again', () => {
    const offered = (partIds: string[], covered: EffectsInput['covered']) =>
      effectsOf('the morning', { morning: [{ partIds, day: TODAY, wording: 'done' }] }, { covered }).proposals;
    expect(offered(['all'], [{ day: TODAY, part: 'all' }])).toEqual([]);
    expect(offered(['orders'], [{ day: TODAY, part: 'orders' }])).toEqual([]);
    expect(offered(['all'], MORNING_PARTS.map(({ id }) => ({ day: TODAY, part: id })))).toEqual([]);
  });

  it('two sentences about one morning are one offer', () => {
    const { proposals } = effectsOf('the morning', {
      morning: [
        { partIds: ['orders'], day: TODAY, wording: 'orders are answered' },
        { partIds: ['yard'], day: TODAY, wording: 'yard is open' },
      ],
    });
    expect(proposals).toMatchObject([{ parts: [{ id: 'orders' }, { id: 'yard' }], wording: 'orders are answered · yard is open' }]);
  });

  it('a stretch of days and something undertaken are only ever proposed', () => {
    const effects = effectsOf(
      'visitors until Monday, signed off the survey, and I owe the oar back',
      {
        contexts: [{ label: 'Visitors', from: TODAY, to: dayAfter(TODAY, 4), areas: ['family'], effect: 'protect', wording: 'visitors until Monday' }],
        commitments: [
          { change: 'finished', title: 'the survey', dueDay: null, dueTime: null, wording: 'signed off the survey' },
          { change: 'new', title: 'Return the oar', dueDay: null, dueTime: null, wording: 'owe the oar back' },
        ],
      },
      { commitments: [{ ref: 'tower:survey', title: 'Harbour survey', movable: true }, { ref: 'exchange:paint', title: 'Order paint', movable: false }] }
    );
    expect(effects.recorded).toEqual([]);
    expect(effects.proposals).toMatchObject([
      { kind: 'context', context: { label: 'Visitors' } },
      { kind: 'commitment', commitment: { change: 'finished' }, choices: [{ ref: 'tower:survey' }, { ref: 'exchange:paint' }] },
      { kind: 'commitment', commitment: { change: 'new' }, choices: [] },
    ]);
  });

  it('something can only be moved where its day is the owner’s to change', () => {
    const moved = { commitments: [{ change: 'moved', title: 'the survey', dueDay: TOMORROW, dueTime: null, wording: 'the survey is tomorrow now' }] };
    const open = [{ ref: 'tower:survey', title: 'Harbour survey', movable: true }, { ref: 'exchange:paint', title: 'Order paint', movable: false }];
    expect(effectsOf('moved', moved, { commitments: open }).proposals).toMatchObject([{ choices: [{ ref: 'tower:survey' }] }]);
    expect(isEmpty(effectsOf('moved', moved, { commitments: open.slice(1) }))).toBe(true);
  });

  it('something finished or moved is nothing when nothing is open', () => {
    const effects = effectsOf('signed it off', {
      commitments: [
        { change: 'finished', title: 'it', dueDay: null, dueTime: null, wording: 'signed it off' },
        { change: 'moved', title: 'it', dueDay: TOMORROW, dueTime: null, wording: 'moved to tomorrow' },
      ],
    });
    expect(isEmpty(effects)).toBe(true);
  });
});

describe('an answer that could only be partly used', () => {
  it('says so, and whether the note seemed to contradict itself', () => {
    const swam = did('swim', on(TODAY), 'swam');
    expect(effectsOf('x', { observations: [swam, did('walk', on(TOMORROW), 'walked')] })).toMatchObject({
      recorded: [{ goalId: 'swim' }],
      asides: [{ kind: 'unusable', contradicted: false }],
    });
    expect(effectsOf('x', { observations: [swam, didNot('swim', on(TODAY), 'did not')] })).toMatchObject({
      recorded: [],
      asides: [{ kind: 'unusable', contradicted: true }],
    });
  });
});

describe('the plan itself', () => {
  it('is the same answer for the same note over the same records', () => {
    expect(effectsOf(FIVE_FACTS, fiveFacts)).toEqual(effectsOf(FIVE_FACTS, fiveFacts));
  });

  it('gives every line a name of its own', () => {
    const { recorded } = effectsOf('x', {
      observations: [did('swim', on(TODAY), 'a'), did('swim', on(MONDAY), 'b'), did('walk', each(MONDAY, TODAY), 'c')],
    });
    expect(new Set(recorded.map((one) => one.id)).size).toBe(3);
  });

  it('knows beforehand every day it will want to look at', () => {
    const { request } = asked('x');
    const answer = validateReply(
      reply(request, {
        observations: [
          did('swim', on(TODAY), 'a', { alsoPossible: ['row'] }),
          did('walk', each(YESTERDAY, TODAY), 'b'),
          did('walk', on(TODAY), 'again'),
          did('supper', on(TODAY), 'Priya', { basis: 'mentioned' }),
          did('knots', unstated, 'lately'),
        ],
      }),
      request,
      request.revision
    );
    if (!answer.ok) throw new Error(answer.why);
    expect(daysAskedAbout(answer.interpretation)).toEqual([
      { goalId: 'swim', day: TODAY },
      { goalId: 'row', day: TODAY },
      { goalId: 'walk', day: YESTERDAY },
      { goalId: 'walk', day: TODAY },
    ]);
  });
});
