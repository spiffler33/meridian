/**
 * Local time, for a module that is never allowed a clock of its own.
 *
 * Everything the direction logic calls "today", "this week" or "until
 * Monday" is a LOCAL day in the owner's zone, reached by calendar arithmetic
 * and never by subtracting 24 hours: a day is 23 or 25 hours long twice a year
 * in most of the world, and midnight is a boundary, not a duration.
 *
 * Days are `YYYY-MM-DD` strings, which compare correctly as plain text. Every
 * function takes the zone, and the instant where it needs one, as arguments.
 */

import { dayKey } from '../lib/calendar';
import { partsOf, zoneFormat } from '../lib/intlParts';
import { startOfLocalDayMs } from '../lib/ledger';
import type { DayWindow } from './types';

export const MINUTE_MS = 60_000;
export const MINUTES_PER_DAY = 1440;
const DAY_MS = 86_400_000;

/**
 * The zone to compute in, or UTC when the recorded one is not a zone.
 *
 * `Intl` throws on a name it does not know, and a hand-edited journal can hold
 * one. A day shown slightly wrong is repairable from Direction; a throw on the
 * path that paints the home screen is not. Same rule as `deviceTimeZone`.
 */
export function usableZone(zone: string): string {
  try {
    zoneFormat(zone);
    return zone;
  } catch {
    return 'UTC';
  }
}

/**
 * Newest first, for two recorded instants. One that cannot be read counts as
 * the oldest there is: a comparison that answers NaN is no order at all, and
 * would leave the result to how the list happened to arrive.
 */
export function newestFirst(aMs: number, bMs: number): number {
  return (Number.isFinite(bMs) ? bMs : 0) - (Number.isFinite(aMs) ? aMs : 0);
}

// ============================================================================
// Days
// ============================================================================

/** Today's key, for any instant and zone. */
export function localDay(instantMs: number, zone: string): string {
  return dayKey(instantMs, zone);
}

/** The date `count` days from `day`. Dates only, so no zone and no clock change can touch it. */
export function addDays(day: string, count: number): string {
  const at = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(at)) return day;
  return new Date(at + count * DAY_MS).toISOString().slice(0, 10);
}

