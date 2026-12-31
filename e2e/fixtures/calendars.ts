/**
 * Calendars in every state the app has to be honest about.
 *
 * Three invented calendars, `training`, `team` and `household`. Each variant is
 * the same afternoon seen through a different mirror, so a difference on screen
 * is a difference in the calendar's state and nothing else.
 */

import { HOUR, MINUTE, addDays, sgt, sgtDay } from '../support/instants'
import { allDay, mirrorOf, timed } from '../support/mirror'
import type { FakeMirror } from '../support/mirror'

export const CALENDARS = { training: 'training', team: 'team', household: 'household' } as const

export type CalendarVariant =
  | 'current'
  | 'currentButEmpty'
  | 'stale'
  | 'neverSynced'
  | 'unreadable'
  | 'allDay'
  | 'ongoing'
  | 'overlapping'
  | 'duplicates'

/** Gym 16:00, Team call 17:30, Home 19:00 — the walkthrough's afternoon. */
export function afternoon(day: string) {
  return [
    timed(CALENDARS.training, 'Gym', sgt(day, '16:00'), sgt(day, '17:00')),
    timed(CALENDARS.team, 'Team call', sgt(day, '17:30'), sgt(day, '18:00')),
    timed(CALENDARS.household, 'Home', sgt(day, '19:00'), sgt(day, '20:00')),
  ]
}

/** The mirror for a variant at an instant, or undefined where the device holds none. */
export function calendarVariant(variant: CalendarVariant, atMs: number): FakeMirror | undefined {
  const day = sgtDay(atMs)
  const generatedAt = atMs - 6 * MINUTE
  const all = Object.values(CALENDARS)

  switch (variant) {
    case 'current':
      return mirrorOf({ generatedAt, events: afternoon(day) })

    // The mirror is fresh, covers today, and says there is nothing on it.
    case 'currentButEmpty':
      return mirrorOf({ generatedAt, events: [], calendars: all })

    // Written five hours ago, in hours when it is written every thirty minutes.
    case 'stale':
      return mirrorOf({ generatedAt: atMs - 5 * HOUR, events: afternoon(day) })

    case 'neverSynced':
      return undefined

    case 'unreadable':
      return { text: '{"generated_at": "2027-01-', fetchedAt: generatedAt }

    // A one-day entry, the middle of a three-day one, and the last day of
    // another. The one that ended yesterday must not appear: its exclusive end
    // date is today.
    case 'allDay':
      return mirrorOf({
        generatedAt,
        events: [
          allDay(CALENDARS.household, 'Paper lantern day', day),
          allDay(CALENDARS.household, 'Lighthouse visit', addDays(day, -1), addDays(day, 1)),
          allDay(CALENDARS.team, 'Kite festival', addDays(day, -3), addDays(day, -1)),
          ...afternoon(day),
        ],
      })

    // One that began twenty minutes ago and has forty to run, then the evening.
    case 'ongoing':
      return mirrorOf({
        generatedAt,
        events: [
          timed(CALENDARS.team, 'Pottery briefing', atMs - 20 * MINUTE, atMs + 40 * MINUTE),
          timed(CALENDARS.household, 'Home', sgt(day, '19:00'), sgt(day, '20:00')),
        ],
      })

    case 'overlapping':
      return mirrorOf({
        generatedAt,
        events: [
          timed(CALENDARS.training, 'Gym', sgt(day, '16:00'), sgt(day, '17:00')),
          timed(CALENDARS.team, 'Kite review', sgt(day, '16:30'), sgt(day, '17:30')),
          timed(CALENDARS.household, 'Home', sgt(day, '19:00'), sgt(day, '20:00')),
        ],
      })

    // The same entry listed twice under one id, and one occasion that two
    // calendars each carry under an id of their own.
    case 'duplicates': {
      const [gym, call, home] = afternoon(day)
      return mirrorOf({
        generatedAt,
        events: [gym, { ...gym }, call, home, { ...home, id: 'team-home-copy', calendar: CALENDARS.team }],
      })
    }
  }
}
