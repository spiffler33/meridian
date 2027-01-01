/**
 * How each light stands: the numbers the specification names, and the promises
 * that hold for any record at all.
 */

import { describe, expect, it } from 'vitest';

import { context, fact, profile, sgt, shuffled } from './fixtures';
import { habit, moment, note, span, tap } from './habitFixtures';
import type { LightLevel, Observation } from './habitTypes';
import { brightnessOf } from './levels';
import { project } from './project';
import { addDays } from './time';
import { AREAS } from './types';
import type { Area, Goal, ProjectionInput } from './types';

const TODAY = '2027-01-12';
const NOW = `${TODAY} 21:00`;
const weekly = (count: number) => ({ cadence: { count, per: 'week' as const } });
const daily = { cadence: { count: 1, per: 'day' as const } };

function levelAt(input: ProjectionInput, area: Area = 'health'): LightLevel {
  const { levels } = project(input);
  if (levels === undefined) throw new Error('the projection has no levels');
  return levels[area];
}
const level = (goals: Goal[], said: Observation[], now = NOW) => levelAt(moment(now, goals, said));
const taps = (id: string, days: string[]) => days.map(day => tap(id, day));

describe('the numbers in the specification', () => {
  const goals = [
    habit('five', { ...weekly(5), importance: 'essential' }),
    habit('three', { ...weekly(3), importance: 'important' }),
    habit('one', { ...weekly(1), importance: 'nice' }),
  ];
  const said = [
    ...taps('five', ['2027-01-07', '2027-01-08', '2027-01-10', '2027-01-11']),
    ...taps('three', ['2027-01-08', '2027-01-10']),
    ...taps('one', ['2027-01-09']),
  ];

  it('weighs 0.8, 2/3 and 1 at 5, 3 and 1 to 84.44%', () => {
    const { brightness, contributions, weighted } = level(goals, said);
    expect(Object.fromEntries(contributions.map(({ goalId, value, weight }) => [goalId, [weight, value]]))).toEqual({
      five: [5, 0.8],
      three: [3, 2 / 3],
      one: [1, 1],
    });
    expect(weighted).toBe(true);
    expect(brightness).toBeCloseTo(0.84444, 4);
  });

  it('lifts to 92.22% with the third weekly session, and no further with a fourth', () => {
    const third = level(goals, [...said, tap('three', '2027-01-11')]);
    const fourth = level(goals, [...said, tap('three', '2027-01-11'), tap('three', TODAY)]);
    expect(third.brightness).toBeCloseTo(0.92222, 4);
    expect(fourth.brightness).toBe(third.brightness);
    expect(fourth.height).toBe(third.height);
  });

  it('is 30% at zero, 65% when nothing is known and 100% when full', () => {
    const one = [habit('whittle', daily)];
    expect(level(one, [tap('whittle', TODAY, 'missed')]).brightness).toBeCloseTo(0.3, 10);
    expect(level(one, [])).toMatchObject({ brightness: 0.65, weighted: true, contributions: [{ basis: 'neutral', value: 0.5 }] });
    expect(level(one, [tap('whittle', TODAY)]).brightness).toBe(1);
    expect(level([], [])).toMatchObject({ brightness: 0.65, height: 0, weighted: false, contributions: [] });
  });

  it('is safe for nothing, for nonsense and for a cap below the floor', () => {
    expect(brightnessOf([])).toBe(0.65);
    expect(brightnessOf([{ weight: NaN, value: 1 }, { weight: 0, value: 1 }, { weight: -3, value: 1 }])).toBe(0.65);
    expect(brightnessOf([{ weight: 1, value: 9 }])).toBe(1);
    expect(brightnessOf([{ weight: 1, value: 1 }], [0, NaN])).toBe(0.3);
  });

  it('takes the weights a profile gives', () => {
    const input = moment(NOW, goals, said);
    input.profile.preferences.weights = { essential: 1, nice: 0 };
    const { contributions, brightness } = levelAt(input);
    expect(contributions.map(({ weight }) => weight)).toEqual([1, 3]);
    expect(brightness).toBeCloseTo(0.3 + (0.7 * (0.8 + 2)) / 4, 10);
  });
});