/** Whole calendar days from one date to another. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** ISO weekday: 1 = Monday … 7 = Sunday, the numbering `DayWindow.days` uses. */
export function isoWeekday(day: string): number {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/**
 * Day openings already worked out. Each costs several `Intl` calls, every
 * projection asks for the same month of them, and the answer never changes.
 * Emptied when it is full, so a long-lived tab cannot grow it without end.
 */
const DAY_STARTS = new Map<string, number>();
const MOST_DAY_STARTS = 1000;

/**
 * The first instant of a local day.
 *
 * Usually midnight. Some zones put their clocks forward AT midnight, and on
 * that date there is no 00:00 at all: the shared helper then answers with an
 * instant that is still on the day before, so the day's real opening — the
 * moment the clock jumps — is looked for from there.
 */
export function startOfDayMs(day: string, zone: string): number {
  const key = `${zone} ${day}`;
  const known = DAY_STARTS.get(key);
  if (known !== undefined) return known;
  const at = startOfLocalDayMs(day, zone);
  const opening =
    !Number.isFinite(at) || dayKey(at, zone) === day ? at : firstMinute(at, 180, instant => dayKey(instant, zone) >= day);
  if (DAY_STARTS.size >= MOST_DAY_STARTS) DAY_STARTS.clear();
  DAY_STARTS.set(key, opening);
  return opening;
}

/** The first instant of the day after the one `instantMs` falls on. */
export function nextMidnightMs(instantMs: number, zone: string): number {
  return startOfDayMs(addDays(localDay(instantMs, zone), 1), zone);
}

/**
 * The exclusive end instant for a context that runs "through" a local day:
 * the first instant that is no longer that day. "Through Monday" includes all
 * of Monday, in the zone it was chosen in, however long that Monday is.
 */
export function endOfThroughDay(day: string, zone: string): number {
  return startOfDayMs(addDays(day, 1), usableZone(zone));
}

// ============================================================================
// Times of day
// ============================================================================

/**
 * What the wall clock reads, in minutes: 14:15 is 855.
 *
 * Wall-clock minutes, not minutes elapsed since midnight. On the two days a
 * year those differ, "until 14:00" still means the time on the wall.
 */
export function minuteOfDay(instantMs: number, zone: string): number {
  const parts = zoneFormat(zone).formatToParts(new Date(instantMs));
  return Number(partsOf(parts, 'hour') ?? '0') * 60 + Number(partsOf(parts, 'minute') ?? '0');
}

/** A clock time as `HH:MM`, 24-hour, read off parts so no locale can reorder it. */
export function clockLabel(instantMs: number, zone: string): string {
  const parts = zoneFormat(zone).formatToParts(new Date(instantMs));
  return `${partsOf(parts, 'hour') ?? ''}:${partsOf(parts, 'minute') ?? ''}`;
}

/** A minute of the day as `HH:MM`. 1440 is the end of the day, not a time tomorrow. */
export function minuteLabel(minute: number): string {
  const hours = Math.floor(minute / 60);
  return `${String(hours).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/**
 * The instant the wall clock first reaches a minute of a local day.
 *
 * Where a clock change means that time does not exist, it is the moment the
 * clock jumped past it; where it happens twice, the first.
 */
export function instantAtMinute(day: string, minute: number, zone: string): number {
  if (!Number.isFinite(minute)) return NaN;
  if (minute >= MINUTES_PER_DAY) return startOfDayMs(addDays(day, 1), zone);
  const guess = startOfDayMs(day, zone) + minute * MINUTE_MS;
  const off = minute - minuteOfDay(guess, zone);
  if (off === 0) return guess;
  const adjusted = guess + off * MINUTE_MS;
  if (minuteOfDay(adjusted, zone) === minute) return adjusted;
  const from = Math.min(guess, adjusted);
  return firstMinute(from, Math.abs(off), instant => minuteOfDay(instant, zone) >= minute);
}

/**
 * The first whole minute within `span` minutes of `fromMs` where `holds` turns
 * true. A binary search: it is only ever asked about the hour around a clock
 * change, where the answer goes from false to true once.
 */
function firstMinute(fromMs: number, span: number, holds: (instantMs: number) => boolean): number {
  let low = 0;
  let high = span;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (holds(fromMs + middle * MINUTE_MS)) high = middle;
    else low = middle + 1;
  }
  return fromMs + low * MINUTE_MS;
}

// ============================================================================
// Windows
// ============================================================================

/**
 * Whether a window inside the local day covers a moment.
 *
 * No window is the whole day. A window that lists no weekdays is read the way
 * one that omits them is — every day — because a window that could never apply
 * would be a record with no purpose. One whose end is not after its start is
 * inside no day and covers nothing: `DayWindow` does not run past midnight.
 */
export function windowCovers(window: DayWindow | undefined, weekday: number, minute: number): boolean {
  if (window === undefined) return true;
  return windowOnWeekday(window, weekday) && minute >= window.startMin && minute < window.endMin;
}

/** Whether a window applies on a weekday at all, whatever the time. */
export function windowOnWeekday(window: DayWindow, weekday: number): boolean {
  return window.days === undefined || window.days.length === 0 || window.days.includes(weekday);
}

/** Minutes a week a window covers — how narrow it is. No window is the whole week. */
export function windowMinutesPerWeek(window: DayWindow | undefined): number {
  if (window === undefined) return MINUTES_PER_DAY * 7;
  const days = window.days === undefined || window.days.length === 0 ? 7 : new Set(window.days).size;
  return Math.max(0, window.endMin - window.startMin) * days;
}
