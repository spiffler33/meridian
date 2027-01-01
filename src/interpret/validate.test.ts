/**
 * What a provider may answer, and everything it may not.
 *
 * Each refusal is checked for its reason, and for costing nothing else: the
 * statements beside a bad one were said separately and still stand.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { MAX_DAYS_PER_NOTE, MAX_RANGE_DAYS, MAX_STATEMENTS, MAX_WORDING_CHARS, WHOLE_MORNING } from './contract';
import type { InterpretationRequest } from './contract';
import { dayAfter } from './days';
import {
  asked,
  did,
  didNot,
  DID_NEITHER,
  didNeither,
  each,
  FIVE_FACTS,
  fiveFacts,
  GOALS,
  MONDAY,
  on,
  reading,
  reply,
  SWAM_WALKED_MIGHT,
  swamWalkedMight,
  TODAY,
  TOMORROW,
  unstated,
  YESTERDAY,
} from './fixtures';
import type { ReadingOnWire } from './fixtures';
import type { Goal } from '../direction/types';
import { revisionOf } from './revision';
import { validateReply } from './validate';
import type { StatementRefusal, Validated } from './validate';

const WORDS = 'something was said';

const goalNamed = (id: string): Goal => ({ ...GOALS[0], id });

function request(text = WORDS): InterpretationRequest {
  return asked(text).request;
}

function check(over: Partial<ReadingOnWire>, text = WORDS): Validated {
  const about = request(text);
  return validateReply(reply(about, over), about, about.revision);
}

function accepted(over: Partial<ReadingOnWire>, text?: string) {
  const answer = check(over, text);
  if (!answer.ok) throw new Error(`the whole reply was refused: ${answer.why}`);
  return answer;
}

/** The reasons one observation was refused for, beside a good one that has to survive it. */
function whyNot(observation: unknown): StatementRefusal[] {
  const { interpretation, refused } = accepted({ observations: [observation, did('sleep', on(TODAY), 'slept')] });
  expect(interpretation.observations.map((one) => one.goalId)).toEqual(['sleep']);
  return refused.map((one) => one.why);
}

describe('a good answer', () => {
  it('carries several facts, a negation and a plan, each with its goal and its words', () => {
    const { interpretation, refused } = accepted(swamWalkedMight, SWAM_WALKED_MIGHT);
    expect(refused).toEqual([]);
    expect(interpretation).toEqual({
      noteId: 'note-1',
      revision: revisionOf(SWAM_WALKED_MIGHT),
      observations: [
        { goalId: 'swim', alsoPossible: [], state: 'done', basis: 'stated', when: { extent: 'day', day: YESTERDAY }, times: null, amount: null, wording: 'swam yesterday' },
        { goalId: 'walk', alsoPossible: [], state: 'done', basis: 'stated', when: { extent: 'day', day: TODAY }, times: null, amount: null, wording: 'walked today' },
      ],
      intentions: [{ goalId: 'swim', when: { extent: 'day', day: TOMORROW }, wording: 'might swim tomorrow' }],
      morning: [],
      contexts: [],
      commitments: [],
    });
    expect(accepted(didNeither, DID_NEITHER).interpretation.observations.map((one) => [one.goalId, one.state])).toEqual([
      ['swim', 'not-done'],
      ['walk', 'not-done'],
    ]);
  });

  it('carries an amount, a stretch and a morning in the same note', () => {
    const { interpretation, refused } = accepted(fiveFacts, FIVE_FACTS);
    expect(refused).toEqual([]);
    expect(interpretation.observations[0].amount).toEqual({ value: 7.5, unit: 'hours', quality: 'stated', total: true });
    expect(interpretation.observations[3]).toMatchObject({ goalId: 'sweets', state: 'not-done', when: { extent: 'every-day', from: MONDAY, to: TODAY } });
    expect(interpretation.morning).toEqual([{ partIds: [WHOLE_MORNING], day: TODAY, wording: 'the whole boatyard morning cleared by lunch' }]);
  });

  it('can have nothing in it at all', () => {
    const answer = accepted({});
    expect(answer.refused).toEqual([]);
    expect(answer.interpretation.observations).toEqual([]);
  });

  it('may leave a list out, which is a list with nothing in it', () => {
    const about = request();
    const answer = validateReply({ noteId: about.noteId, revision: about.revision, reading: { observations: [] } }, about, about.revision);
    expect(answer).toMatchObject({ ok: true, interpretation: { intentions: [], contexts: [] } });
  });

  it('brings nothing in that was not asked for', () => {
    const { interpretation } = accepted({
      observations: [{ ...did('swim', on(TODAY), 'swam'), mood: 'proud', apply: 'https://example.invalid' }],
    });
    expect(Object.keys(interpretation.observations[0]).sort()).toEqual(
      ['alsoPossible', 'amount', 'basis', 'goalId', 'state', 'times', 'when', 'wording'].sort()
    );
  });
});