describe('a habit nobody has said enough about', () => {
  const whittle = habit('whittle');

  it('is never weighed, and still raises its light when it is ticked', () => {
    const before = project(moment(NOW, [whittle], []));
    const after = project(moment(NOW, [whittle], [tap('whittle', TODAY)]));
    expect(before.lights.health.state).toBe('unknown');
    expect(after.lights.health).toEqual({ state: 'some', refs: [`observation:m:whittle:${TODAY}`] });
    for (const { levels } of [before, after]) {
      expect(levels?.health).toMatchObject({ brightness: 0.65, weighted: false, contributions: [] });
    }
    expect(after.levels?.health.height).toBeGreaterThan(before.levels?.health.height ?? 1);
    // Ticked every day for a month, it is still nobody's idea of enough.
    expect(project(moment(NOW, [whittle], taps('whittle', span('2026-12-12', TODAY)))).lights.health.state).toBe('some');
  });
});

describe('silence', () => {
  const whittle = [habit('whittle', daily)];
  const full = taps('whittle', span('2027-01-04', '2027-01-10'));
  const valueOn = (day: string, goals: Goal[] = whittle, said = full) => level(goals, said, `${day} 21:00`).contributions[0];

  it('carries three eligible days, drifts, and is back at neutral by the fourteenth', () => {
    for (const day of ['2027-01-10', '2027-01-11', '2027-01-13']) expect(valueOn(day).value).toBe(1);
    // The fourth silent day is over on the 15th.
    const later = span('2027-01-15', '2027-01-24').map(day => valueOn(day).value);
    later.forEach((value, at) => expect(value).toBeLessThan(at === 0 ? 1 : later[at - 1]));
    expect(valueOn('2027-01-12').basis).toBe('carried');
    expect(valueOn('2027-01-18').basis).toBe('drifting');
    expect(valueOn('2027-01-25')).toMatchObject({ value: 0.5, basis: 'neutral' });
    expect(valueOn('2027-03-01')).toMatchObject({ value: 0.5, basis: 'neutral' });
  });

  it('counts only the days it is asked on', () => {
    const weekdays = [habit('whittle', { days: [1, 2, 3, 4, 5] })];
    const said = taps('whittle', span('2027-01-04', '2027-01-08'));
    // Wednesday: two silent weekdays gone by, and a weekend that asked nothing.
    expect(valueOn('2027-01-13', weekdays, said)).toMatchObject({ value: 1, basis: 'carried' });
    expect(valueOn('2027-01-14', weekdays, said).value).toBe(1);
    expect(valueOn('2027-01-15', weekdays, said).value).toBeLessThan(1);
  });

  it('stops the clock while the owner has suspended it', () => {
    const input = moment('2027-01-25 21:00', whittle, full);
    const eased = { ...input, profile: profile({ goals: whittle, contexts: [context('Rest', '2027-01-11', '2027-01-24', { effect: 'ease', areas: ['health'] })] }) };
    expect(levelAt(input).contributions[0].value).toBe(0.5);
    expect(levelAt(eased).contributions[0]).toMatchObject({ value: 1, basis: 'observed' });
  });

  it('does not age a monthly habit before its next month is up', () => {
    const monthly = [habit('visit', { cadence: { count: 1, per: 'month' } })];
    const said = [tap('visit', '2027-01-05')];
    for (const day of ['2027-01-05', '2027-01-20', '2027-02-04', '2027-02-08']) expect(valueOn(day, monthly, said).value).toBe(1);
    expect(valueOn('2027-02-12', monthly, said).value).toBeLessThan(1);
    expect(valueOn('2027-02-25', monthly, said).value).toBe(0.5);
  });

  it('has no cliff on a Monday or on the first of a month', () => {
    const goals = [habit('carve', weekly(3)), habit('visit', { cadence: { count: 2, per: 'month' } })];
    const said = [...taps('carve', ['2027-01-27', '2027-01-29', '2027-01-31']), ...taps('visit', ['2027-01-10', '2027-01-28'])];
    // Sunday 31 January, then Monday the 1st.
    expect(level(goals, said, '2027-02-01 09:00')).toEqual(level(goals, said, '2027-01-31 21:00'));
  });
});

