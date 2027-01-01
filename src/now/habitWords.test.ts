/**
 * What a habit's numbers are called, and what is never said about them.
 */

import { describe, expect, it } from 'vitest';

import { DAY_STATUS_WORDS } from '../direction/habitTypes';
import type { DayStatus, HabitDay, HabitSummary, Streak } from '../direction/habitTypes';
import {
  addMonths,
  beforeWords,
  besideWords,
  countWords,
  dayAmountWords,
  dayWords,
  keptDays,
  keptWords,
  monthTitle,
  periodWords,
  rowFacts,
  runWords,
  spanWords,
  statusWords,
  sumWords,
  timesWords,
} from './habitWords';

const day = (status: DayStatus, more: Partial<HabitDay> = {}): HabitDay => ({
  day: '2027-01-12',
  status,
  times: status === 'confirmed' ? 1 : 0,
  sources: [],
  checkedByHand: false,
  ...more,
});

const habit = (more: Partial<HabitSummary> = {}): HabitSummary => ({
  goalId: 'g',
  area: 'health',
  title: 'Harbour swim',
  kind: 'target',
  importance: 'important',
  cadenceWords: '3 a week',
  checkable: true,
  today: day('unknown'),
  month: { month: '2027-01', days: 0, times: 0 },
  streak: { unit: 'week', current: 0 },
  ...more,
});

const run = (more: Partial<Streak>): Streak => ({ unit: 'day', current: 0, ...more });

describe('months', () => {
  it('are counted through the turn of a year, in both directions', () => {
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -14)).toBe('2025-11');
    expect(monthTitle('2026-12')).toBe('December 2026');
  });

  it('give a span its month once when both ends are in it', () => {
    expect(spanWords('2026-12-06', '2026-12-28')).toBe('6 to 28 December');
    expect(spanWords('2026-12-18', '2027-01-09')).toBe('18 December to 9 January');
    expect(spanWords('2027-01-03', '2027-01-03')).toBe('3 January');
  });
});

describe('a count', () => {
  it('is said the way a person says it', () => {
    expect(countWords(1, 'days')).toBe('1 day');
    expect(countWords(9, 'days')).toBe('9 days');
    expect(countWords(6.5, 'hours')).toBe('6.5 hours');
    expect(countWords(2100, 'kcal')).toBe('2,100 kcal');
    // The owner's own unit is theirs, and is never taken apart.
    expect(countWords(1, 'pages of the log')).toBe('1 pages of the log');
    expect([1, 2, 3].map(timesWords)).toEqual(['once', 'twice', '3 times']);
  });
});

describe('the present period', () => {
  const week = (have: number, more: object = {}) =>
    periodWords(habit({ period: { have, of: 3, per: 'week', unit: 'times', covered: false, ...more } }));

  it('is real units against the target, and never a share of it', () => {
    expect(week(2)).toBe('2 of 3 this week');
    expect(week(3)).toBe('3 of 3 this week');
    expect(week(2, { unit: 'days' })).toBe('2 of 3 days this week');
    expect(week(4.5, { of: 8, unit: 'hours', per: 'day' })).toBe('4.5 of 8 hours today');
  });

  it('past enough is only what it is', () => {
    expect(week(4)).toBe('4 times this week');
    expect(week(5, { unit: 'days' })).toBe('5 days this week');
  });

  it('has nothing to say about none, or about a circle that says it already', () => {
    expect(week(0)).toBeNull();
    expect(week(1, { of: 1, per: 'day', unit: 'days' })).toBeNull();
    expect(periodWords(habit())).toBeNull();
  });

  it('of a ceiling is that it happened, with no number beside it to use up', () => {
    const ceiling = (have: number, covered = false) =>
      periodWords({ kind: 'ceiling', period: { have, per: 'week', unit: 'days', covered } });
    expect(ceiling(1)).toBe('it happened on 1 day this week');
    // None is said by the days that are clear, and never by a nought.
    expect(ceiling(0)).toBeNull();
    expect(ceiling(0, true)).toBeNull();
    // Even where a port sent the limit along, it is not said as one.
    expect(periodWords({ kind: 'ceiling', period: { have: 1, of: 2, per: 'week', unit: 'days', covered: false } })).toBe(
      'it happened on 1 day this week'
    );
    expect(periodWords({ kind: 'ceiling', period: { have: 2, of: 2, per: 'day', unit: 'times', covered: false } })).toBe(
      'it happened twice today'
    );
  });
});

