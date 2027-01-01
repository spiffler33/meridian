/**
 * Real local weeks and months, and the rolling month.
 *
 * A run, a calendar and a ceiling are counted in the weeks and months the owner
 * lives in, which start on the weekday they chose and on the first. How a light
 * stands is counted in the days behind today instead, so that nothing about it
 * changes because a Monday came round.
 *
 * Calendar dates only: no zone and no clock change can touch any of this. Days
 * are `YYYY-MM-DD` and months `YYYY-MM`, which compare correctly as plain text.
 */

import type { Per } from './habitTypes';
import { addDays, daysBetween, isoWeekday } from './time';

/** The first and last local day of a stretch, both included. */
export type Period = { from: string; to: string };

/** Where the week starts when nobody has said: Monday. */
export const DEFAULT_WEEK_START = 1;

/** The configured start of the week, or Monday when what was recorded is not a weekday. */
export function usableWeekStart(recorded: number | undefined): number {
  return recorded !== undefined && Number.isInteger(recorded) && recorded >= 1 && recorded <= 7 ? recorded : DEFAULT_WEEK_START;
}

export function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** The month `count` months from one. */
export function addMonths(month: string, count: number): string {
  const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + count;
  return `${String(Math.floor(at / 12)).padStart(4, '0')}-${String((at % 12) + 1).padStart(2, '0')}`;
}

export function monthPeriod(month: string): Period {
  return { from: `${month}-01`, to: addDays(`${addMonths(month, 1)}-01`, -1) };
}

/** The real day, week or month a local day is in. */
export function periodOf(per: Per, day: string, weekStart: number): Period {
  switch (per) {
    case 'day':
      return { from: day, to: day };
    case 'week': {
      const from = addDays(day, -((isoWeekday(day) - weekStart + 7) % 7));
      return { from, to: addDays(from, 6) };
    }
    case 'month':
      return monthPeriod(monthOf(day));
  }
}

/** Every day of a stretch, oldest first. Empty when it ends before it starts. */
export function eachDay({ from, to }: Period): string[] {
  const count = daysBetween(from, to) + 1;
  return Number.isFinite(count) && count > 0 ? Array.from({ length: count }, (_, at) => addDays(from, at)) : [];
}

/**
 * How many days a rolling month ending on a day holds: 28 to 31.
 *
 * It opens the day after the same date a month earlier, so one ending on
 * 12 January opens on 13 December. Where the month before is too short to have
 * that date, its last day stands in for it.
 */
export function rollingMonthDays(day: string): number {
  const before = monthPeriod(addMonths(monthOf(day), -1));
  const same = addDays(before.from, Number(day.slice(8, 10)) - 1);
  return daysBetween(same > before.to ? before.to : same, day);
}
