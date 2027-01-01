/**
 * The layout of a month: which column a day is in, what the string of a run
 * passes through, and where a key goes.
 */

import { describe, expect, it } from 'vitest';

import type { HabitMonth } from '../direction/habitTypes';
import { byHand, createHabitFixture, daysFrom } from './dev/habitFixture';
import type { FixtureGoal, HabitFixtureOptions } from './dev/habitFixture';
import { columns, moveFrom, weeksOf } from './month';

const TODAY = '2027-01-12';
const WALK: FixtureGoal = { id: 'walk', area: 'health', title: 'Walk', per: 'day', of: 1 };

function monthOf(options: Partial<HabitFixtureOptions>, month = '2027-01', goal: FixtureGoal = WALK): HabitMonth {
  const found = createHabitFixture({ today: TODAY, goals: [goal], ...options }).month(goal.id, month);
  if (found === null) throw new Error('the fixture has no such month');
  return found;
}

/** A week as it is drawn: `─●─` is a day the string comes into and goes on from. */
function drawn(month: HabitMonth): string[] {
  return weeksOf(month, TODAY).map(week =>
    week
      .map(cell => {
        if (cell === null) return '   ';
        const mark = { confirmed: '●', missed: '–', excused: '~', unknown: '·', future: ' ' }[cell.day.status];
        return `${cell.before ? '─' : ' '}${mark}${cell.after ? '─' : ' '}`;
      })
      .join('')
  );
}

