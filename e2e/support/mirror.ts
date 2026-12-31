/**
 * A calendar mirror, as `calendar-data` would have committed it.
 *
 * The schema is `src/lib/calendar.ts`: `generated_at`, `window`, `calendars`
 * and `events`, with UTC instants on a timed event and bare dates — the last
 * one exclusive — on an all-day one.
 */

import type { CalendarEvent } from '../../src/lib/calendar'
import { MINUTE, addDays, iso, sgtDay } from './instants'

export interface FakeMirror {
  /** The file's text, exactly as cached. Need not be readable: that is one of the cases. */
  text: string
  /** When this device last completed a calendar sync. */
  fetchedAt: number
}

export function timed(
  calendar: string,
  title: string,
  startMs: number,
  endMs: number,
  extra: Partial<Pick<CalendarEvent, 'id' | 'location'>> = {}
): CalendarEvent {
  return {
    id: `${calendar}-${title}-${iso(startMs)}`.toLowerCase().replaceAll(' ', '-'),
    calendar,
    title,
    start: iso(startMs),
    end: iso(endMs),
    allDay: false,
    location: null,
    ...extra,
  }
}

/** `lastDay` is the last day the event covers. The file stores the day after it. */
export function allDay(calendar: string, title: string, firstDay: string, lastDay = firstDay): CalendarEvent {
  return {
    id: `${calendar}-${title}-${firstDay}`.toLowerCase().replaceAll(' ', '-'),
    calendar,
    title,
    start: firstDay,
    end: addDays(lastDay, 1),
    allDay: true,
    location: null,
  }
}

export interface MirrorOptions {
  /** When the mirror was last written. The app calls it stale 90 minutes later, during running hours. */
  generatedAt: number
  events: CalendarEvent[]
  /** Defaults to the calendars its events name. */
  calendars?: string[]
}

/** A readable mirror, synced to this device a minute after it was written. */
export function mirrorOf({ generatedAt, events, calendars }: MirrorOptions): FakeMirror {
  const day = sgtDay(generatedAt)
  const body = {
    generated_at: iso(generatedAt),
    window: { start: addDays(day, -7), end: addDays(day, 60) },
    calendars: calendars ?? [...new Set(events.map(event => event.calendar))],
    events,
  }
  return { text: JSON.stringify(body), fetchedAt: generatedAt + MINUTE }
}