describe('a ceiling', () => {
  const two = habit('late', { kind: 'limit', limit: { max: 2, per: 'week', unit: 'days' } });
  const none = (days: string[]) => days.map(day => tap('late', day, 'missed'));
  const value = (said: Observation[], now = NOW, goals: Goal[] = [two]) => level(goals, said, now).contributions[0].value;

  it('earns nothing from a week nobody spoke of, or from using some of it', () => {
    expect(value([])).toBe(0.5);
    expect(value([tap('late', '2027-01-11')])).toBe(0.5);
    expect(value([tap('late', '2027-01-11'), tap('late', TODAY)])).toBe(0.5);
  });

  it('is kept with every day so far spoken for, and broken only by going over', () => {
    expect(value(none(['2027-01-11', TODAY]))).toBe(1);
    const over = [tap('late', '2027-01-11'), tap('late', '2027-01-12'), tap('late', '2027-01-13')];
    expect(value(over, '2027-01-13 21:00')).toBe(0);
    // Taken back, it was never broken.
    expect(value(over.slice(0, 2), '2027-01-13 21:00')).toBe(0.5);
  });

  it('caps its own light only where the owner said so, and lets go when the week ends', () => {
    const capped = { ...two, limit: { max: 2, per: 'week' as const, unit: 'days', cap: 0.4 } };
    const whittle = habit('whittle', { ...daily, importance: 'essential' });
    const over = ['2027-01-11', '2027-01-12', '2027-01-13'].map(day => tap('late', day));
    const said = [...over, ...taps('whittle', span('2027-01-07', '2027-01-18'))];
    expect(level([two, whittle], said, '2027-01-13 21:00').brightness).toBeGreaterThan(0.6);
    expect(level([capped, whittle], said, '2027-01-13 21:00').brightness).toBe(0.4);
    expect(level([capped, whittle], said, '2027-01-18 21:00').brightness).toBeGreaterThan(0.6);
  });

  it('touches no other light', () => {
    const over = ['2027-01-11', '2027-01-12', '2027-01-13'].map(day => tap('late', day));
    const goals = [two, habit('ring', weekly(1), 'family')];
    const before = project(moment('2027-01-13 21:00', goals, [])).levels;
    const after = project(moment('2027-01-13 21:00', goals, over)).levels;
    for (const area of AREAS) if (area !== 'health') expect(after?.[area]).toEqual(before?.[area]);
  });
});

describe('an outcome', () => {
  it('stays reached, because nothing more is due on it', () => {
    const goals = [habit('ship', { outcome: true })];
    expect(level(goals, [tap('ship', '2026-11-02')]).contributions[0]).toMatchObject({ value: 1, basis: 'observed' });
  });
});

