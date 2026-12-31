/**
 * The scenarios. All of it is invented: no name, place, routine or number here
 * describes anybody.
 *
 * Areas keep their default labels — Health, Work, Family, Build, Self. A
 * scenario is a function, so no two tests can share a mutable one.
 */

import { HOUR, MINUTE, addDays, sgt, sgtIso } from '../support/instants'
import { FakeDevice } from '../support/journal'
import type { FakeCoding } from '../support/journal'
import type { Scenario } from '../support/seed'
import { CALENDARS, afternoon, calendarVariant } from './calendars'
import type { CalendarVariant } from './calendars'
import { mirrorOf } from '../support/mirror'

/** What each invented calendar is about, as the owner would have mapped it. */
const CALENDAR_AREAS = {
  [CALENDARS.training]: ['health' as const],
  [CALENDARS.team]: ['work' as const],
  [CALENDARS.household]: ['family' as const],
}

// ============================================================================
// Nothing at all
// ============================================================================

/** A real blank profile: no journal, no calendar, no tokens. */
export function fresh(at = sgt('2027-01-12', '14:15')): Scenario {
  return { name: 'fresh', at, events: [] }
}

// ============================================================================
// The morning walkthrough
// ============================================================================

export const WINTER_BREAK = 'ctx-winter-break'

/** A soft break: Thursday 31 December through Monday 4 January. */
function winterBreak(device: FakeDevice, at: number): void {
  device.context(at, WINTER_BREAK, {
    label: 'Winter break',
    heading: 'Time together',
    startAt: sgtIso('2026-12-31'),
    startDay: '2026-12-31',
    // Through Monday, so it ends the instant Tuesday begins.
    endAt: sgtIso('2027-01-05'),
    endDay: '2027-01-04',
    areas: ['family'],
    effect: 'protect',
    strength: 'soft',
  })
}

/** Step 1. Friday 1 January 2027, 08:15. A break is on and nothing is owed. */
export function walkthroughA(): Scenario {
  const device = new FakeDevice()
  winterBreak(device, sgt('2026-12-30', '21:10'))
  return { name: 'walkthrough-a', at: sgt('2027-01-01', '08:15'), events: device.events }
}

export const SIGN_OFF = 'item-project-sign-off'

/**
 * Step 2. Tuesday 12 January 2027, 14:15. One commitment with a due time and an
 * estimate the owner recorded, and an afternoon with three things in it.
 *
 * The device is connected to its calendar: the mirror was written six minutes
 * ago and the stand-in for GitHub agrees it is the latest.
 */
export function walkthroughB(): Scenario {
  const at = sgt('2027-01-12', '14:15')
  const device = new FakeDevice()
  device
    .directionPrefs(sgt('2027-01-05', '09:00'), { mapCalendars: CALENDAR_AREAS })
    .towerItem(sgt('2027-01-11', '18:20'), SIGN_OFF, { text: 'Project sign-off' })
    .areaLink(sgt('2027-01-11', '18:21'), `tower:${SIGN_OFF}`, {
      areas: ['build'],
      dueAt: sgtIso('2027-01-12', '17:00'),
      estimateMin: 20,
    })
  return {
    name: 'walkthrough-b',
    at,
    events: device.events,
    mirror: calendarVariant('current', at),
    tokens: { mirror: true },
  }
}

// ============================================================================
// Three weeks of ordinary life
// ============================================================================

const HABITS = [
  { id: 'habit-stretch', label: 'Stretch', category: 'health' as const },
  { id: 'habit-pages', label: 'Ten pages', category: 'learning' as const },
  { id: 'habit-tidy-desk', label: 'Tidy desk', category: 'work' as const },
]

const DOMAINS = ['studio', 'workshop', 'household', 'garden']

/** First and last day of the history. Twenty-one days, some of them blank. */
export const HISTORY = { first: '2026-12-22', last: '2027-01-11' }

/** Days on which nothing was recorded. Unknown, not zero. */
export const BLANK_DAYS = ['2026-12-25', '2026-12-26', '2027-01-03', '2027-01-07']

