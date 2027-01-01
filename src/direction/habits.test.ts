/**
 * Habits: what one day answers, what runs through several, and what a month
 * held. Every profile and every day here is invented.
 */

import { describe, expect, it } from 'vitest';

import { context, fact, goal, profile, sgt } from './fixtures';
import { habit, moment, note, read, span, tap } from './habitFixtures';
import type { HabitDay, Observation } from './habitTypes';
import { askOf, askedOn, habitKind, hearsNotes, isHabit, readHabits, sourcesOf } from './habits';
import { habitMonth, habitSummaries } from './habitView';
import { lightDetail } from './detail';
import { project } from './project';
import { streakOf } from './runs';
import type { Goal } from './types';

const TODAY = '2027-01-12';
const NOW = `${TODAY} 21:00`;
const daily = { cadence: { count: 1, per: 'day' as const } };
const weekly = (count: number, unit?: string) => ({ cadence: { count, per: 'week' as const, ...(unit ? { unit } : {}) } });

const dayOf = (one: Goal, said: Observation[], day = TODAY, now = NOW): HabitDay => read(now, one, said).habit.on(day).shown;
const streak = (one: Goal, said: Observation[], now = NOW, weekStart?: number) => {
  const { habit: counted, book } = read(now, one, said, weekStart);
  return streakOf(counted, book);
};
const taps = (id: string, days: string[], state?: Observation['state']) => days.map(day => tap(id, day, state));

describe('whether a goal is a habit, which one definition answers for everything', () => {
  it('is one with a criterion, an outcome, a schedule, or sources that allow something', () => {
    for (const given of [daily, { measure: { unit: 'hours', atLeast: 8 } }, { outcome: true }, { days: [1] }, { kind: 'limit' as const, limit: { max: 2, per: 'week' as const } }]) {
      const one = goal('x', 'self', given);
      expect(isHabit(one)).toBe(true);
      expect(sourcesOf(one)).toEqual({ manual: true, pulse: 'ask' });
    }
    expect(isHabit(goal('x', 'self', { sources: { manual: false, pulse: 'ask' } }))).toBe(true);
  });

  it('leaves a sentence a sentence: no row, no circle, nothing a note may say for it', () => {
    for (const one of [goal('Be kind', 'self'), goal('Be kind', 'self', { name: 'Kind', sources: { manual: false, pulse: 'off' } })]) {
      expect(isHabit(one)).toBe(false);
      expect(hearsNotes(one)).toBe(false);
      const detail = lightDetail(moment(NOW, [one], []), 'self');
      expect(detail.habits).toEqual([]);
      expect(detail.sentences).toEqual([{ goalId: 'be-kind', text: 'Be kind' }]);
    }
  });

  it('makes an outcome only of what the owner called one', () => {
    expect(habitKind(habit('whittle'))).toBe('qualitative');
    expect(habitKind(habit('whittle', { outcome: true }))).toBe('outcome');
    expect(askOf(habit('whittle', { days: [1, 2, 3, 4, 5] }))).toMatchObject({ kind: 'target', per: 'day' });
  });

  it('is asked on its own days, from the day it starts', () => {
    const one = habit('whittle', { days: [2], startDay: '2027-01-12' });
    expect(['2027-01-05', '2027-01-12', '2027-01-13', '2027-01-19'].map(day => askedOn(one, day))).toEqual([false, true, false, true]);
  });
});