describe('for any record at all', () => {
  /** The same sequence every time. */
  function dice(seed: number): (sides: number) => number {
    let state = seed;
    return sides => {
      state = (state * 48271) % 2147483647;
      return state % sides;
    };
  }
  const kinds: Partial<Goal>[] = [
    daily,
    { days: [1, 2, 3, 4, 5] },
    weekly(3),
    { cadence: { count: 2, per: 'week', unit: 'days' } },
    { cadence: { count: 2, per: 'month' } },
  ];

  const cases = Array.from({ length: 150 }, (_, seed) => {
    const roll = dice(seed + 7);
    const goal = habit('any', kinds[seed % kinds.length]);
    const said = span('2026-12-10', TODAY).flatMap(day => {
      const die = roll(4);
      return die === 0 ? [tap('any', day)] : die === 1 ? [tap('any', day, 'missed')] : [];
    });
    return { goal, said, day: addDays(TODAY, -roll(20)) };
  });
  const without = (said: Observation[], day: string) => said.filter(one => one.day !== day);

  it('another check never lowers a light, and another "no" never raises one', () => {
    for (const { goal, said, day } of cases) {
      const silent = level([goal], without(said, day)).brightness;
      expect(level([goal], [...without(said, day), tap('any', day)]).brightness).toBeGreaterThanOrEqual(silent - 1e-9);
      expect(level([goal], [...without(said, day), tap('any', day, 'missed')]).brightness).toBeLessThanOrEqual(silent + 1e-9);
    }
  });

  it('a confirmation today never lowers its own light, in brightness or in height, exactly', () => {
    for (let seed = 0; seed < 600; seed += 1) {
      const roll = dice(seed + 31);
      // Every kind of thing that can be done, beside two others in the same light.
      const goal = habit('any', [...kinds, {}, { outcome: true }, { cadence: { count: 2, per: 'day' as const } }][seed % 8]);
      const goals = [goal, habit('b', { ...weekly(3), importance: 'essential' }), habit('c', { ...daily, importance: 'nice' })];
      const said = span('2026-11-20', TODAY).flatMap(day =>
        goals.flatMap(({ id }) => {
          const die = roll(5);
          return die === 0 ? [tap(id, day)] : die === 1 ? [tap(id, day, 'missed', '09:00')] : [];
        })
      );
      const before = level(goals, without(said, TODAY));
      const spoken = level(goals, said);
      const fresh = (one: Observation[]) => level(goals, [...one.filter(({ id }) => id !== `m:any:${TODAY}`), tap('any', TODAY)]);
      for (const [was, is] of [[before, fresh(without(said, TODAY))], [spoken, fresh(said)]]) {
        expect(is.brightness).toBeGreaterThanOrEqual(was.brightness);
        expect(is.height).toBeGreaterThanOrEqual(was.height);
      }
    }
  }, 60_000);

  it('silence only ever brings one back toward the middle', () => {
    for (const { goal, said } of cases.slice(0, 25)) {
      const away = (day: string) => Math.abs(level([goal], said, `${day} 23:00`).brightness - 0.65);
      const days = span(TODAY, '2027-02-20').map(away);
      days.forEach((distance, at) => at > 0 && expect(distance).toBeLessThanOrEqual(days[at - 1] + 1e-9));
      expect(days.at(-1)).toBeLessThan(0.36);
    }
  });

  it('reads the same in any order, and stays within its bounds', () => {
    for (const [at, { goal, said }] of cases.entries()) {
      const goals = [goal, habit('b', daily), habit('a', weekly(2))];
      const all = [...said, ...taps('a', ['2027-01-09']), tap('b', TODAY)];
      const one = project(moment(NOW, goals, all));
      expect(project(moment(NOW, shuffled(goals, at + 1), shuffled(all, at + 1)))).toEqual(one);
      const { brightness = 0, height = 0 } = one.levels?.health ?? {};
      expect(brightness).toBeGreaterThanOrEqual(0.3);
      expect(brightness).toBeLessThanOrEqual(1);
      expect(height).toBeGreaterThanOrEqual(0);
      expect(height).toBeLessThanOrEqual(1);
    }
  });
});

describe('what the lights never do', () => {
  it('the dimmest one does not become the headline', () => {
    const goals = [
      habit('whittle', { ...daily, importance: 'essential' }),
      habit('ring', { ...weekly(3), kind: 'commitment' }, 'family'),
    ];
    const calendar = { status: 'current' as const, events: [], allDay: [] };
    // Health is as dark as a light gets and nobody has said a word of Family.
    const dark = span('2027-01-05', '2027-01-11').map(day => tap('whittle', day, 'missed'));
    const now = `${TODAY} 11:00`;
    const silent = project(moment(now, goals, [], { calendar }));
    const answer = project(moment(now, goals, dark, { calendar }));
    expect(answer.levels?.health.brightness).toBeCloseTo(0.3, 10);
    expect(answer.levels?.family.brightness).toBe(0.65);
    expect(answer.direction.title).toBe('ring');
    expect(answer.direction).toEqual(silent.direction);
  });

  it('does not suggest what was done today, was said not to be, or is not asked', () => {
    const calendar = { status: 'current' as const, events: [], allDay: [] };
    const titleWith = (goal: Goal, said: Observation[]) => project(moment(`${TODAY} 11:00`, [goal], said, { calendar })).direction.title;
    const whittle = habit('whittle', daily);
    expect(titleWith(whittle, [])).toBe('whittle');
    expect(titleWith(whittle, [tap('whittle', TODAY, 'done', '09:00')])).not.toBe('whittle');
    expect(titleWith(whittle, [tap('whittle', TODAY, 'missed', '09:00')])).not.toBe('whittle');
    expect(titleWith(habit('whittle', { days: [6, 7] }), [])).not.toBe('whittle');
  });

  it('a tagged meal does not carve anybody', () => {
    const carve = habit('carve', weekly(3));
    const meals = ['2027-01-09', '2027-01-10', '2027-01-11'].map((day, at) =>
      fact(`meal-${at}`, `${day} 13:00`, ['health'], { tags: { activity: 'lunch' } })
    );
    const answer = project(moment(NOW, [carve], [], { evidence: meals }));
    expect(answer.lights.health.state).toBe('some');
    expect(answer.levels?.health.contributions[0].value).toBe(0.5);
  });
});