interface Line {
  time: string
  text: string
  coding: FakeCoding
}

/** What a day's pulses are about, by weekday-ish rotation. */
const LINES: Line[][] = [
  [
    { time: '07:40', text: 'swam twenty lengths at the lido', coding: { signal: 'event', domain: 'garden', activity: 'swim' } },
    { time: '11:05', text: 'varnished the second kite spar', coding: { signal: 'block', domain: 'workshop', activity: 'make' } },
  ],
  [
    { time: '09:30', text: 'answered the lantern committee', coding: { signal: 'event', domain: 'studio', activity: 'replies' } },
    { time: '13:10', text: 'soup and bread, about 520', coding: { signal: 'event', domain: 'household', activity: 'eating', nutrition: { kcal: 520, kcalSource: 'stated' } } },
    { time: '19:45', text: 'board game after dinner', coding: { signal: 'event', domain: 'household', activity: 'play', people: ['household'] } },
  ],
  [{ time: '20:15', text: 'tired but fine', coding: { signal: 'state' } }],
  [
    { time: '10:20', text: 'drafted the puppet theatre brief', coding: { signal: 'block', domain: 'studio', activity: 'draft' } },
    { time: '16:00', text: 'planning to walk the harbour later', coding: { signal: 'plan', domain: 'garden', activity: 'walk' } },
  ],
]

/** The history itself, without a calendar or a clock. */
function threeWeeks(): FakeDevice {
  const device = new FakeDevice()
  const start = sgt(HISTORY.first, '06:30')

  device
    .profile(start, { display_name: 'Test Owner', kcal_target: 2100 })
    .yearTheme(start + MINUTE, 2026, 'A year of small boats')
    .yearTheme(start + 2 * MINUTE, 2027, 'Fewer, better kites')
    .directionPrefs(start + 3 * MINUTE, {
      mapDomains: { studio: ['work'], workshop: ['build'], household: ['family'], garden: ['health'] },
      mapActivities: { walk: ['health', 'family'] },
      mapCalendars: CALENDAR_AREAS,
    })
    .pulseVocab(start + 4 * MINUTE, {
      domains: DOMAINS,
      activities: { swim: 'garden', make: 'workshop', eating: 'household' },
      people: ['household'],
    })
  HABITS.forEach((habit, index) =>
    device.habit(start + (5 + index) * MINUTE, habit.id, { label: habit.label, category: habit.category, sort_order: index })
  )
  device
    .towerItem(start + 10 * MINUTE, 'item-kite-frame', { text: 'Glue the kite frame' })
    .towerItem(start + 11 * MINUTE, 'item-lantern-order', { text: 'Order lantern paper' })
    .towerItem(start + 12 * MINUTE, 'item-harbour-map', {
      text: 'Harbour map',
      status: 'waiting',
      waiting_on: 'the map shop',
    })
    .areaLink(start + 13 * MINUTE, 'tower:item-kite-frame', { areas: ['build'] })
    .goal(start + 14 * MINUTE, 'goal-move', { area: 'health', kind: 'wish', text: 'Move a little, most days', cadence: { count: 3, per: 'week' } })

  let index = 0
  for (let day = HISTORY.first; day <= HISTORY.last; day = addDays(day, 1), index += 1) {
    if (BLANK_DAYS.includes(day)) continue
    if (index % 2 === 0) device.tick(sgt(day, '07:10'), 'habit-stretch', day)
    if (index % 3 !== 1) device.tick(sgt(day, '22:05'), 'habit-pages', day)
    if (index % 5 === 0) device.tick(sgt(day, '18:00'), 'habit-tidy-desk', day)
    LINES[index % LINES.length].forEach((line, at) =>
      device.codedPulse(sgt(day, line.time), `pulse-${day}-${at}`, line.text, line.coding)
    )
    if (index % 7 === 2) device.dailyEntry(sgt(day, '22:20'), day, { reflection: 'Quiet evening, clear head.' })
    if (day === '2026-12-30') device.towerDone(sgt(day, '15:30'), 'item-kite-frame')
    if (day === '2027-01-08') device.towerDone(sgt(day, '11:45'), 'item-lantern-order')
  }

  // One line the coder never got to. It is the newest, and it is a fact all the same.
  device.pulse(sgt(HISTORY.last, '21:30'), 'pulse-uncoded', 'fixed the squeaky gate')
  return device
}

