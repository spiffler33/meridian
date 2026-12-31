/**
 * What a light says when it is tapped, and the comparison it almost never makes.
 *
 * The account is where a gap could turn into a reproach, so its sentences are
 * pinned whole. The comparison is where a gap could turn into a number, so most
 * of these tests are about the cases in which it has to stay silent.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import {
  calendar,
  commitment,
  context,
  event,
  fact,
  goal,
  input,
  preferences,
  profile,
  report,
  sgt,
} from './fixtures';
import { lightDetail, project } from './index';
import { addDays } from './time';
import { AREAS } from './types';
import type { Area, Evidence, ProjectionInput } from './types';

const NOW = '2027-01-12 14:15';
const TODAY = '2027-01-12';

const detail = (area: Area, overrides: Partial<ProjectionInput> = {}) => lightDetail(input(NOW, overrides), area);
const account = (area: Area, evidence: Evidence[], overrides: Partial<ProjectionInput> = {}) =>
  detail(area, { evidence, ...overrides }).account;

describe('the account', () => {
  it('counts notes and days, and calls neither a shortfall', () => {
    const note = (id: string, when: string, overrides = {}) => fact(id, when, ['self'], overrides);
    expect(account('self', [])).toBe('Nothing noted this week.');
    expect(account('self', [note('a', '2027-01-12 09:00')])).toBe('Noted once this week.');
    expect(account('self', [note('a', '2027-01-12 09:00'), note('b', '2027-01-12 10:00')])).toBe(
      'Noted twice this week, on one day.'
    );
    expect(account('self', [note('a', '2027-01-12 09:00'), note('b', '2027-01-10 10:00')])).toBe('Noted on 2 days this week.');
    expect(
      account('self', [note('a', '2027-01-12 09:00'), note('b', '2027-01-10 10:00'), note('c', '2027-01-10 11:00', { kind: 'estimated' })])
    ).toBe('Noted 3 times on 2 days this week, 1 of them estimated.');
    const guess = { kind: 'estimated' };
    expect(account('self', [note('a', '2027-01-12 09:00', guess)])).toBe('Noted once this week, as an estimate.');
    expect(account('self', [note('a', '2027-01-12 09:00', guess), note('b', '2027-01-12 10:00', guess)])).toBe(
      'Noted twice this week, on one day, all of it estimated.'
    );
  });

  it('mentions what is planned today as planned', () => {
    const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
    const swim = event('Swim', '2027-01-12 19:00', '2027-01-12 20:00', ['health']);
    expect(account('health', [], { calendar: calendar([gym]) })).toBe(
      'Nothing noted this week. Gym is planned for 16:00, not confirmed.'
    );
    expect(account('health', [], { calendar: calendar([gym, swim]) })).toBe(
      'Nothing noted this week. 2 things are planned today, not confirmed.'
    );
    const went = fact('a', '2027-01-12 14:00', ['health'], { sameAs: 'cal:gym' });
    expect(account('health', [went], { calendar: calendar([gym]) })).toBe('Noted once this week.');
  });

  it('says nothing about plans on earlier days, and leaves them in their cells', () => {
    const plan = fact('p', '2027-01-09 07:00', ['health'], { kind: 'planned', label: 'Swim' });
    const shown = detail('health', { evidence: [plan] });
    expect(shown.account).toBe('Nothing noted this week.');
    expect(shown.sources).toEqual([]);
    expect(shown.week[3]).toEqual({ day: '2027-01-09', state: 'planned', refs: ['pulse:p'] });
  });

  it('gives the reason when something is due, or was', () => {
    const due = (overrides: object) => ({ commitments: [commitment('Seed list', { areas: ['build'], ...overrides })] });
    expect(account('build', [], due({ dueMs: sgt('2027-01-12 17:00') }))).toBe('Nothing noted this week. Seed list is due by 17:00.');
    expect(account('build', [], due({ dueDay: TODAY }))).toBe('Nothing noted this week. Seed list is due today.');
    expect(account('build', [], due({ dueDay: '2027-01-08' }))).toBe(
      'Nothing noted this week. Seed list was due on 8 January and is still open.'
    );
    const two = { commitments: ['Seed list', 'Map scan'].map(title => commitment(title, { areas: ['build'], dueDay: TODAY })) };
    expect(account('build', [], two)).toBe('Nothing noted this week. 2 open items are due today or before.');
  });

  it('gives the owner’s own word when that is the reason', () => {
    const said = (stance: Evidence['stance'], when = '2027-01-10 20:00') => [report('r', when, ['work'], { stance })];
    expect(account('work', said('strain'))).toBe('Noted once this week. Reported strain on Sunday, 10 January.');
    expect(account('work', said('attention', '2027-01-12 09:00'))).toBe('Noted once this week. Asked for attention today.');
    expect(account('work', said('enough'))).toBe('Noted once this week. Reported enough on Sunday, 10 January.');
    expect(account('work', said('ease'))).toBe('Noted once this week.');
    expect(account('work', [report('m', '2027-01-12 09:00', ['work'], { morningPart: 'all' })])).toBe(
      'Noted once this week. The work morning is covered today.'
    );
  });
});

describe('the reason', () => {
  it('is one dated record: the newest behind the state', () => {
    const evidence = [
      fact('a', '2027-01-10 09:00', ['self'], { label: 'Read by the window' }),
      fact('b', '2027-01-11 09:00', ['self'], { label: 'A long bath' }),
    ];
    expect(detail('self', { evidence }).reason).toEqual({
      ref: 'pulse:b',
      label: 'A long bath',
      day: '2027-01-11',
      kind: 'reported',
    });
  });

  it('puts the owner’s word before a due date', () => {
    const evidence = [report('r', '2027-01-09 20:00', ['build'], { stance: 'attention', label: 'The hull still leaks' })];
    const commitments = [commitment('Seed list', { areas: ['build'], dueDay: TODAY })];
    expect(detail('build', { evidence, commitments }).reason).toMatchObject({ label: 'The hull still leaks', day: '2027-01-09' });
    expect(detail('build', { commitments }).reason).toEqual({
      ref: 'tower:seed-list',
      label: 'Seed list',
      day: TODAY,
      kind: 'commitment',
    });
  });

  it('is absent when nothing is known, and a plan is not offered in its place', () => {
    const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
    expect(detail('health', { calendar: calendar([gym]) }).reason).toBeUndefined();
  });

  it('names a record that came with no words by how it is known', () => {
    const words = (overrides: Partial<Evidence>) =>
      detail('work', { evidence: [report('r', '2027-01-12 09:00', ['work'], overrides)] }).reason?.label;
    expect(words({})).toBe('Noted');
    expect(words({ kind: 'confirmed' })).toBe('Marked done');
    expect(words({ stance: 'rest' })).toBe('Reported rest');
    expect(words({ label: '   ' })).toBe('Noted');
  });
});

describe('the direction for an area', () => {
  const walk = goal('Unhurried walk', 'health');
  const lifts = goal('Two sessions a week', 'health', { kind: 'commitment' });
  const limit = goal('No runs on a sore knee', 'health', { kind: 'limit' });
  const text = (overrides: Parameters<typeof profile>[0], area: Area = 'health') =>
    detail(area, { profile: profile(overrides) }).direction;

  it('is a context that names it, then a commitment, a wish, a limit, then a context for the whole day', () => {
    const naming = context('Recovery', '2027-01-10', '2027-01-20', { effect: 'ease', areas: ['health'] });
    const whole = context('Quiet week', '2027-01-10', '2027-01-20');
    expect(text({ goals: [walk, lifts], contexts: [naming, whole] })).toEqual({ text: 'Recovery', contextId: 'recovery' });
    expect(text({ goals: [limit, walk, lifts], contexts: [whole] })).toEqual({ text: 'Two sessions a week', goalId: lifts.id });
    expect(text({ goals: [limit, walk], contexts: [whole] })).toEqual({ text: 'Unhurried walk', goalId: walk.id });
    expect(text({ goals: [limit], contexts: [whole] })).toEqual({ text: 'No runs on a sore knee', goalId: limit.id });
    expect(text({ goals: [walk], contexts: [whole] }, 'self')).toEqual({ text: 'Quiet week', contextId: 'quiet-week' });
    expect(text({ goals: [{ ...walk, active: false }] })).toBeUndefined();
  });

  it('carries this year’s intention apart from it', () => {
    const intention = goal('Walk somewhere new each month', 'health', { intentionYear: 2027 });
    expect(detail('health', { profile: profile({ goals: [intention, goal('Old one', 'health', { intentionYear: 2026 })] }) }).intention).toEqual({
      text: 'Walk somewhere new each month',
      year: 2027,
      goalId: intention.id,
    });
    expect(detail('health', { profile: profile({ goals: [walk] }) }).intention).toBeUndefined();
  });
});

describe('the days', () => {
  it('are some, planned or none, and a day that is both is what happened', () => {
    const evidence = [
      fact('a', '2027-01-09 09:00', ['self']),
      fact('p', '2027-01-09 18:00', ['self'], { kind: 'planned' }),
      fact('q', '2027-01-11 18:00', ['self'], { kind: 'planned' }),
    ];
    const { week } = detail('self', { evidence });
    expect(week.map(cell => cell.state)).toEqual(['none', 'none', 'none', 'some', 'none', 'planned', 'none']);
    expect(week[3].refs).toEqual(['pulse:a']);
  });

  it('follow the local calendar where a day is 23 hours long', () => {
    const newYork = profile({ preferences: preferences({ timeZone: 'America/New_York' }) });
    // Clocks went forward on Sunday 14 March. 23:30 on the Saturday is 04:30Z on the Sunday.
    const late: Evidence = { ref: 'pulse:late', areas: ['self'], observedAt: Date.parse('2027-03-14T04:30:00Z'), kind: 'reported' };
    const first: Evidence = { ref: 'pulse:first', areas: ['self'], observedAt: Date.parse('2027-03-15T03:30:00Z'), kind: 'reported' };
    const { week } = lightDetail(
      { ...input(Date.parse('2027-03-16T16:00:00Z')), profile: newYork, evidence: [late, first] },
      'self'
    );
    expect(week.filter(cell => cell.state === 'some').map(cell => cell.day)).toEqual(['2027-03-13', '2027-03-14']);
  });
});

describe('the sources', () => {
  it('are newest first, with what is due at the time it is due', () => {
    const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
    const evidence = [fact('old', '2027-01-08 09:00', ['health']), fact('new', '2027-01-12 09:00', ['health'])];
    const commitments = [commitment('Clinic form', { areas: ['health'], dueMs: sgt('2027-01-12 12:00') })];
    expect(detail('health', { evidence, commitments, calendar: calendar([gym]) }).sources.map(item => [item.label, item.kind])).toEqual([
      ['Gym', 'planned'],
      ['Clinic form', 'commitment'],
      ['new', 'reported'],
      ['old', 'reported'],
    ]);
  });
});

describe('a comparison', () => {
  /** One fact a day over a run of days before today, each measured. */
  function daily(
    from: number,
    to: number,
    value: number,
    unit: 'minutes' | 'kcal' | 'proteinG' = 'minutes',
    overrides: Partial<Evidence> = {}
  ): Evidence[] {
    return Array.from({ length: from - to + 1 }, (_, index) => {
      const day = addDays(TODAY, -(from - index));
      return fact(`${unit}-${day}`, `${day} 08:00`, ['health'], {
        tags: { activity: unit === 'minutes' ? 'walk' : 'meal' },
        measure: { unit, value, quality: 'stated' },
        ...overrides,
      });
    });
  }
  const comparison = (evidence: Evidence[]) => detail('health', { evidence }).comparison;

  it('sets this week’s finished days beside earlier full weeks, in one unit', () => {
    expect(comparison([...daily(27, 7, 30), ...daily(6, 1, 45)])).toBe('45 min a day this week, beside 30 min across 3 earlier full weeks.');
    expect(comparison([...daily(13, 7, 450), ...daily(6, 1, 420)])).toBe('7h a day this week, beside 7h 30m across 1 earlier full week.');
  });

  it('says how much of this week it rests on', () => {
    expect(comparison([...daily(13, 7, 30), ...daily(4, 1, 45)])).toBe(
      '45 min a day over the 4 days recorded in full this week, beside 30 min across 1 earlier full week.'
    );
  });

  it('is not made from too little', () => {
    expect(comparison([])).toBeNull();
    // Three days this week is not a week.
    expect(comparison([...daily(27, 7, 30), ...daily(3, 1, 45)])).toBeNull();
    // One blank day in each earlier week, and none of them is a full week.
    const gaps = daily(27, 7, 30).filter(item => ![24, 17, 10].some(back => item.ref.endsWith(addDays(TODAY, -back))));
    expect(comparison([...gaps, ...daily(6, 1, 45)])).toBeNull();
    // Notes with no measure can be counted, and a count of notes is not a comparison.
    expect(comparison(daily(27, 1, 0).map(item => ({ ...item, measure: undefined })))).toBeNull();
  });

  it('leaves today out: it is not over', () => {
    const today = fact('today', '2027-01-12 08:00', ['health'], { measure: { unit: 'minutes', value: 5, quality: 'stated' } });
    expect(comparison([...daily(13, 7, 30), ...daily(6, 1, 45), today])).toBe(
      '45 min a day this week, beside 30 min across 1 earlier full week.'
    );
  });

  it('treats a meal nobody could size as unknown, and never as nothing', () => {
    const meals = [...daily(13, 7, 2000, 'kcal'), ...daily(6, 1, 1800, 'kcal')];
    expect(comparison(meals)).toBe('1,800 kcal a day this week, beside 2,000 kcal across 1 earlier full week.');
    const unsized = (back: number) =>
      fact(`unsized-${back}`, `${addDays(TODAY, -back)} 20:00`, ['health'], { tags: { activity: 'meal' } });
    // The day it was on is no longer recorded in full. It does not become a light day.
    expect(comparison([...meals, unsized(2)])).toBe(
      '1,800 kcal a day over the 5 days recorded in full this week, beside 2,000 kcal across 1 earlier full week.'
    );
    expect(comparison([...meals, unsized(9)])).toBeNull();
    // A walk noted on the same day is not a missing meal.
    const walk = fact('walk', `${addDays(TODAY, -2)} 18:00`, ['health'], { tags: { activity: 'walk' } });
    expect(comparison([...meals, walk])).toBe(comparison(meals));
  });

  it('says "about" as soon as any of it was estimated', () => {
    const guess = { measure: { unit: 'kcal' as const, value: 1810, quality: 'estimated' as const } };
    expect(comparison([...daily(13, 7, 2000, 'kcal'), ...daily(6, 1, 0, 'kcal', guess)])).toBe(
      'About 1,810 kcal a day this week, beside 2,000 kcal across 1 earlier full week.'
    );
  });

  it('does not add a corrected total to the figures it may already include', () => {
    const meals = [...daily(13, 7, 2000, 'kcal'), ...daily(6, 1, 1800, 'kcal')];
    const day = addDays(TODAY, -3);
    const total = fact('total', `${day} 21:00`, ['health'], {
      kind: 'corrected',
      measure: { unit: 'kcal', value: 2400, quality: 'stated' },
    });
    expect(comparison([...meals, total])).toBe(
      '1,800 kcal a day over the 5 days recorded in full this week, beside 2,000 kcal across 1 earlier full week.'
    );
    const linked = { ...total, supersedes: `pulse:kcal-${day}` };
    expect(comparison([...meals, linked])).toBe('1,900 kcal a day this week, beside 2,000 kcal across 1 earlier full week.');
  });

  it('counts one occurrence once however many places it was recorded in', () => {
    const base = [...daily(13, 7, 30), ...daily(6, 1, 45)];
    const twice = base.map(item => ({ ...item, ref: `${item.ref}-again`, sameAs: item.ref }));
    expect(comparison([...base, ...twice])).toBe(comparison(base));
  });

  it('reads protein in grams', () => {
    expect(comparison([...daily(13, 7, 90, 'proteinG'), ...daily(6, 1, 100, 'proteinG')])).toBe(
      '100 g protein a day this week, beside 90 g protein across 1 earlier full week.'
    );
  });
});

describe('every light', () => {
  it('says in its detail what it shows on the water', () => {
    const now = input(NOW, {
      evidence: [
        fact('a', '2027-01-11 09:00', ['health', 'family']),
        report('s', '2027-01-10 09:00', ['work'], { stance: 'strain' }),
        report('r', '2027-01-10 09:00', ['self'], { stance: 'rest' }),
      ],
    });
    const { lights } = project(now);
    for (const area of AREAS) expect(lightDetail(now, area).state).toBe(lights[area].state);
  });
});