describe('a run', () => {
  it('is in the unit the habit is counted in', () => {
    expect(runWords(run({ current: 5 }))).toBe('5 days in a row');
    expect(runWords(run({ unit: 'week', current: 4 }))).toBe('4 weeks in a row');
    expect(runWords(run({ unit: 'month', current: 3 }))).toBe('3 months in a row');
  });

  it('that stopped is the last one there was, whatever stopped it, with no word about why', () => {
    const last = { length: 23, from: '2026-12-18', to: '2027-01-09' };
    expect(runWords(run({ last: { ...last, endedBy: 'unknown' } }))).toBe('last run 23 days');
    expect(runWords(run({ last: { ...last, endedBy: 'missed' } }))).toBe('last run 23 days');
    // One day begun again does not hide the twenty-three.
    expect(runWords(run({ current: 1, last: { ...last, endedBy: 'unknown' } }))).toBe('last run 23 days');
    expect(runWords(run({ current: 2, last: { ...last, endedBy: 'unknown' } }))).toBe('2 days in a row');
  });

  it('keeps the one before it, and says nothing of what came between', () => {
    const last = { length: 23, from: '2026-12-18', to: '2027-01-09', endedBy: 'unknown' as const };
    expect(beforeWords(run({ current: 2, last }))).toBe('23 before that');
    // While that one is the run being shown there is nothing before it to say.
    expect(beforeWords(run({ current: 1, last }))).toBeNull();
    expect(beforeWords(run({ current: 5 }))).toBeNull();
    expect(beforeWords(run({ current: 5, last: { ...last, length: 1 } }))).toBeNull();
    expect(rowFacts(habit({ month: monthOfDays(11), streak: run({ current: 2, last }) })).history).toEqual([
      '11 days in January',
      '2 days in a row',
      '23 before that',
    ]);
  });

  it('of one, or of none, is not one', () => {
    expect(runWords(run({ current: 1 }))).toBeNull();
    expect(runWords(run({}))).toBeNull();
  });
});

describe('a day', () => {
  it('has the contract’s words for its status, and other ones for what a ceiling counts', () => {
    for (const status of Object.keys(DAY_STATUS_WORDS) as DayStatus[]) {
      expect(statusWords('target', status)).toBe(DAY_STATUS_WORDS[status]);
    }
    expect(statusWords('ceiling', 'confirmed')).toBe('it happened');
    expect(statusWords('ceiling', 'missed')).toBe('clear');
    expect(statusWords('ceiling', 'unknown')).toBe('nothing recorded');
  });

  it('says how much only when that is more than the fact of it', () => {
    expect(dayAmountWords(day('confirmed'))).toBeNull();
    expect(dayAmountWords(day('confirmed', { times: 2 }))).toBe('twice');
    expect(dayAmountWords(day('confirmed', { amount: { value: 45, unit: 'minutes', quality: 'stated' } }))).toBe('45 minutes');
    expect(dayAmountWords(day('confirmed', { amount: { value: 6.5, unit: 'hours', quality: 'estimated' } }))).toBe(
      'about 6.5 hours'
    );
    expect(dayAmountWords(day('unknown'))).toBeNull();
  });
});