describe('whose words they are', () => {
  const about = request('I swam');
  const good = reply(about, { observations: [did('swim', on(TODAY), 'I swam')] });

  it('answers the note as it stands', () => {
    expect(validateReply(good, about, about.revision).ok).toBe(true);
  });

  it('is nothing once the note is gone', () => {
    expect(validateReply(good, about, null)).toEqual({ ok: false, why: 'gone' });
  });

  it('is nothing once the words have changed, whichever side noticed', () => {
    expect(validateReply(good, about, revisionOf('I walked'))).toEqual({ ok: false, why: 'stale' });
    expect(validateReply({ ...good, revision: revisionOf('I walked') }, about, about.revision)).toEqual({ ok: false, why: 'stale' });
  });

  it('is nothing when it is about another note', () => {
    expect(validateReply({ ...good, noteId: 'note-2' }, about, about.revision)).toEqual({ ok: false, why: 'another-note' });
  });

  it.each([
    ['nothing', null],
    ['words', 'You had a lovely swim!'],
    ['a list', [good]],
    ['no reading', { noteId: about.noteId, revision: about.revision }],
    ['a reading that is words', { ...good, reading: 'swam' }],
    ['a reading with none of the lists', { ...good, reading: { summary: 'swam' } }],
    ['a list that is not one', { ...good, reading: reading({ observations: 'swam' as unknown as unknown[] }) }],
    ['more statements than a note has', { ...good, reading: reading({ observations: Array.from({ length: MAX_STATEMENTS + 1 }, () => did('swim', on(TODAY), 'x')) }) }],
  ])('is not a reading when it is %s', (_, sent) => {
    expect(validateReply(sent, about, about.revision)).toMatchObject({ ok: false });
  });
});

