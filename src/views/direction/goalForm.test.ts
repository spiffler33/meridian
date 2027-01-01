/**
 * What the goal editor asks to be written: everything it can say, and nothing
 * that was not changed.
 */

import { describe, expect, it } from 'vitest';

import { isHabit } from '../../direction';
import { habitKind } from '../../direction/habits';
import type { Goal } from '../../direction/types';
import { seedGoal } from './fakeGateway';
import type { GoalForm } from './goalForm';
import { NEW_FORM, draftOf, enoughWords, formOf, problemsIn } from './goalForm';

const YEAR = 2027;
const goal = (parts: Partial<Goal> = {}): Goal => seedGoal({ id: 'g', area: 'build', text: 'Sand the oars', kind: 'wish', ...parts });
const made = (form: Partial<GoalForm>) =>
  draftOf({ form: { ...NEW_FORM, name: 'Oars', ...form }, area: 'build', year: YEAR, scope: 'journal' });
const edited = (was: Goal, form: Partial<GoalForm>) =>
  draftOf({ form: { ...formOf(was, YEAR), ...form }, goal: was, area: was.area, year: YEAR, scope: was.scope });
/** What was asked for, without the parts every draft carries. */
const asked = (draft: object) =>
  Object.fromEntries(Object.entries(draft).filter(([key]) => !['id', 'area', 'scope', 'kind', 'text'].includes(key)));

describe('a name and nothing else', () => {
  it('is a habit: counted when it happens, tapped, and asked about by notes', () => {
    expect(made({ name: ' Oars ' })).toEqual({
      area: 'build',
      kind: 'wish',
      text: 'Oars',
      name: 'Oars',
      scope: 'journal',
      cadence: null,
      limit: null,
      measure: null,
      outcome: null,
      sources: { manual: true, pulse: 'ask' },
    });
  });
});

describe('what enough is', () => {
  const NONE = { cadence: null, limit: null, measure: null, outcome: null };
  const cases: [string, Partial<GoalForm>, object, string][] = [
    ['times a week', { enough: 'often', count: '3' }, { ...NONE, cadence: { count: 3, per: 'week', unit: null } }, '3 a week'],
    ['days a month', { enough: 'often', count: '6', counted: 'days', per: 'month' }, { ...NONE, cadence: { count: 6, per: 'month', unit: 'days' } }, '6 days a month'],
    // There is only one day in a day.
    ['once a day', { enough: 'often', count: '1', counted: 'days', per: 'day' }, { ...NONE, cadence: { count: 1, per: 'day', unit: 'days' } }, 'Every day'],
    ['so much a day', { enough: 'amount', count: '30', unit: ' minutes ', per: 'day' }, { ...NONE, measure: { unit: 'minutes', atLeast: 30 } }, 'At least 30 minutes a day'],
    ['so much a week', { enough: 'amount', count: '4.5', unit: 'hours' }, { ...NONE, cadence: { count: 4.5, per: 'week', unit: 'hours' } }, '4.5 hours a week'],
    ['no more than so much', { enough: 'amount', bound: 'most', count: '40', unit: 'pages', per: 'day' }, { ...NONE, limit: { max: 40, per: 'day', unit: 'pages', cap: null } }, 'At most 40 pages a day'],
    ['a boundary', { enough: 'limit', count: '2', counted: 'days' }, { ...NONE, limit: { max: 2, per: 'week', unit: 'days', cap: null } }, 'At most 2 days a week'],
    ['none at all', { enough: 'limit', count: '0', per: 'day' }, { ...NONE, limit: { max: 0, per: 'day', unit: null, cap: null } }, 'Not at all'],
    ['an outcome', { enough: 'once' }, { ...NONE, outcome: true }, 'Doing it'],
  ];

  it.each(cases)('%s', (_, form, fields, words) => {
    const whole = { ...NEW_FORM, name: 'Oars', ...form };
    expect(problemsIn(whole)).toEqual({});
    expect(made(form)).toMatchObject(fields);
    expect(made(form).kind).toBe((fields as { limit: unknown }).limit === null ? 'wish' : 'limit');
    expect(enoughWords(whole, undefined)).toBe(words);
  });

  it('only words is no habit, and is fed by nothing', () => {
    expect(made({ enough: 'words' })).not.toHaveProperty('sources');
    expect(asked(edited(goal({ sources: { manual: true, pulse: 'ask' }, days: [1] }), { enough: 'words' }))).toEqual({
      ...NONE,
      sources: null,
      days: null,
    });
  });
});