describe('the two lines of a row', () => {
  it('begin with what was asked when there is nothing to say yet, and with no nought', () => {
    const facts = rowFacts(habit({ period: { have: 0, of: 3, per: 'week', unit: 'times', covered: false } }));
    expect(facts).toEqual({ now: '3 a week', history: [] });
  });

  it('say how it stands, then the month and the run', () => {
    const facts = rowFacts(
      habit({
        period: { have: 2, of: 3, per: 'week', unit: 'times', covered: false },
        month: { month: '2027-01', days: 9, times: 11 },
        streak: { unit: 'week', current: 4 },
      })
    );
    expect(facts).toEqual({ now: '2 of 3 this week', history: ['9 days in January', '4 weeks in a row'] });
  });

  it('do not repeat “every day” on every row of every day', () => {
    const daily = habit({
      cadenceWords: 'Every day',
      period: { have: 0, of: 1, per: 'day', unit: 'days', covered: false },
      month: monthOfDays(11),
      streak: run({ current: 11 }),
    });
    expect(rowFacts(daily)).toEqual({ now: null, history: ['11 days in January', '11 days in a row'] });
    expect(rowFacts({ ...daily, month: monthOfDays(0), streak: run({}) })).toEqual({ now: 'Every day', history: [] });
  });

  it('say a day off and a day it was not in words as well as drawing them', () => {
    expect(rowFacts(habit({ today: day('excused') })).now).toBe('day off today');
    expect(rowFacts(habit({ today: day('missed') })).now).toBe('not done today');
    expect(rowFacts(habit({ kind: 'ceiling', today: day('missed') })).now).toBe('clear today');
    expect(rowFacts(habit({ kind: 'ceiling', today: day('confirmed') })).now).toBe('it happened today');
  });
});

function monthOfDays(days: number): HabitSummary['month'] {
  return { month: '2027-01', days, times: days };
}

describe('what was recorded and does not settle a day', () => {
  it('is said as what it is, and neither as nothing nor as not done', () => {
    const part = (partial: HabitDay['partial']) => dayWords('target', day('unknown', { partial }));
    expect(part({ have: 2, of: 8, unit: 'hours' })).toBe('2 of 8 hours recorded');
    expect(part({ have: 1, of: 2, unit: 'times' })).toBe('1 of 2 recorded');
    expect(part(undefined)).toBe('nothing recorded');
    // Of a ceiling there is no number beside it, even where a port sent one.
    expect(dayWords('ceiling', day('unknown', { partial: { have: 900, of: 2200, unit: 'kcal' } }))).toBe('900 kcal recorded');
  });

  it('is an estimate where it was one', () => {
    const period = { have: 6.5, of: 10, per: 'week', unit: 'hours', covered: false, estimated: true } as const;
    expect(periodWords(habit({ period }))).toBe('about 6.5 of 10 hours this week');
    expect(sumWords({ amount: { value: 41, unit: 'hours' } })).toBe('41 hours in all');
    expect(sumWords({ amount: { value: 9.5, unit: 'hours', estimated: true } })).toBe('about 9.5 hours in all');
    expect(sumWords({})).toBeNull();
  });
});

describe('a month', () => {
  const counts = { days: 2, times: 3, missed: 9 };

  it('of no days is nothing, not a nought', () => {
    expect(keptWords('target', 0)).toBeNull();
    expect(keptWords('target', 1)).toBe('1 day');
    expect(keptWords('ceiling', 0)).toBeNull();
    expect(keptWords('ceiling', 1)).toBe('1 clear day');
  });

  it('of a ceiling counts its clear days, and says apart from them that it happened', () => {
    expect(keptDays('target', counts)).toBe(2);
    expect(keptDays('ceiling', counts)).toBe(9);
    expect(besideWords('ceiling', counts)).toBe('it happened on 2 days, 3 times');
    expect(besideWords('ceiling', { ...counts, days: 0, times: 0 })).toBeNull();
    expect(besideWords('target', counts)).toBeNull();
  });
});