/** The history, opened the next afternoon with a calendar in the given state. */
export function populated(calendar: CalendarVariant = 'current'): Scenario {
  const at = sgt('2027-01-12', '14:15')
  return {
    name: `populated-${calendar}`,
    at,
    events: threeWeeks().events,
    mirror: calendarVariant(calendar, at),
    // Never synced is a device that never had the token either.
    tokens: calendar === 'neverSynced' ? undefined : { mirror: true },
  }
}

/** The same history, then ten days in which nothing at all was recorded. */
export function tenDaysAway(): Scenario {
  const at = sgt(addDays(HISTORY.last, 11), '09:20')
  return {
    name: 'ten-days-away',
    at,
    events: threeWeeks().events,
    mirror: calendarVariant('currentButEmpty', at),
    tokens: { mirror: true },
  }
}

/** Two silent days: the ordinary case the product is judged on. */
export function twoDaysAway(): Scenario {
  const at = sgt(addDays(HISTORY.last, 3), '09:20')
  return { ...tenDaysAway(), name: 'two-days-away', at, mirror: calendarVariant('currentButEmpty', at) }
}

// ============================================================================
// Overlapping influences
// ============================================================================

export const EVENING_STUDY = 'ctx-evening-study'
export const RELEASE = 'item-release-sign-off'

/**
 * A break through Monday, a confirmed release inside it, and an evening study
 * window that has nothing to do with either. Opens on Sunday morning, two hours
 * before the release is due.
 */
export function overlapping(): Scenario {
  const at = sgt('2027-01-03', '09:00')
  const device = new FakeDevice()
  winterBreak(device, sgt('2026-12-30', '21:10'))
  device
    .context(sgt('2026-12-28', '20:00'), EVENING_STUDY, {
      label: 'Evening study',
      heading: 'Study time',
      startAt: sgtIso('2026-12-28'),
      startDay: '2026-12-28',
      endAt: sgtIso('2027-02-01'),
      endDay: '2027-01-31',
      areas: ['self'],
      window: { startMin: 20 * 60, endMin: 22 * 60 },
      effect: 'emphasise',
    })
    .towerItem(sgt('2026-12-29', '16:00'), RELEASE, { text: 'Release sign-off' })
    .areaLink(sgt('2026-12-29', '16:01'), `tower:${RELEASE}`, {
      areas: ['build'],
      dueAt: sgtIso('2027-01-03', '11:00'),
      estimateMin: 15,
    })
  return {
    name: 'overlapping',
    at,
    events: device.events,
    mirror: mirrorOf({ generatedAt: at - 6 * MINUTE, events: [], calendars: Object.values(CALENDARS) }),
    tokens: { mirror: true },
  }
}

/** Two commitments that cannot both be met: thirty minutes left, and forty minutes of work due in it. */
export function conflicting(): Scenario {
  const at = sgt('2027-01-12', '16:20')
  const device = new FakeDevice()
  const due = sgtIso('2027-01-12', '16:50')
  device
    .towerItem(at - 3 * HOUR, 'item-kite-permit', { text: 'Kite permit form' })
    .areaLink(at - 3 * HOUR + 1000, 'tower:item-kite-permit', { areas: ['build'], dueAt: due, estimateMin: 20 })
    .towerItem(at - 2 * HOUR, 'item-lantern-quote', { text: 'Lantern quote' })
    .areaLink(at - 2 * HOUR + 1000, 'tower:item-lantern-quote', { areas: ['work'], dueAt: due, estimateMin: 20 })
  return {
    name: 'conflicting',
    at,
    events: device.events,
    mirror: mirrorOf({ generatedAt: at - 6 * MINUTE, events: [], calendars: Object.values(CALENDARS) }),
    tokens: { mirror: true },
  }
}

export { afternoon }