describe('one day', () => {
  const whittle = habit('whittle', daily);

  it('is unknown, excused, or ahead, and never a miss by itself', () => {
    expect(dayOf(whittle, [])).toEqual({ day: TODAY, status: 'unknown', times: 0, sources: [], checkedByHand: false });
    expect(dayOf(habit('whittle', { days: [6] }), []).status).toBe('excused');
    expect(dayOf(whittle, [tap('whittle', '2027-01-13')], '2027-01-13').status).toBe('future');
  });

  it('a tap and a note are one day, and taking the tap back leaves the note with its source', () => {
    const both = dayOf(whittle, [tap('whittle', TODAY), note('n1', 'whittle', TODAY, { wording: 'whittled in early' })]);
    expect(both).toMatchObject({ status: 'confirmed', times: 1, checkedByHand: true });
    expect(both.sources.map(({ label }) => label)).toEqual(['You checked it', 'From a note at 08:14']);
    const left = dayOf(whittle, [note('n1', 'whittle', TODAY, { wording: 'whittled in early' })]);
    expect(left).toMatchObject({ status: 'confirmed', times: 1, checkedByHand: false });
    expect(left.sources).toMatchObject([{ source: 'pulse', wording: 'whittled in early', observationId: `p:n1:whittle:${TODAY}` }]);
  });

  it('goes by the owner’s last word, and by theirs over a connected source', () => {
    const at = (state: Observation['state'], time: string, id: string) => note(id, 'whittle', TODAY, { state, assertedAtMs: sgt(`${TODAY} ${time}`) });
    expect(dayOf(whittle, [tap('whittle', TODAY, 'done', '09:00'), at('missed', '12:00', 'a')]).status).toBe('missed');
    expect(dayOf(whittle, [tap('whittle', TODAY, 'done', '19:00'), at('missed', '12:00', 'a')]).status).toBe('confirmed');
    const connected: Observation = { id: 'c:watch:1', goalId: 'whittle', day: TODAY, state: 'done', source: 'connected', assertedAtMs: sgt(NOW) };
    expect(dayOf(whittle, [at('missed', '12:00', 'a'), connected]).status).toBe('missed');
  });

  it('counts the same assertion, and two accounts of one event, once', () => {
    const ferry = habit('ferry', weekly(3));
    const one = note('a', 'ferry', TODAY, { times: 1, sameAs: 'cal:lane' });
    expect(dayOf(ferry, [one, { ...one }]).times).toBe(1);
    expect(dayOf(ferry, [one, note('b', 'ferry', TODAY, { times: 1, sameAs: 'cal:lane' })]).times).toBe(1);
    expect(dayOf(ferry, [one, note('b', 'ferry', TODAY, { times: 1 })]).times).toBe(2);
    expect(dayOf(ferry, [one, tap('ferry', TODAY)]).times).toBe(1);
  });

  it('compares an amount in the goal’s own unit only, and lets no guess decide', () => {
    const loom = habit('loom', { measure: { unit: 'hours', atLeast: 8 } });
    const wove = (value: number, more: object = {}, unit = 'hours') =>
      dayOf(loom, [note('a', 'loom', TODAY, { amount: { value, unit, quality: 'stated', ...more } })]);
    expect(wove(8).status).toBe('confirmed');
    expect(wove(5)).toMatchObject({ status: 'unknown', partial: { have: 5, of: 8, unit: 'hours' } });
    expect(wove(5, { total: true }).status).toBe('missed');
    expect(wove(9, { quality: 'estimated' })).toMatchObject({ status: 'unknown', amount: { value: 9, quality: 'estimated' } });
    expect(wove(480, {}, 'minutes')).toMatchObject({ status: 'unknown' });
  });

  it('adds parts up, and lets a stated total stand for what came before it', () => {
    const rope = habit('rope', { kind: 'limit', measure: { unit: 'metres', atMost: 500 } });
    const laid = (id: string, value: number, time: string, more: object = {}) =>
      note(id, 'rope', TODAY, { assertedAtMs: sgt(`${TODAY} ${time}`), amount: { value, unit: 'metres', quality: 'stated', ...more } });
    const parts = [laid('a', 600, '08:00'), laid('b', 700, '13:00')];
    expect(dayOf(rope, parts).amount).toMatchObject({ value: 1300 });
    const total = laid('c', 1500, '15:00', { quality: 'corrected', total: true });
    expect(dayOf(rope, [...parts, total]).amount).toMatchObject({ value: 1500, quality: 'corrected' });
    expect(dayOf(rope, [...parts, total, laid('d', 400, '19:00')]).amount).toMatchObject({ value: 1900 });
  });

  it('is excused while the owner eases its area, and not while they ease another', () => {
    const on = (areas: Goal['area'][]) =>
      readHabits({
        nowMs: sgt(NOW),
        profile: profile({ goals: [whittle], contexts: [context('Rest', '2027-01-10', '2027-01-14', { effect: 'ease', areas })] }),
      }).habits[0].on(TODAY).shown.status;
    expect([on(['health']), on([]), on(['work'])]).toEqual(['excused', 'excused', 'unknown']);
  });
});

