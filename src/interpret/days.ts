/**
 * Calendar dates, as plain `YYYY-MM-DD` text.
 *
 * Dates only: no zone, no clock change, no clock. Which day it is somewhere is
 * asked of `direction/time.ts`, once, when a request is made. What is here is
 * the arithmetic a reply is checked with, and it stays this small so that the
 * same checks can run outside a browser without bringing the app along.
 */

const DAY_MS = 86_400_000;

function midnightOf(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

/** The date `count` days from `day`. */
export function dayAfter(day: string, count: number): string {
  return new Date(midnightOf(day) + count * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from one date to another. Negative when `to` is earlier. */
export function daysFrom(from: string, to: string): number {
  return Math.round((midnightOf(to) - midnightOf(from)) / DAY_MS);
}

/** Every date from `from` to `to`, both included. Empty when `to` is earlier. */
export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let count = 0; count <= daysFrom(from, to); count += 1) days.push(dayAfter(from, count));
  return days;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export function weekdayOf(day: string): string {
  return WEEKDAYS[new Date(midnightOf(day)).getUTCDay()];
}