describe('the state beside the level', () => {
  it('is enough when all that matters is, and not for one whistle', () => {
    const goals = [habit('carve', weekly(3)), habit('whistle', { ...daily, importance: 'nice' })];
    const state = (said: Observation[]) => project(moment(NOW, goals, said)).lights.health.state;
    expect(state([tap('whistle', TODAY)])).toBe('some');
    expect(state(taps('carve', ['2027-01-08', '2027-01-10', '2027-01-11']))).toBe('enough');
  });

  it('is not reached by doing more of one thing than was asked', () => {
    const goals = [habit('carve', weekly(3)), habit('deep', { cadence: { count: 10, per: 'week', unit: 'hours' } })];
    const hours = (value: number) => note('n', 'deep', TODAY, { amount: { value, unit: 'hours', quality: 'stated' } });
    const state = (said: Observation[]) => project(moment(NOW, goals, said)).lights.health.state;
    expect(state(taps('carve', span('2027-01-06', TODAY)))).toBe('some');
    expect(state([hours(60)])).toBe('some');
    const met = [...taps('carve', ['2027-01-08', '2027-01-09', '2027-01-10']), hours(10)];
    expect(state(met)).toBe('enough');
    // And more on top of enough changes neither the word nor the light.
    const more = [...met, tap('carve', TODAY), note('m', 'deep', '2027-01-11', { amount: { value: 30, unit: 'hours', quality: 'stated' } })];
    expect(state(more)).toBe('enough');
    expect(level(goals, more)).toMatchObject({ brightness: level(goals, met).brightness, height: 1 });
  });

  it('holds still all day when nothing is said, even on a day a carried standing is fading', () => {
    const goals = [habit('carve', weekly(3)), habit('read', weekly(1))];
    for (const said of [taps('carve', ['2027-01-06', '2027-01-08', '2027-01-10']), taps('carve', ['2026-12-28', '2026-12-30', '2027-01-01'])]) {
      const all = [...said, tap('read', '2027-01-07')];
      const at = (time: string) => project(moment(`${TODAY} ${time}`, goals, all));
      const first = at('00:01');
      for (const time of ['06:00', '11:30', '18:45', '23:59']) {
        expect(at(time).lights.health).toEqual(first.lights.health);
        expect(at(time).levels).toEqual(first.levels);
      }
    }
  });

  it('never asks for attention over a miss or a broken ceiling', () => {
    const goals = [habit('whittle', daily), habit('late', { kind: 'limit', limit: { max: 0, per: 'day' } })];
    const said = [tap('whittle', TODAY, 'missed'), tap('late', TODAY)];
    const { lights, levels } = project(moment(NOW, goals, said));
    expect(lights.health.state).toBe('some');
    expect(levels?.health.height).toBe(0);
  });

  it('counts a note and the check beside it as one thing', () => {
    const evidence = [fact('n1', `${TODAY} 08:14`, ['health'])];
    const said = [note('n1', 'whittle', TODAY), tap('whittle', TODAY)];
    expect(project(moment(NOW, [habit('whittle')], said, { evidence })).lights.health.refs).toEqual(['pulse:n1']);
  });

  it('puts a note about yesterday on yesterday', () => {
    const evidence = [fact('n1', `${TODAY} 08:14`, ['health'])];
    const said = [note('n1', 'whittle', '2027-01-11', { assertedAtMs: sgt(`${TODAY} 08:14`) })];
    expect(project(moment(NOW, [habit('whittle')], said, { evidence })).lights.health.refs).toEqual(['observation:p:n1:whittle:2027-01-11']);
  });
});