describe('runs', () => {
  const whittle = habit('whittle', daily);
  // Twenty-three days to the 9th, then two nobody spoke of.
  const before = taps('whittle', span('2026-12-18', '2027-01-09'));

  it('keeps 23 in sight across two unknown days, and makes 26 of it when they are spoken for', () => {
    expect(streak(whittle, before)).toEqual({ unit: 'day', current: 0, last: { length: 23, from: '2026-12-18', to: '2027-01-09', endedBy: 'unknown' } });
    expect(streak(whittle, [...before, tap('whittle', TODAY)])).toMatchObject({ current: 1, last: { length: 23 } });
    const all = streak(whittle, [...before, ...taps('whittle', span('2027-01-10', TODAY))]);
    expect(all).toEqual({ unit: 'day', current: 26, currentFrom: '2026-12-18', currentTo: TODAY });
  });

  it('is never bridged over a real miss', () => {
    const said = [...before, ...taps('whittle', ['2027-01-10', TODAY]), tap('whittle', '2027-01-11', 'missed')];
    expect(streak(whittle, said)).toEqual({ unit: 'day', current: 1, currentFrom: TODAY, currentTo: TODAY });
  });

  it('leaves today open, and goes through a day off without counting it', () => {
    expect(streak(whittle, taps('whittle', span('2027-01-08', '2027-01-11'))).current).toBe(4);
    const weekdays = habit('whittle', { days: [1, 2, 3, 4, 5] });
    expect(streak(weekdays, taps('whittle', ['2027-01-07', '2027-01-08', '2027-01-11'])).current).toBe(3);
  });

  it('counts for a habit with no number as for any other', () => {
    expect(streak(habit('whittle'), taps('whittle', span('2027-01-10', TODAY)))).toMatchObject({ unit: 'day', current: 3 });
  });

  it('counts weeks in the owner’s own, and days apart from sessions', () => {
    // Three sessions on two dates.
    const said = [note('a', 'ferry', '2027-01-03', { times: 2 }), note('b', 'ferry', '2027-01-04', { times: 1 })];
    expect(streak(habit('ferry', weekly(3)), said, NOW, 7).current).toBe(1); // Sunday and Monday are one week
    expect(streak(habit('ferry', weekly(3)), said, NOW, 1).current).toBe(0);
    expect(streak(habit('ferry', weekly(3, 'days')), said, NOW, 7).current).toBe(0);
  });

  it('counts months, with the present one open', () => {
    const visit = habit('visit', { cadence: { count: 1, per: 'month' } });
    expect(streak(visit, taps('visit', ['2026-11-30', '2026-12-01']))).toMatchObject({ unit: 'month', current: 2, currentFrom: '2026-11-01' });
  });

  it('a week short with a day unspoken for is unknown, and short with none is a miss', () => {
    const ferry = habit('ferry', weekly(2, 'days'));
    const good = taps('ferry', ['2026-12-29', '2026-12-31']);
    expect(streak(ferry, good, '2027-01-12 09:00').last).toMatchObject({ length: 1, endedBy: 'unknown' });
    expect(streak(ferry, [...good, ...taps('ferry', span('2027-01-04', '2027-01-10'), 'missed')]).last).toMatchObject({ length: 1, endedBy: 'missed' });
  });
});