describe('a statement that cannot be used', () => {
  /*
   * A service that holds a model to a list of ids can still hand one back in
   * other capitals. It is then no id of ours. It is not matched to the nearest
   * one, which could be another goal altogether.
   */
  it('is refused for an id that differs only in its capitals, and is given to no other goal', () => {
    const about = asked(WORDS, [goalNamed('swim'), goalNamed('SWIM'), goalNamed('sleep')]).request;
    const said = [did('Swim', on(TODAY), 'swam'), did('SWIM', on(TODAY), 'the other one'), did('sleep', on(TODAY), 'slept')];
    const answer = validateReply(reply(about, { observations: said }), about, about.revision);
    if (!answer.ok) throw new Error(answer.why);
    expect(answer.interpretation.observations.map((one) => one.goalId)).toEqual(['SWIM', 'sleep']);
    expect(answer.refused).toEqual([{ list: 'observations', at: 0, why: 'unknown-goal' }]);

    expect(whyNot(did('Walk', on(TODAY), 'walked'))).toEqual(['unknown-goal']);
    expect(whyNot(did('swim', on(TODAY), 'swam', { alsoPossible: ['Walk'] }))).toEqual(['unknown-goal']);
    expect(whyNot(did('swim', on(TODAY), 'swam', { state: 'Done' }))).toEqual(['malformed']);
    const { interpretation, refused } = accepted({ morning: [{ partIds: ['Orders'], day: TODAY, wording: 'orders done' }] });
    expect([interpretation.morning, refused.map((one) => one.why)]).toEqual([[], ['unknown-part']]);
  });

  it('is refused for naming a goal nobody mentioned, as its first guess or its second', () => {
    expect(whyNot(did('skydiving', on(TODAY), 'jumped'))).toEqual(['unknown-goal']);
    expect(whyNot(did('swim', on(TODAY), 'jumped', { alsoPossible: ['skydiving'] }))).toEqual(['unknown-goal']);
    // Kept out of the request on purpose, so it is as unknown as one made up.
    expect(whyNot(did('ledger', on(TODAY), 'did the books'))).toEqual(['unknown-goal']);
    expect(whyNot(did('kindness', on(TODAY), 'was kind'))).toEqual(['unknown-goal']);
  });

  it.each([
    ['a date that is not one', { extent: 'day', from: '2027-02-30', to: null }, 'not-a-day'],
    ['a date in words', { extent: 'day', from: 'yesterday', to: null }, 'not-a-day'],
    ['a day with no date', { extent: 'day', from: null, to: null }, 'not-a-day'],
    ['one day that is two', { extent: 'day', from: YESTERDAY, to: TODAY }, 'malformed'],
    ['a stretch with no beginning', { extent: 'every-day', from: null, to: TODAY }, 'unbounded'],
    ['a stretch with no end', { extent: 'every-day', from: MONDAY, to: null }, 'unbounded'],
    ['a stretch that runs backwards', each(TODAY, MONDAY), 'backwards'],
    ['a longer stretch than one can speak for', each(dayAfter(TODAY, -MAX_RANGE_DAYS), TODAY), 'too-long'],
    ['a day in the wrong year', on('2026-01-14'), 'too-far'],
    ['an extent nobody defined', { extent: 'since', from: MONDAY, to: null }, 'malformed'],
    ['no answer about when', null, 'malformed'],
  ] as const)('is refused for %s', (_, when, why) => {
    expect(whyNot({ ...did('swim', unstated, 'swam'), when })).toEqual([why]);
  });

  it('is refused for a day that has not come, done or not, and never cut back to today', () => {
    expect(whyNot(did('swim', on(TOMORROW), 'swam'))).toEqual(['not-yet']);
    expect(whyNot(didNot('sweets', each(MONDAY, '2027-01-17'), 'no sweets this week'))).toEqual(['not-yet']);
  });

  it('is judged by the day the note was made, not the day it is read', () => {
    const late = asked(WORDS, undefined, { at: '2027-01-12T20:40:00.000Z' }).request;
    expect(late.day).toBe(YESTERDAY);
    const answer = validateReply(reply(late, { observations: [did('swim', on(TODAY), 'swam')] }), late, late.revision);
    expect(answer).toMatchObject({ ok: true, interpretation: { observations: [] }, refused: [{ why: 'not-yet' }] });
  });

  it.each([
    ['a state nobody defined', { state: 'nearly' }],
    ['a certainty nobody defined', { basis: 'sure' }],
    ['no words behind it', { wording: '   ' }],
    ['half a time', { times: 1.5 }],
    ['no times', { times: 0 }],
    ['more times than there are hours for', { times: 51 }],
    ['a list of alternatives that is not one', { alsoPossible: 'walk' }],
  ])('is refused for %s', (_, over) => {
    expect(whyNot({ ...did('swim', on(TODAY), 'swam'), ...over })).toEqual(['malformed']);
  });

  it('is refused for an amount in another unit, or that is not one', () => {
    const slept = (amount: unknown) => whyNotSleep({ ...did('sleep', on(TODAY), 'slept'), amount });
    expect(slept({ value: 360, unit: 'minutes', quality: 'stated', total: true })).toEqual(['wrong-unit']);
    for (const value of [0, -2, Number.NaN, Number.POSITIVE_INFINITY, '6']) {
      expect(slept({ value, unit: 'hours', quality: 'stated', total: true })).toEqual(['malformed']);
    }
    expect(slept({ value: 6, unit: 'hours', quality: 'roughly', total: true })).toEqual(['malformed']);
  });

  it('is refused for counting something that did not happen', () => {
    expect(whyNot(didNot('swim', on(TODAY), 'did not swim', { times: 2 }))).toEqual(['malformed']);
  });
});

/** As `whyNot`, for a statement about sleep itself. */
function whyNotSleep(observation: unknown): StatementRefusal[] {
  const { interpretation, refused } = accepted({ observations: [observation, did('walk', on(TODAY), 'walked')] });
  expect(interpretation.observations.map((one) => one.goalId)).toEqual(['walk']);
  return refused.map((one) => one.why);
}

