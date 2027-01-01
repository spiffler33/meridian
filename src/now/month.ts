/**
 * One habit's month, laid out.
 *
 * The port gives the days in order and says which weekday the first of them is
 * and which weekday a week starts on. This puts them into weeks, works out
 * which days the string of a run passes through, and where an arrow key goes.
 * It decides nothing about a day: what happened, and what joins two days into
 * a run, arrive already decided.
 */

import { addDays, isoWeekday } from '../direction';
import type { HabitDay, HabitMonth } from '../direction/habitTypes';
import { addMonths, dayNumber, monthOf } from './habitWords';

const MONDAY = 1;

export type Cell = {
  day: HabitDay;
  isToday: boolean;
  /** The string of a run comes in from the day before, and goes on to the day after. */
  before: boolean;
  after: boolean;
};

/** ISO weekdays in the order the columns run. */
export function columns(weekStart: number = MONDAY): number[] {
  return Array.from({ length: 7 }, (_, index) => ((weekStart - 1 + index) % 7) + 1);
}

/**
 * The runs that touch a month. The port's own where it gives them; for a daily
 * habit without, they can be read off the days — done, and joined across a day
 * off but never across a blank. A run of months is not drawn in one of them: it
 * would be a line under every day there is.
 */
function runsIn({ runs, days, streak }: HabitMonth): { from: string; to: string }[] {
  if (streak.unit === 'month') return [];
  if (runs !== undefined) return runs;
  if (streak.unit !== 'day') return [];
  const found: { from: string; to: string }[] = [];
  let open: { from: string; to: string } | null = null;
  for (const { day, status } of days) {
    if (status === 'confirmed') {
      if (open === null) {
        open = { from: day, to: day };
        found.push(open);
      } else {
        open.to = day;
      }
    } else if (status !== 'excused') {
      open = null;
    }
  }
  return found;
}

/** The month as weeks of seven. A place that belongs to another month is null. */
export function weeksOf(month: HabitMonth, today: string): (Cell | null)[][] {
  const start = month.weekStart ?? MONDAY;
  const lead = (month.firstWeekday - start + 7) % 7;
  const runs = runsIn(month);
  // A week is in a run as a whole, so its string goes from edge to edge.
  const whole = month.streak.unit === 'week';
  const cells: (Cell | null)[] = Array.from({ length: lead }, () => null);
  for (const day of month.days) {
    const run = day.status === 'future' ? undefined : runs.find(({ from, to }) => from <= day.day && day.day <= to);
    cells.push({
      day,
      isToday: day.day === today,
      before: run !== undefined && (whole || run.from < day.day),
      // The part of a run that has not come yet is not drawn as if it had.
      after: run !== undefined && (whole || run.to > day.day) && day.day < today,
    });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

/** The same date a month before or after, or the last one that month has. */
function dayInMonth(month: string, number: number): string {
  const last = dayNumber(addDays(`${addMonths(month, 1)}-01`, -1));
  return `${month}-${String(Math.min(number, last)).padStart(2, '0')}`;
}

/**
 * The day a key goes to from another: the arrows by a day or a week, Home and
 * End to the ends of the week, Page Up and Page Down by a month. It can be in
 * the month before or after.
 *
 * Null is a key of the calendar's with nowhere to go, because a day that has
 * not come is not a place to be and neither is a month with nothing behind it.
 * Undefined is a key that is not the calendar's at all.
 */
export function moveFrom(month: HabitMonth, from: string, key: string, today: string): string | null | undefined {
  const column = (isoWeekday(from) - (month.weekStart ?? MONDAY) + 7) % 7;
  const steps: Readonly<Record<string, number>> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: -column,
    End: 6 - column,
  };
  let to: string;
  if (Object.hasOwn(steps, key)) to = addDays(from, steps[key]);
  else if (key === 'PageUp' || key === 'PageDown')
    to = dayInMonth(addMonths(month.month, key === 'PageUp' ? -1 : 1), dayNumber(from));
  else return undefined;

  // The week and the month that are not over end at today.
  if (to > today) {
    const reaches = key === 'End' || (key === 'PageDown' && monthOf(to) === monthOf(today));
    if (!reaches) return null;
    to = today;
  }
  if (monthOf(to) < month.month && !month.hasPrevious) return null;
  if (monthOf(to) > month.month && !month.hasNext) return null;
  return to;
}
