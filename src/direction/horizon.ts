/**
 * The horizon: what is fixed today, kept apart from what is urgent.
 *
 * The next anchor is on the water whatever the sky says. Everything here is
 * read from the calendar as listed, and one distinction runs through it: a
 * calendar that is current and covers today can be believed when it is empty,
 * and any other can only be believed about what it does list.
 */

import { compareCodeUnits } from '../lib/order';
import { distinctByRef } from './normalise';
import { plural } from './text';
import { MINUTE_MS, addDays, startOfDayMs } from './time';
import type { Anchor, CalendarAnchor, CalendarInput } from './types';

type Span = { startMs: number; endMs: number };

export type Horizon = {
  /** In progress, else the next to start today. */
  anchor?: Anchor;
  ongoing: boolean;
  /** Today's timed events that have not ended, chronological, `anchor` first. */
  later: Anchor[];
  allDay: { ref: string; title: string }[];
  /** Something timed is in progress, so nothing may call this moment open. */
  busy: boolean;
  /** What a timed entry covering the whole of today is called, when there is one. */
  covering?: string;
  /** The calendar is current and covers today, so its silence means something. */
  reliable: boolean;
  /** Nothing at all is listed for today, not even something that has ended. */
  empty: boolean;
  /** The stretches still ahead that listed events take up, merged and in order. */
  taken: Span[];
};

export function readHorizon(
  calendar: CalendarInput,
  nowMs: number,
  day: { key: string; startMs: number; endMs: number }
): Horizon {
  const events = distinctByRef(calendar.events.filter(hasInstants).map(closed), byStart).sort(byStart);

  // A timed entry that covers the whole of today — a trip, a conference — has
  // neither a start nor an end today to count down to. It is today's context,
  // like an all-day entry, except that it does mean the day is not open.
  const covering = events.filter(event => event.startMs <= day.startMs && event.endMs >= day.endMs);
  const timed = events.filter(event => !covering.includes(event));
  const live = timed.filter(event => event.endMs > nowMs || event.startMs > nowMs);

  const later = live.filter(event => event.startMs < day.endMs).map(toAnchor);
  const anchor = later.length > 0 ? later[0] : undefined;
  const ongoing = anchor !== undefined && anchor.startMs <= nowMs;

  const allDay = distinctByRef([...calendar.allDay, ...covering], () => 0)
    .sort((a, b) => compareCodeUnits(a.ref, b.ref))
    .map(({ ref, title }) => ({ ref, title }));

  return {
    anchor,
    ongoing,
    later,
    allDay,
    busy: ongoing || covering.length > 0,
    covering: covering[0]?.title,
    reliable: calendar.status === 'current' && coversDay(calendar, day.key),
    empty: listsNothing(calendar, day.startMs, day.endMs),
    taken: merged(live),
  };
}

/** Whether the mirror says it covers a day. One that names no bounds is taken at its status. */
function coversDay(calendar: CalendarInput, day: string): boolean {
  if (calendar.coversFromDay !== undefined && day < calendar.coversFromDay) return false;
  return calendar.coversToDay === undefined || day <= calendar.coversToDay;
}

/** Whether nothing is listed between two instants, all day or timed, ended or not. */
function listsNothing(calendar: CalendarInput, startMs: number, endMs: number): boolean {
  return (
    calendar.allDay.length === 0 &&
    !calendar.events.some(event => event.startMs < endMs && (event.endMs > startMs || event.startMs >= startMs))
  );
}

// ============================================================================
// What can be said about it
// ============================================================================

/**
 * When the mirror was last written, where the adapter knows. `CalendarInput`
 * does not carry it, so this is optional on top of it: with it, a stale
 * calendar says how old it is; without it, only that it may be out of date.
 */
export type DatedCalendar = CalendarInput & { syncedAtMs?: number };

/**
 * One line about the calendar, or null when it is current and has something on
 * it today. It says what is known about the calendar and never what that would
 * mean for the day: an empty one is an empty calendar, not "you're free".
 */
export function calendarNote(calendar: DatedCalendar, nowMs: number, day: string, zone: string): string | null {
  if (calendar.status === 'unavailable') return UNAVAILABLE[calendar.reason ?? 'unknown'];
  if (calendar.status === 'stale') return staleNote(calendar.syncedAtMs, nowMs);
  if (!coversDay(calendar, day)) return 'calendar does not reach today';
  return listsNothing(calendar, startOfDayMs(day, zone), startOfDayMs(addDays(day, 1), zone))
    ? 'nothing on the calendar today'
    : null;
}

const UNAVAILABLE: Readonly<Record<NonNullable<CalendarInput['reason']> | 'unknown', string>> = {
  'not-connected': 'calendar not connected',
  'never-synced': 'calendar not synced yet',
  unreadable: 'calendar could not be read',
  unknown: 'calendar not available',
};

function staleNote(syncedAtMs: number | undefined, nowMs: number): string {
  const minutes = syncedAtMs === undefined ? NaN : Math.floor((nowMs - syncedAtMs) / MINUTE_MS);
  if (!(minutes >= 1)) return 'calendar may be out of date';
  if (minutes < 60) return `calendar last synced ${plural(minutes, 'minute')} ago`;
  const hours = Math.floor(minutes / 60);
  return `calendar last synced ${hours < 48 ? plural(hours, 'hour') : plural(Math.floor(hours / 24), 'day')} ago`;
}

function hasInstants(event: CalendarAnchor): boolean {
  return Number.isFinite(event.startMs) && Number.isFinite(event.endMs);
}

/** An end before its start is a bad row, not a negative event. */
function closed(event: CalendarAnchor): CalendarAnchor {
  return event.endMs < event.startMs ? { ...event, endMs: event.startMs } : event;
}

function byStart(a: CalendarAnchor, b: CalendarAnchor): number {
  if (a.startMs !== b.startMs) return a.startMs - b.startMs;
  if (a.endMs !== b.endMs) return a.endMs - b.endMs;
  return compareCodeUnits(a.ref, b.ref);
}

function toAnchor({ ref, title, startMs, endMs, areas, calendar }: CalendarAnchor): Anchor {
  return { ref, title, startMs, endMs, areas, calendar };
}

// ============================================================================
// Room
// ============================================================================

function merged(events: readonly Span[]): Span[] {
  const spans: Span[] = [];
  for (const { startMs, endMs } of events) {
    const last = spans[spans.length - 1];
    if (last !== undefined && startMs <= last.endMs) last.endMs = Math.max(last.endMs, endMs);
    else spans.push({ startMs, endMs });
  }
  return spans;
}

/** The time between two instants that no listed event takes. */
export function roomMs(fromMs: number, toMs: number, taken: readonly Span[]): number {
  let room = Math.max(0, toMs - fromMs);
  for (const span of taken) {
    room -= Math.max(0, Math.min(span.endMs, toMs) - Math.max(span.startMs, fromMs));
  }
  return room;
}

/** Whether one unbroken stretch between two instants is at least `needMs` long. */
export function hasStretch(fromMs: number, toMs: number, needMs: number, taken: readonly Span[]): boolean {
  let at = fromMs;
  for (const span of taken) {
    if (span.endMs <= at) continue;
    if (span.startMs >= toMs) break;
    if (span.startMs - at >= needMs) return true;
    at = Math.max(at, span.endMs);
  }
  return toMs - at >= needMs;
}