describe('what is let through', () => {
  it('a day nobody named, as having no day, whatever dates came with it', () => {
    const { interpretation, refused } = accepted({
      observations: [did('swim', unstated, 'been swimming lately'), did('walk', { extent: 'unstated', from: '2026-12-01', to: TODAY }, 'walking a lot')],
    });
    expect(refused).toEqual([]);
    expect(interpretation.observations.map((one) => one.when)).toEqual([{ extent: 'unstated' }, { extent: 'unstated' }]);
  });

  it('the longest stretch there can be, and one day given twice', () => {
    const { interpretation, refused } = accepted({
      observations: [
        didNot('sweets', each(dayAfter(TODAY, 1 - MAX_RANGE_DAYS), TODAY), 'none since the autumn'),
        did('swim', { extent: 'day', from: TODAY, to: TODAY }, 'swam'),
      ],
    });
    expect(refused).toEqual([]);
    expect(interpretation.observations[1].when).toEqual({ extent: 'day', day: TODAY });
  });

  it('a number nobody counts, left behind without losing the fact', () => {
    const { interpretation, refused } = accepted({
      observations: [did('swim', on(TODAY), 'swam 900 metres', { amount: { value: 900, unit: 'metres', quality: 'stated', total: false } })],
    });
    expect(refused).toEqual([]);
    expect(interpretation.observations[0].amount).toBeNull();
  });

  it('a quotation that runs on, cut for the receipt and no more', () => {
    const { interpretation, refused } = accepted({ observations: [did('swim', on(TODAY), `swam ${'and swam '.repeat(80)}`)] });
    expect(refused).toEqual([]);
    const [{ wording }] = interpretation.observations;
    expect(Array.from(wording).length).toBeLessThanOrEqual(MAX_WORDING_CHARS);
    expect(wording.endsWith('…')).toBe(true);
  });
});

describe('statements that disagree', () => {
  it('are both refused, whole, and nothing is chosen between them', () => {
    const { interpretation, refused } = accepted({
      observations: [
        didNot('sweets', each(MONDAY, TODAY), 'no sweets this week'),
        did('walk', on(TODAY), 'walked'),
        did('sweets', on('2027-01-12'), 'except Tuesday'),
      ],
    });
    expect(interpretation.observations.map((one) => one.goalId)).toEqual(['walk']);
    expect(refused).toEqual([
      { list: 'observations', at: 0, why: 'conflict' },
      { list: 'observations', at: 2, why: 'conflict' },
    ]);
  });

  it('do not, when the stretch is given on either side of the exception', () => {
    const { interpretation, refused } = accepted({
      observations: [
        didNot('sweets', on(MONDAY), 'no sweets this week'),
        did('sweets', on('2027-01-12'), 'except Tuesday'),
        didNot('sweets', each(YESTERDAY, TODAY), 'no sweets this week'),
      ],
    });
    expect(refused).toEqual([]);
    expect(interpretation.observations).toHaveLength(3);
  });

  it('disagree over a total, and not over two parts of one', () => {
    const slept = (value: number, total: boolean) =>
      did('sleep', on(TODAY), `slept ${value}`, { amount: { value, unit: 'hours', quality: 'stated', total } });
    expect(accepted({ observations: [slept(8, true), slept(6, true)] }).refused.map((one) => one.why)).toEqual(['conflict', 'conflict']);
    expect(accepted({ observations: [slept(6, false), slept(1.5, false)] }).refused).toEqual([]);
    expect(accepted({ observations: [slept(8, true), slept(8, true)] }).refused).toEqual([]);
  });

  it('do not count one that could be about something else, or that only mentions', () => {
    const { refused } = accepted({
      observations: [
        did('swim', on(TODAY), 'swam'),
        didNot('swim', on(TODAY), 'no exercise to speak of', { alsoPossible: ['walk'] }),
        didNot('swim', on(TODAY), 'the swimming club', { basis: 'mentioned' }),
      ],
    });
    expect(refused).toEqual([]);
  });
});

