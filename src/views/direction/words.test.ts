/**
 * Days and words.
 *
 * Pure, and the only place in the screen where a date is counted or a sentence
 * is built out of one. The traps are the usual ones — a year boundary, a leap
 * day, a clock change, midnight as an end — plus the one the brief cares about
 * most: no wording of a limit may read as something to reach.
 */

import { describe, expect, it } from 'vitest';

import type { Goal } from '../../direction/types';
import { seedGoal } from './fakeGateway';

import { daysBetween, endMinutesOfTime, isDay, minutesOfTime, timeOfMinutes } from './days';
import {
  dateWords,
  effectWords,
  goalFacts,
  listWords,
  nearDayWords,
  spanWords,
  throughWords,
  windowWords,
} from './words';

/** As it reads: the spaces that keep a date on one line are still spaces. */
const read = (text: string) => text.split('\u00a0').join(' ');

const TODAY = '2027-01-01';

describe('days', () => {
  it('knows a date from something that only looks like one', () => {
    expect(isDay('2027-01-04')).toBe(true);
    expect(isDay('2028-02-29')).toBe(true);
    for (const text of ['', '2027-02-29', '2027-02-30', '2027-1-4', '4 January', '2027-13-01', '2027-01-04T00:00']) {
      expect(isDay(text)).toBe(false);
    }
  });

  it('counts dates, across years, leap days and clock changes alike', () => {
    expect(daysBetween('2026-12-31', '2027-01-04')).toBe(4);
    expect(daysBetween('2027-01-04', '2026-12-31')).toBe(-4);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    // Both sides of a night with 23 hours in it, and one with 25, in Europe.
    expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2);
    expect(daysBetween('2027-10-30', '2027-11-01')).toBe(2);
  });
});

describe('times of day', () => {
  it('go to minutes and back', () => {
    expect(minutesOfTime('09:30')).toBe(570);
    expect(timeOfMinutes(570)).toBe('09:30');
    for (const text of ['', '9', '25:00', '09:75', 'nine']) expect(minutesOfTime(text)).toBeNull();
  });

  it('read midnight as an end as the end of that day', () => {
    expect(minutesOfTime('00:00')).toBe(0);
    expect(endMinutesOfTime('00:00')).toBe(1440);
    expect(timeOfMinutes(1440)).toBe('00:00');
    expect(windowWords({ startMin: 1170, endMin: 1440 })).toBe('19:30 to midnight');
  });
});

describe('dates in words', () => {
  it('leave the year out until leaving it out could mislead', () => {
    expect(read(dateWords('2026-12-31', TODAY))).toBe('31 December');
    expect(read(dateWords('2027-01-04', TODAY))).toBe('4 January');
    expect(read(dateWords('2026-05-05', TODAY))).toBe('5 May 2026');
    expect(read(dateWords('2027-12-30', TODAY))).toBe('30 December 2027');
  });

  it('never break in the middle', () => {
    expect(dateWords('2027-12-30', TODAY)).not.toContain(' ');
  });

  it('say a near day the way a person would', () => {
    expect(nearDayWords('2027-01-01', TODAY)).toBe('today');
    expect(nearDayWords('2027-01-02', TODAY)).toBe('tomorrow');
    expect(nearDayWords('2026-12-31', TODAY)).toBe('yesterday');
    expect(nearDayWords('2027-01-04', TODAY)).toBe('Monday');
    expect(nearDayWords('2027-01-07', TODAY)).toBe('Thursday');
    // A week out, the weekday's name would be today's.
    expect(read(nearDayWords('2027-01-08', TODAY))).toBe('8 January');
    expect(read(nearDayWords('2026-12-30', TODAY))).toBe('30 December');
  });

  it('give a context its days', () => {
    expect(read(spanWords({ startDay: '2026-12-31', endDay: '2027-01-04' }, TODAY))).toBe(
      '31 December through 4 January'
    );
    expect(read(spanWords({ startDay: '2027-01-05' }, TODAY))).toBe('from 5 January, open-ended');
    expect(read(spanWords({ startDay: '2027-01-04', endDay: '2027-01-04' }, TODAY))).toBe('4 January');
  });

  it('say how far an influence runs, and pass on words that are not a date', () => {
    expect(throughWords('2027-01-04', TODAY)).toBe('through Monday');
    expect(throughWords(null, TODAY)).toBe('open-ended');
    expect(throughWords('the end of term', TODAY)).toBe('through the end of term');
  });
});

describe('windows in words', () => {
  it('name the days only when they are not all of them', () => {
    const hours = { startMin: 540, endMin: 720 };
    expect(windowWords(hours)).toBe('09:00 to 12:00');
    expect(windowWords({ ...hours, days: [1, 2, 3, 4, 5, 6, 7] })).toBe('09:00 to 12:00');
    expect(windowWords({ ...hours, days: [5, 4, 3, 2, 1] })).toBe('09:00 to 12:00 on weekdays');
    expect(windowWords({ ...hours, days: [6, 7] })).toBe('09:00 to 12:00 at weekends');
    expect(windowWords({ ...hours, days: [4, 1] })).toBe('09:00 to 12:00 on Monday and Thursday');
    expect(windowWords({ startMin: 0, endMin: 1440, days: [6, 7] })).toBe('all day at weekends');
  });
});

describe('goals in words', () => {
  const goal = (parts: Partial<Goal>): Goal => seedGoal({ id: 'g', area: 'self', text: 'Sand the oars', kind: 'wish', ...parts });

  it('say what is asked, and leave out what goes without saying', () => {
    expect(goalFacts(goal({ cadence: { count: 3, per: 'week' } }))).toEqual(['3 a week']);
    expect(goalFacts(goal({ cadence: { count: 1, per: 'day' }, importance: 'important' }))).toEqual(['Every day']);
    expect(goalFacts(goal({ kind: 'commitment', cadence: { count: 1, per: 'week' } }))).toEqual(['protected', 'Once a week']);
    expect(goalFacts(goal({ importance: 'nice', days: [2] }))).toEqual(['nice to have', 'Tuesdays']);
    expect(goalFacts(goal({ sources: { manual: true, pulse: 'off' } }))).toEqual(['counted when it happens']);
    expect(goalFacts(goal({ outcome: true }))).toEqual(['done once']);
  });

  it('say nothing more about a sentence', () => {
    expect(goalFacts(goal({}))).toEqual([]);
    expect(goalFacts(goal({ intentionYear: 2027 }))).toEqual(['your intention for 2027']);
  });

  it('put a ceiling over a limit, and never a floor', () => {
    expect(goalFacts(goal({ kind: 'limit', limit: { max: 2, per: 'day' } }))).toEqual(['At most twice a day']);
    expect(goalFacts(goal({ kind: 'limit', limit: { max: 0, per: 'day' } }))).toEqual(['Not at all']);
    // A cadence left on a limit by some other writer is not a target either.
    expect(goalFacts(goal({ kind: 'limit', cadence: { count: 3, per: 'week' } }))).toEqual([]);
    expect(goalFacts(goal({ limit: { max: 3, per: 'week' } }))).toEqual([]);
  });
});

describe('small joins', () => {
  it('read as a sentence would', () => {
    expect(listWords([])).toBe('');
    expect(listWords(['Family'])).toBe('Family');
    expect(listWords(['Family', 'Self'])).toBe('Family and Self');
    expect(listWords(['Family', 'Build', 'Self'])).toBe('Family, Build and Self');
    expect(effectWords('ease', false)).toBe('going easy on everything');
    expect(effectWords('protect', true)).toBe('protecting this time for');
  });
});