describe('a goal that is only looked at', () => {
  it.each<[string, Partial<Goal>]>([
    ['one from before habits', { cadence: { count: 3, per: 'week' } }],
    ['a sentence', {}],
    ['a limit', { kind: 'limit', limit: { max: 2, per: 'week' } }],
    ['a pinned amount', { kind: 'limit', measure: { unit: 'pages', atMost: 40 } }],
    ['sessions that have to come to something', { cadence: { count: 3, per: 'week' }, measure: { unit: 'minutes', atLeast: 30 } }],
    ['a range', { measure: { unit: 'hours', atLeast: 2, atMost: 4 } }],
    ['everything', { name: 'Oars', aliases: ['rowing'], importance: 'nice', days: [1, 3], startDay: '2027-01-04', outcome: true, intentionYear: 2027, counts: { habits: ['a'], activities: ['b'] }, sources: { manual: false, pulse: 'direct' } }],
  ])('%s asks for nothing', (_, parts) => {
    const was = goal(parts);
    expect(problemsIn(formOf(was, YEAR))).toEqual({});
    const draft = edited(was, {});
    expect(asked(draft)).toEqual({});
    expect(draft).toMatchObject({ id: 'g', kind: was.kind, text: was.text });
  });

  it('keeps what the form has no control for until another is chosen, and says what it is', () => {
    const was = goal({ cadence: { count: 3, per: 'week' }, measure: { unit: 'minutes', atLeast: 30 } });
    expect(formOf(was, YEAR).enough).toBe('asIs');
    expect(enoughWords(formOf(was, YEAR), was)).toBe('3 a week, at least 30 minutes a day');
    expect(asked(edited(was, { name: 'Oars' }))).toEqual({ name: 'Oars' });
    expect(asked(edited(was, { enough: 'often', count: '2' }))).toMatchObject({ cadence: { count: 2, per: 'week' }, measure: null });
  });

  it('never clears another year’s intention', () => {
    const was = goal({ intentionYear: 2026 });
    expect(edited(was, { name: 'Oars' })).not.toHaveProperty('intentionYear');
    expect(edited(was, { intention: true }).intentionYear).toBe(2027);
  });
});

describe('a change', () => {
  it('of one thing is one thing', () => {
    const was = goal({ name: 'Oars', cadence: { count: 3, per: 'week' } });
    expect(asked(edited(was, { days: [3, 1] }))).toEqual({ days: [1, 3] });
    expect(asked(edited(was, { days: [1, 2, 3, 4, 5, 6, 7] }))).toEqual({ days: null });
    expect(asked(edited(was, { importance: 'nice' }))).toEqual({ importance: 'nice' });
    expect(asked(edited(was, { aliases: ' rowing\n\nthe boat\nrowing ' }))).toEqual({ aliases: ['rowing', 'the boat'] });
    expect(asked(edited(was, { oldHabits: ['old'] }))).toEqual({ oldHabits: ['old'] });
  });

  it('of importance protects what is essential, and a boundary stays one', () => {
    const was = goal({ cadence: { count: 3, per: 'week' } });
    expect(edited(was, { importance: 'essential' }).kind).toBe('commitment');
    expect(edited({ ...was, kind: 'commitment' }, { importance: 'nice' }).kind).toBe('wish');
    const limit = goal({ kind: 'limit', limit: { max: 1, per: 'day' } });
    expect(edited(limit, { importance: 'essential' }).kind).toBe('limit');
    expect(edited(limit, { enough: 'often' }).kind).toBe('wish');
  });

  it('of the name leaves the owner’s sentence, and carries one that was only the name', () => {
    expect(edited(goal({ name: 'Oars' }), { name: 'The oars' })).toMatchObject({ name: 'The oars', text: 'Sand the oars' });
    expect(edited(goal({ name: 'Oars', text: 'Oars' }), { name: 'The oars' })).toMatchObject({ name: 'The oars', text: 'The oars' });
    expect(edited(goal(), { name: '' }).text).toBe('Sand the oars');
  });

  it('of a sentence into something counted makes it a habit and keeps every word', () => {
    const was = goal();
    expect(isHabit(was)).toBe(false);
    const draft = edited(was, { enough: 'happens' });
    expect(draft).toMatchObject({ text: 'Sand the oars', sources: { manual: true, pulse: 'ask' } });
    expect(habitKind({ ...was, sources: draft.sources ?? undefined })).toBe('qualitative');
  });
});

describe('what stands in the way', () => {
  const problems = (form: Partial<GoalForm>) => Object.keys(problemsIn({ ...NEW_FORM, name: 'Oars', ...form }));

  it('is said of the field it is in', () => {
    expect(problems({ name: '  ' })).toEqual(['name']);
    expect(problems({ name: '', words: 'Sand the oars' })).toEqual([]);
    for (const count of ['', 'three', '0', '1.5', '1001']) expect(problems({ enough: 'often', count })).toEqual(['count']);
    expect(problems({ enough: 'limit', count: '0' })).toEqual([]);
    expect(problems({ enough: 'amount', count: '1.5', unit: '' })).toEqual(['unit']);
    // The two the app counts by itself are not an amount of anything.
    expect(problems({ enough: 'amount', count: '1.5', unit: 'days' })).toEqual(['unit']);
    expect(problems({ enough: 'amount', count: '-1', unit: 'pages' })).toEqual(['count']);
    expect(problems({ manual: false, notes: 'off' })).toEqual(['sources']);
    expect(problems({ startDay: '2027-02-30' })).toEqual(['startDay']);
    expect(problems({ aliases: Array.from({ length: 13 }, (_, at) => `name ${at}`).join('\n') })).toEqual(['aliases']);
  });

  it('is not looked for where nobody would see it', () => {
    expect(problems({ enough: 'happens', count: 'three' })).toEqual([]);
    expect(problems({ enough: 'words', manual: false, notes: 'off' })).toEqual([]);
  });
});