describe('ceilings', () => {
  const none = habit('sweets', { name: 'Sweets', kind: 'limit', limit: { max: 0, per: 'day' } });
  const clear = taps('sweets', span('2027-01-05', '2027-01-09'), 'missed');

  it('a daily zero runs in clear days, stops at a blank, breaks on one, and starts again', () => {
    expect(streak(none, clear, '2027-01-09 21:00').current).toBe(5);
    expect(streak(none, clear, '2027-01-11 21:00')).toMatchObject({ current: 0, last: { length: 5, endedBy: 'unknown' } });
    const broken = [...clear, tap('sweets', '2027-01-10')];
    expect(streak(none, broken, '2027-01-10 21:00')).toMatchObject({ current: 0, last: { length: 5, endedBy: 'missed' } });
    expect(streak(none, [...broken, tap('sweets', '2027-01-11', 'missed')], '2027-01-11 21:00')).toMatchObject({ current: 1 });
  });

  it('says its clear days and, apart, what happened, and never what is left', () => {
    const said = [...clear, tap('sweets', '2027-01-10'), tap('sweets', TODAY, 'missed')];
    const { book } = read(NOW, none, said);
    const month = habitMonth(book, 'sweets', '2027-01');
    expect(month?.counts).toEqual({ days: 1, times: 1, missed: 6 });
    expect(month?.facts).toEqual(['Sweets: six clear days this month.', 'It happened on one day.']);
    const [row] = habitSummaries(book, 'health');
    expect(row).toMatchObject({ kind: 'ceiling', checkable: true, month: { missed: 6, days: 1 }, today: { status: 'missed', checkedByHand: true } });
    expect(row.period).not.toHaveProperty('of');
    expect(month?.days.flatMap(({ sources }) => sources.map(({ label }) => label)).slice(-2)).toEqual(['You said it happened', 'You said it was clear']);
  });

  it('of two a week: an unknown week earns nothing, a covered one is kept, and a breach is one', () => {
    const two = habit('late', { kind: 'limit', limit: { max: 2, per: 'week', unit: 'days' } });
    const covered = [...taps('late', span('2026-12-21', '2026-12-25'), 'missed'), ...taps('late', ['2026-12-26', '2026-12-27'])];
    expect(streak(two, covered)).toMatchObject({ current: 0, last: { length: 1, from: '2026-12-21', endedBy: 'unknown' } });
    const breach = taps('late', ['2026-12-28', '2026-12-29', '2026-12-30']);
    expect(streak(two, [...covered, ...breach]).last).toMatchObject({ length: 1, endedBy: 'missed' });
    expect(streak(two, [...covered, ...breach.slice(0, 2)]).last).toMatchObject({ endedBy: 'unknown' });
  });
});

describe('a month', () => {
  it('is every real day of it, with days and times apart', () => {
    const ferry = habit('ferry', { ...weekly(3), name: 'Ferry' });
    const said = [note('a', 'ferry', '2027-01-04', { times: 2 }), note('b', 'ferry', '2027-01-08', { times: 1 }), tap('ferry', '2026-11-20')];
    const { book } = read(NOW, ferry, said, 7);
    const month = habitMonth(book, 'ferry', '2027-01');
    expect(month).toMatchObject({ firstWeekday: 5, weekStart: 7, counts: { days: 2, times: 3, missed: 0 }, hasPrevious: true, hasNext: false });
    expect(month?.days).toHaveLength(31);
    expect(month?.facts).toEqual(['Ferry: two days recorded this month.', 'Three times in all.']);
    expect(habitMonth(book, 'ferry', '2026-12')).toMatchObject({ facts: [], hasPrevious: true, hasNext: true });
    expect(habitMonth(book, 'ferry', '2026-11')).toMatchObject({ counts: { days: 1 }, hasPrevious: false });
    expect(habitMonth(book, 'nobody', '2027-01')).toBeNull();
    expect(habitMonth(book, 'ferry', 'soon')).toBeNull();
  });

  it('adds hours up where the goal does, and days at the loom never', () => {
    const wove = (id: string, one: Goal) => habitMonth(read(NOW, one, ['2027-01-04', '2027-01-05'].map(day => note(day, id, day, { amount: { value: 8, unit: 'hours', quality: 'stated' } }))).book, id, '2027-01');
    expect(wove('deep', habit('deep', weekly(10, 'hours')))?.amount).toEqual({ value: 16, unit: 'hours', estimated: false });
    expect(wove('loom', habit('loom', { measure: { unit: 'hours', atLeast: 8 } }))).not.toHaveProperty('amount');
  });

  it('gives the runs that touch it', () => {
    const { book } = read(NOW, habit('whittle', daily), taps('whittle', ['2026-12-31', '2027-01-01', '2027-01-05']));
    expect(habitMonth(book, 'whittle', '2027-01')?.runs).toEqual([
      { from: '2026-12-31', to: '2027-01-01' },
      { from: '2027-01-05', to: '2027-01-05' },
    ]);
  });
});