describe('the columns', () => {
  it('begin on the day the owner’s week does', () => {
    expect(columns()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(columns(7)).toEqual([7, 1, 2, 3, 4, 5, 6]);
    expect(columns(6)).toEqual([6, 7, 1, 2, 3, 4, 5]);
  });

  it('put the 1st under its own weekday, whichever that is', () => {
    // 1 January 2027 is a Friday.
    const first = (weekStart: number) => weeksOf(monthOf({ weekStart }), TODAY)[0].findIndex(cell => cell !== null);
    expect(first(1)).toBe(4);
    expect(first(7)).toBe(5);
    expect(first(6)).toBe(6);
    expect(first(5)).toBe(0);
  });

  it('hold every day of the month once, in whole weeks', () => {
    for (const month of ['2026-02', '2027-01', '2028-02', '2026-11']) {
      const weeks = weeksOf(monthOf({ today: '2028-06-01' }, month), '2028-06-01');
      expect(weeks.every(week => week.length === 7)).toBe(true);
      const days = weeks.flat().filter(cell => cell !== null).map(cell => cell.day.day);
      expect(new Set(days).size).toBe(days.length);
      expect(days[0]).toBe(`${month}-01`);
    }
  });
});

describe('the string of a run', () => {
  it('joins the days of a daily one, over the edge of a week, and stops at a blank', () => {
    const said = [...daysFrom('2026-12-30', '2027-01-05'), '2027-01-07'].map(day => byHand('walk', day));
    expect(drawn(monthOf({ said })).slice(0, 2)).toEqual([
      '            ─●──●──●─',
      '─●──●  ·  ●  ·  ·  · ',
    ]);
  });

  it('goes on through a day off, and not through a day it was not done', () => {
    const weekday: FixtureGoal = { ...WALK, asked: [1, 2, 3, 4, 5] };
    const said = [
      ...['2027-01-07', '2027-01-08', '2027-01-11'].map(day => byHand('walk', day)),
      byHand('walk', '2027-01-06', 'missed'),
      byHand('walk', '2027-01-05'),
    ];
    expect(drawn(monthOf({ said, goals: [weekday] }, '2027-01', weekday))[1]).toBe(' ·  ●  –  ●──●──~──~─');
  });

  it('of a weekly habit is the whole week, whichever of its days were done', () => {
    const swim: FixtureGoal = { id: 'swim', area: 'health', title: 'Swim', per: 'week', unit: 'days', of: 2 };
    const said = ['2027-01-04', '2027-01-07', '2027-01-11'].map(day => byHand('swim', day));
    const [, second, third] = drawn(monthOf({ said, goals: [swim] }, '2027-01', swim));
    expect(second).toBe('─●──·──·──●──·──·──·─');
    // This week has one of its two so far, and is not a run yet.
    expect(third.slice(0, 6)).toBe(' ●  · ');
  });

  it('stops at today, however far the week it is in goes on', () => {
    const swim: FixtureGoal = { id: 'swim', area: 'health', title: 'Swim', per: 'week', unit: 'days', of: 2 };
    const said = ['2027-01-11', '2027-01-12'].map(day => byHand('swim', day));
    expect(drawn(monthOf({ said, goals: [swim] }, '2027-01', swim))[2]).toBe('─●──●                ');
  });

  it('of a monthly habit is not drawn: it would be a line under everything', () => {
    const shed: FixtureGoal = { id: 'shed', area: 'build', title: 'Shed', per: 'month', unit: 'days', of: 1 };
    const month = monthOf({ said: [byHand('shed', '2027-01-04')], goals: [shed] }, '2027-01', shed);
    expect(month.runs).toHaveLength(1);
    expect(drawn(month).join('')).not.toContain('─');
  });

  it('can be read off the days of a daily habit when the port does not say', () => {
    const said = daysFrom('2027-01-04', '2027-01-06').map(day => byHand('walk', day));
    const { runs, ...unsaid } = monthOf({ said });
    expect(runs).toHaveLength(1);
    expect(drawn(unsaid)).toEqual(drawn({ ...unsaid, runs }));
  });
});

describe('a key in the calendar', () => {
  const said = [byHand('walk', '2026-11-20')];
  const january = monthOf({ said });
  const december = monthOf({ said }, '2026-12');

  it.each([
    ['2027-01-06', 'ArrowLeft', '2027-01-05'],
    ['2027-01-06', 'ArrowRight', '2027-01-07'],
    ['2027-01-11', 'ArrowUp', '2027-01-04'],
    ['2027-01-04', 'ArrowDown', '2027-01-11'],
    ['2027-01-06', 'Home', '2027-01-04'],
    ['2027-01-06', 'End', '2027-01-10'],
    // End in this week is today, because the rest of it has not come.
    ['2027-01-11', 'End', '2027-01-12'],
  ])('%s, %s: %s', (from, key, to) => {
    expect(moveFrom(january, from, key, TODAY)).toBe(to);
  });

  it('goes by the week the owner has', () => {
    const sundays = monthOf({ said, weekStart: 7 });
    expect(moveFrom(sundays, '2027-01-06', 'Home', TODAY)).toBe('2027-01-03');
    expect(moveFrom(sundays, '2027-01-06', 'End', TODAY)).toBe('2027-01-09');
  });

  it('does not go to a day that has not come', () => {
    expect(moveFrom(january, '2027-01-12', 'ArrowRight', TODAY)).toBeNull();
    expect(moveFrom(january, '2027-01-11', 'ArrowDown', TODAY)).toBeNull();
    expect(moveFrom(january, '2027-01-11', 'PageDown', TODAY)).toBeNull();
  });

  it('crosses into the month beside it, to the very day', () => {
    expect(moveFrom(january, '2027-01-01', 'ArrowLeft', TODAY)).toBe('2026-12-31');
    expect(moveFrom(january, '2027-01-04', 'ArrowUp', TODAY)).toBe('2026-12-28');
    expect(moveFrom(january, '2027-01-02', 'Home', TODAY)).toBe('2026-12-28');
    expect(moveFrom(december, '2026-12-31', 'ArrowRight', TODAY)).toBe('2027-01-01');
    expect(moveFrom(december, '2026-12-30', 'ArrowDown', TODAY)).toBe('2027-01-06');
  });

  it('turns a month to the same date in it, or the last one there is', () => {
    expect(moveFrom(january, '2027-01-05', 'PageUp', TODAY)).toBe('2026-12-05');
    expect(moveFrom(december, '2026-12-31', 'PageUp', TODAY)).toBe('2026-11-30');
    // Coming back to a month that is not over stops at today.
    expect(moveFrom(december, '2026-12-31', 'PageDown', TODAY)).toBe(TODAY);
    expect(moveFrom(december, '2026-12-05', 'PageDown', TODAY)).toBe('2027-01-05');
  });

  it('does not go where there is nothing to see', () => {
    const alone = monthOf({});
    expect(alone.hasPrevious).toBe(false);
    expect(moveFrom(alone, '2027-01-01', 'ArrowLeft', TODAY)).toBeNull();
    expect(moveFrom(alone, '2027-01-05', 'PageUp', TODAY)).toBeNull();
  });

  it('that is not the calendar’s is left alone', () => {
    for (const key of ['Enter', ' ', 'a', 'Tab', 'Escape']) expect(moveFrom(january, '2027-01-06', key, TODAY)).toBeUndefined();
  });
});