describe('a note that speaks for more days than one can', () => {
  it('keeps what came first', () => {
    const long = each(dayAfter(TODAY, 1 - MAX_RANGE_DAYS), TODAY);
    const { interpretation, refused } = accepted({
      observations: [did('swim', long, 'a'), did('walk', long, 'b'), did('row', long, 'c'), did('breakfast', on(TODAY), 'd')],
    });
    expect(2 * MAX_RANGE_DAYS).toBeLessThanOrEqual(MAX_DAYS_PER_NOTE);
    expect(interpretation.observations.map((one) => one.goalId)).toEqual(['swim', 'walk', 'breakfast']);
    expect(refused).toEqual([{ list: 'observations', at: 2, why: 'too-long' }]);
  });
});

describe('the other kinds of statement', () => {
  const why = (over: Partial<ReadingOnWire>) => accepted(over).refused.map((one) => one.why);

  it('a plan may be for any day, for no day, and about no goal', () => {
    const { interpretation, refused } = accepted({
      intentions: [
        { goalId: 'swim', when: on(TOMORROW), wording: 'might swim tomorrow' },
        { goalId: null, when: unstated, wording: 'get round to the shed' },
      ],
    });
    expect(refused).toEqual([]);
    expect(interpretation.intentions.map((one) => one.goalId)).toEqual(['swim', null]);
    expect(why({ intentions: [{ goalId: 'skydiving', when: unstated, wording: 'x' }] })).toEqual(['unknown-goal']);
  });

  it('a morning names its own parts, on a day that has come', () => {
    const covered = (partIds: unknown, day = TODAY) => ({ morning: [{ partIds, day, wording: 'done' }] });
    expect(accepted(covered(['orders', 'yard', 'orders'])).interpretation.morning[0].partIds).toEqual(['orders', 'yard']);
    expect(why(covered(['orders', 'inbox-zero']))).toEqual(['unknown-part']);
    expect(why(covered([]))).toEqual(['malformed']);
    expect(why(covered(['orders'], TOMORROW))).toEqual(['not-yet']);
  });

  it('a stretch of days may have no end, and may not end before it starts', () => {
    const visitors = (over: object) => ({
      contexts: [{ label: 'Visitors', from: TODAY, to: '2027-01-18', areas: ['family'], effect: 'protect', wording: 'visitors until Monday', ...over }],
    });
    expect(accepted(visitors({})).interpretation.contexts[0]).toMatchObject({ label: 'Visitors', from: TODAY, to: '2027-01-18', areas: ['family'] });
    expect(accepted(visitors({ to: null })).interpretation.contexts[0].to).toBeNull();
    expect(why(visitors({ to: YESTERDAY }))).toEqual(['backwards']);
    expect(why(visitors({ areas: ['garden'] }))).toEqual(['malformed']);
    expect(why(visitors({ effect: 'cancel everything' }))).toEqual(['malformed']);
    expect(why(visitors({ label: 'x'.repeat(61) }))).toEqual(['malformed']);
    expect(why(visitors({ label: 'Visitors\nand more' }))).toEqual(['malformed']);
  });

  it('a commitment is finished, new or moved, and moved to somewhere still ahead', () => {
    const change = (over: object) => ({
      commitments: [{ change: 'new', title: 'Return the borrowed oar', dueDay: '2027-01-18', dueTime: '17:00', wording: 'take the oar back by five on Monday', ...over }],
    });
    expect(accepted(change({})).interpretation.commitments[0]).toMatchObject({ change: 'new', dueDay: '2027-01-18', dueMinute: 17 * 60 });
    expect(accepted(change({ change: 'finished', dueDay: null, dueTime: null })).interpretation.commitments[0].dueMinute).toBeNull();
    expect(why(change({ change: 'moved', dueDay: null, dueTime: null }))).toEqual(['malformed']);
    expect(why(change({ dueDay: null }))).toEqual(['malformed']);
    expect(why(change({ dueDay: YESTERDAY }))).toEqual(['gone-by']);
    for (const dueTime of ['5pm', '24:00', '9:00', '09:60', '+9:00', 1020]) expect(why(change({ dueTime }))).toEqual(['malformed']);
    expect(why(change({ change: 'cancelled' }))).toEqual(['malformed']);
  });
});