describe('a sheet', () => {
  it('lists what matters most first, in real units', () => {
    const goals = [habit('b', { importance: 'nice' }), habit('a', { ...weekly(3), importance: 'essential' }), habit('c', { days: [6] })];
    const rows = habitSummaries(readHabits({ nowMs: sgt(NOW), profile: profile({ goals }), observations: [tap('a', '2027-01-11')] }), 'health');
    expect(rows.map(({ goalId, checkable, cadenceWords }) => [goalId, checkable, cadenceWords])).toEqual([
      ['a', true, '3 a week'],
      ['c', false, 'Saturdays'],
      ['b', true, null],
    ]);
    expect(rows[0].period).toMatchObject({ have: 1, of: 3, per: 'week', unit: 'times' });
    expect(rows[2].period).toBeUndefined();
  });
});

describe('a goal from before goals could be habits', () => {
  const old = goal('Carve', 'health', weekly(3));
  const wide = ['2027-01-08', '2027-01-09', '2027-01-10'].map(day => fact(`n-${day}`, `${day} 09:00`, ['health']));
  const at = (said: Observation[], one: Goal = old) => moment(NOW, [one], said, { evidence: wide });
  const state = (said: Observation[], one?: Goal) => project(at(said, one)).lights.health.state;

  it('is a habit, is still met as it was, and gets no day, month or run from that', () => {
    expect(state([])).toBe('enough');
    const [row] = lightDetail(at([]), 'health').habits ?? [];
    expect(row).toMatchObject({ checkable: true, today: { status: 'unknown' }, month: { days: 0 }, streak: { current: 0 }, period: { have: 0 } });
    expect(project(at([])).levels?.health.contributions[0]).toMatchObject({ value: 0.5, basis: 'neutral' });
  });

  it('is counted by what is said of it and nothing else from the first thing said', () => {
    expect(state([tap('carve', '2027-01-11')])).toBe('some');
    expect(state(taps('carve', ['2027-01-08', '2027-01-10', '2027-01-11']))).toBe('enough');
  });

  it('is not met by what was said about some other goal', () => {
    const goals = [old, habit('whistle', { ...daily, importance: 'nice' })];
    const said = taps('whistle', ['2027-01-09', '2027-01-10', '2027-01-11']);
    expect(project(moment(NOW, goals, said)).lights.health.state).toBe('some');
  });
});

describe('coming back', () => {
  it('to a fresh profile, an empty one, or after ten days, finds nothing owed', () => {
    for (const answer of [project(moment(NOW, [], [])), project(moment(NOW, [habit('whittle', daily)], taps('whittle', span('2026-12-28', '2027-01-02'))))]) {
      for (const area of ['health', 'work', 'family', 'build', 'self'] as const) {
        expect(answer.lights[area].state).not.toBe('attention');
        expect(answer.levels?.[area].brightness).toBeGreaterThanOrEqual(0.65);
      }
    }
    expect(streak(habit('whittle', daily), taps('whittle', span('2026-12-28', '2027-01-02')))).toMatchObject({ current: 0, last: { length: 6 } });
  });
});
