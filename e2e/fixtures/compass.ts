/**
 * The compass build's scenarios: countable goals inside the five lights, and
 * what was said about them. One builder for each row of the table "Tests that
 * decide whether this can ship" (docs/meridian-2027/NEXT.md).
 *
 * All of it is invented. Nobody swims here, no kite exists, and no number was
 * taken from anybody. Areas keep their default names.
 *
 * January 2027 begins on a Friday: the 4th and the 11th are Mondays, and the
 * clock these scenarios open at is Tuesday the 12th, 14:15, in Singapore.
 */

import { addDays, HOUR, MINUTE, sgt, sgtIso } from '../support/instants'
import { CompassDevice, daysFrom } from '../support/compass'
import type { HabitSeed } from '../support/compass'
import { FakeDevice } from '../support/journal'
import type { FakeCoding, JournalEvent } from '../support/journal'
import { mirrorOf, timed } from '../support/mirror'
import type { Scenario } from '../support/seed'
import { CALENDARS, calendarVariant } from './calendars'

/** Tuesday 12 January 2027, a quarter past two. */
export const TODAY = '2027-01-12'
export const YESTERDAY = '2027-01-11'
export const NOW = sgt(TODAY, '14:15')

/** When the fictional owner wrote their goals down. Before everything recorded about them. */
const WRITTEN = sgt('2026-11-30', '09:00')

const EVERY_CALENDAR = Object.values(CALENDARS)
const CALENDAR_AREAS = {
  [CALENDARS.training]: ['health' as const],
  [CALENDARS.team]: ['work' as const],
  [CALENDARS.household]: ['family' as const],
}

/** A current calendar with nothing on it, so that silence on the lake is about goals and not about the mirror. */
const quietCalendar = (at: number) => mirrorOf({ generatedAt: at - 6 * MINUTE, events: [], calendars: EVERY_CALENDAR })

// ============================================================================
// The goals, one of each shape
// ============================================================================

/** A weekly target counted in occurrences, which a clear report may check off by itself. */
export const SWIM = { id: 'goal-swim', name: 'Swim' } as const
/** A daily one. The old checklist's Stretch is mapped to it. */
export const STRETCH = { id: 'goal-stretch', name: 'Stretch' } as const
/** A ceiling. Never a number to reach. */
export const SUPPERS = { id: 'goal-late-suppers', name: 'Late suppers' } as const
/** Asked on working days only. */
export const PLAN = { id: 'goal-plan-the-day', name: 'Plan the day' } as const
/** A weekly target counted in days. */
export const TOGETHER = { id: 'goal-supper-together', name: 'Supper together' } as const
/** A nicety. */
export const BENCH = { id: 'goal-workshop-bench', name: 'Workshop bench' } as const
/** A monthly one. */
export const FINISH = { id: 'goal-finish-one', name: 'Finish one thing' } as const
/** A day's measured amount decides whether the day counts. */
export const PAGES = { id: 'goal-ten-pages-aloud', name: 'Read aloud' } as const
/** The owner's sentence, and nothing to count. */
export const DARK = { id: 'goal-before-dark', text: 'Leave the desk before dark' } as const

const DIRECT = { manual: true, pulse: 'direct' } as const

export const COUNTABLES: readonly (HabitSeed & { id: string })[] = [
  {
    id: SWIM.id,
    area: 'health',
    name: SWIM.name,
    text: 'Swim at the lido, three times a week',
    aliases: ['laps', 'the lido'],
    importance: 'essential',
    cadence: { count: 3, per: 'week', unit: 'times' },
    sources: DIRECT,
  },
  {
    id: STRETCH.id,
    area: 'health',
    name: STRETCH.name,
    text: 'Stretch once a day',
    importance: 'important',
    cadence: { count: 1, per: 'day', unit: 'days' },
    counts: { habits: ['habit-stretch'] },
    sources: DIRECT,
  },
  {
    id: SUPPERS.id,
    area: 'health',
    kind: 'limit',
    name: SUPPERS.name,
    text: 'No more than two late suppers a week',
    importance: 'nice',
    limit: { max: 2, per: 'week', unit: 'days' },
    sources: DIRECT,
  },
  {
    id: PLAN.id,
    area: 'work',
    name: PLAN.name,
    text: 'Plan the day before the first reply',
    importance: 'important',
    cadence: { count: 1, per: 'day', unit: 'days' },
    days: [1, 2, 3, 4, 5],
    sources: { manual: true, pulse: 'ask' },
  },
  { id: DARK.id, area: 'work', kind: 'wish', text: DARK.text },
  {
    id: TOGETHER.id,
    area: 'family',
    name: TOGETHER.name,
    text: 'Supper together most evenings',
    importance: 'essential',
    cadence: { count: 4, per: 'week', unit: 'days' },
    sources: DIRECT,
  },
  {
    id: PAGES.id,
    area: 'family',
    kind: 'wish',
    name: PAGES.name,
    text: 'Ten pages aloud at bedtime, a few nights a week',
    importance: 'important',
    cadence: { count: 3, per: 'week', unit: 'days' },
    measure: { unit: 'pages', atLeast: 10 },
    sources: DIRECT,
  },
  {
    id: BENCH.id,
    area: 'build',
    kind: 'wish',
    name: BENCH.name,
    text: 'Time at the workshop bench',
    importance: 'nice',
    cadence: { count: 2, per: 'week', unit: 'times' },
    sources: DIRECT,
  },
  {
    id: FINISH.id,
    area: 'build',
    name: FINISH.name,
    text: 'One thing finished each month',
    importance: 'important',
    cadence: { count: 1, per: 'month', unit: 'times' },
    sources: { manual: true, pulse: 'ask' },
  },
  // Self has none, on purpose: an area with no goal is still a light.
]

/** Write some of them, or all. */
function countables(device: CompassDevice, ids?: readonly string[]): CompassDevice {
  COUNTABLES.filter(goal => ids === undefined || ids.includes(goal.id)).forEach(({ id, ...seed }, index) =>
    device.countable(WRITTEN + index * MINUTE, id, seed)
  )
  return device
}

// ============================================================================
// The old Meridian's records
// ============================================================================

const coded = (signal: FakeCoding['signal'], domain: string, activity: string, more: Partial<FakeCoding> = {}): FakeCoding => ({
  signal,
  domain,
  activity,
  ...more,
})

/**
 * Two months of the app as it was: its own habits and ticks, two ticks for
 * habits that were only ever the built-in defaults and were never stored, one
 * habit put away on purpose, tasks, notes, rest days, a pack, themes, and the
 * settings that are about to go.
 *
 * Every kind of record the old screens drew is here at least once, older than a
 * fortnight, so that "still readable" can be asked of each.
 */
export function oldMeridian(device: FakeDevice): FakeDevice {
  const start = sgt('2026-11-20', '07:00')
  device
    .profile(start, {
      display_name: 'Test Owner',
      kcal_target: 2100,
      ai_tone: 'wise',
      personal_context: 'Building kites. Would like to sail more.',
    })
    .yearTheme(start + MINUTE, 2026, 'A year of small boats')
    .yearTheme(start + 2 * MINUTE, 2027, 'A slower tide')
    .habit(start + 3 * MINUTE, 'habit-stretch', { label: 'Stretch', category: 'health', sort_order: 0 })
    .habit(start + 4 * MINUTE, 'habit-pages', { label: 'Ten pages', category: 'learning', sort_order: 1 })
    .habit(start + 5 * MINUTE, 'habit-tidy-desk', { label: 'Tidy desk', category: 'work', sort_order: 2 })
    .habit(start + 6 * MINUTE, 'habit-cold-swim', {
      label: 'Cold swim',
      category: 'health',
      sort_order: 3,
      archived_at: sgtIso('2026-12-10', '08:00'),
    })
    .pulseVocab(start + 7 * MINUTE, {
      domains: ['studio', 'workshop', 'household', 'garden'],
      activities: { swim: 'garden', make: 'workshop', eating: 'household' },
      people: ['household'],
    })
    .upsert(start + 8 * MINUTE, 'pack', 'pack-oars', {
      label: 'Rowing lessons',
      total: 12,
      created_at: sgtIso('2026-11-20', '07:08'),
      archived_at: null,
    })

  daysFrom('2026-11-21', YESTERDAY).forEach((day, index) => {
    if (index % 2 === 0) device.tick(sgt(day, '07:10'), 'habit-stretch', day)
    if (index % 3 !== 1) device.tick(sgt(day, '22:05'), 'habit-pages', day)
    if (index % 5 === 0) device.tick(sgt(day, '18:00'), 'habit-tidy-desk', day)
    if (day <= '2026-12-09' && index % 4 === 0) device.tick(sgt(day, '06:40'), 'habit-cold-swim', day)
    // Ticked on a device that never customised its list, so nothing defines them.
    if (day <= '2026-11-28') device.tick(sgt(day, '21:00'), 'read', day).tick(sgt(day, '21:01'), 'sleep', day)
    if (index % 9 === 3) device.dailyEntry(sgt(day, '22:20'), day, { reflection: 'Quiet evening, clear head.' })
    if (index % 13 === 6) device.dailyEntry(sgt(day, '09:00'), day, { is_holiday: true })
    if (index % 7 === 2) {
      device.upsert(sgt(day, '08:30'), 'task', `task-${day}`, {
        date: day,
        category: 'work',
        text: 'Measure the spar',
        completed: index % 2 === 0,
        first_step: null,
        sort_order: 0,
        created_at: sgtIso(day, '08:30'),
        completed_at: null,
      })
    }
    if (index % 8 === 1) {
      device.upsert(sgt(day, '17:00'), 'packSession', `session-${day}`, {
        pack_id: 'pack-oars',
        date: day,
        note: 'Wind from the east',
        created_at: sgtIso(day, '17:00'),
      })
    }
  })
  return device
}

/** A reflection, a tick and a task on this day, seven weeks before the clock. */
export const A_LONG_TIME_AGO = { day: '2026-11-24', note: 'Quiet evening, clear head.' } as const

/** A few coded notes this year, so the older views have something in them. */
function notes(device: FakeDevice): FakeDevice {
  return device
    .pulse(sgt('2027-01-05', '20:50'), 'pulse-aloud-5', 'twelve pages aloud tonight')
    .pulse(sgt('2027-01-08', '20:50'), 'pulse-aloud-8', 'six pages and they were asleep')
    .pulse(sgt('2027-01-09', '20:50'), 'pulse-aloud-9', 'ten pages exactly')
    .codedPulse(sgt('2027-01-08', '07:40'), 'pulse-lido-friday', 'swam twenty lengths at the lido', coded('event', 'garden', 'swim'))
    .codedPulse(sgt('2027-01-08', '21:50'), 'pulse-late-stew', 'late stew after the launch', coded('event', 'household', 'eating', { nutrition: { kcal: 640, kcalSource: 'estimated' } }))
    .codedPulse(sgt('2027-01-09', '11:05'), 'pulse-spar', 'varnished the second kite spar', coded('block', 'workshop', 'make'))
    .codedPulse(sgt(YESTERDAY, '19:30'), 'pulse-supper', 'board game after supper, all of us', coded('event', 'household', 'play', { people: ['household'] }))
    .codedPulse(sgt(TODAY, '08:05'), 'pulse-porridge', 'porridge, about 310', coded('event', 'household', 'eating', { nutrition: { kcal: 310, kcalSource: 'stated' } }))
    .codedPulse(sgt(TODAY, '12:40'), 'pulse-stew', 'some of the stew', coded('event', 'household', 'eating', { nutrition: { kcal: null, kcalSource: 'estimated' } }))
    .pulse(sgt(TODAY, '13:20'), 'pulse-gate', 'fixed the squeaky gate')
}

// ============================================================================
// The fictional owner: everything at once, for looking at
// ============================================================================

export const SIGN_OFF = 'item-project-sign-off'

/**
 * One device with the old records and the new ones on it, on an ordinary
 * Tuesday afternoon. The same profile is photographed before and after this
 * build, so that what differs between the pictures is the app.
 */
export function fictionalOwner(at = NOW): Scenario {
  const device = new CompassDevice()
  oldMeridian(device)
  countables(device)
  notes(device)
  device
    .taps(SWIM.id, ['2026-12-22', '2026-12-24', '2026-12-27', '2026-12-29', '2026-12-31', '2027-01-02'])
    .taps(SWIM.id, ['2027-01-05', '2027-01-07', '2027-01-09', YESTERDAY])
    // Nothing on the 5th, here or on the old checklist, so the run that reaches yesterday is six days long.
    .taps(STRETCH.id, [...daysFrom('2026-12-28', '2027-01-04'), ...daysFrom('2027-01-06', YESTERDAY)])
    .taps(PLAN.id, [...daysFrom('2027-01-04', '2027-01-08'), YESTERDAY])
    .taps(TOGETHER.id, ['2027-01-04', '2027-01-06', '2027-01-09', '2027-01-10', YESTERDAY])
    .fromNote(sgt('2027-01-05', '20:50'), 'pulse-aloud-5', PAGES.id, '2027-01-05', { amount: { value: 12, unit: 'pages', quality: 'stated' } })
    // Six pages happened, and are not ten.
    .fromNote(sgt('2027-01-08', '20:50'), 'pulse-aloud-8', PAGES.id, '2027-01-08', { amount: { value: 6, unit: 'pages', quality: 'stated' } })
    .fromNote(sgt('2027-01-09', '20:50'), 'pulse-aloud-9', PAGES.id, '2027-01-09', { amount: { value: 10, unit: 'pages', quality: 'stated' } })
    .taps(BENCH.id, ['2027-01-03', '2027-01-06', '2027-01-09'])
    .tap(FINISH.id, '2026-12-18')
    .fromNote(sgt('2027-01-08', '21:51'), 'pulse-late-stew', SUPPERS.id, '2027-01-08', { wording: 'late stew after the launch' })
    .directionPrefs(sgt('2027-01-02', '09:00'), {
      mapCalendars: CALENDAR_AREAS,
      mapDomains: { studio: ['work'], workshop: ['build'], household: ['family'], garden: ['health'] },
    })
    .towerItem(sgt(YESTERDAY, '18:20'), SIGN_OFF, { text: 'Project sign-off' })
    .areaLink(sgt(YESTERDAY, '18:21'), `tower:${SIGN_OFF}`, { areas: ['build'], dueAt: sgtIso(TODAY, '17:00'), estimateMin: 20 })
    .towerItem(sgt('2027-01-06', '10:00'), 'item-kite-permit', { text: 'Kite permit form', expects_by: '2027-01-14', effort: 'quick' })
    .towerItem(sgt('2027-01-04', '10:00'), 'item-lantern-order', { text: 'Order lantern paper' })
    .towerItem(sgt('2026-12-30', '10:00'), 'item-harbour-map', { text: 'Harbour map', status: 'waiting', waiting_on: 'the map shop' })
    .towerItem(sgt('2026-12-20', '10:00'), 'item-little-boat', { text: 'Varnish the little boat', status: 'someday' })
    .context(sgt('2027-01-04', '20:00'), 'ctx-evening-study', {
      label: 'Evening study',
      startAt: sgtIso('2027-01-04'),
      startDay: '2027-01-04',
      endAt: sgtIso('2027-02-01'),
      endDay: '2027-01-31',
      areas: ['self'],
      window: { startMin: 20 * 60, endMin: 22 * 60 },
      effect: 'emphasise',
    })
  return { name: 'fictional-owner', at, events: device.events, mirror: calendarVariant('current', at), tokens: { mirror: true } }
}

// ============================================================================
// Row 1. Contexts that overlap
// ============================================================================

export const RELEASE = { id: 'item-release-decision', title: 'Release decision' } as const

/** Three names nobody would put in a list, each with a scope of its own. */
export const ARBITRARY = [
  { name: 'The fortnight of the paper lanterns', from: '2027-01-10', through: '2027-01-23', areas: ['Family'], asks: 'Protect this time' },
  { name: 'Varnish drying, windows open', from: '2027-01-11', through: '2027-01-14', areas: ['Health', 'Self'], asks: 'Go easy on it' },
  { name: '7b (see the tide table)', from: '2027-01-12', through: '2027-02-28', areas: ['Build'], asks: 'Lean toward it' },
] as const

/** No context at all, and one real decision due within the hour. */
export function noContext(): Scenario {
  const device = new FakeDevice()
    .directionPrefs(sgt('2027-01-05', '09:00'), { mapCalendars: CALENDAR_AREAS })
    .towerItem(sgt(YESTERDAY, '16:00'), RELEASE.id, { text: RELEASE.title })
    .areaLink(sgt(YESTERDAY, '16:01'), `tower:${RELEASE.id}`, { areas: ['work'], dueAt: sgtIso(TODAY, '15:00'), estimateMin: 10 })
  return { name: 'no-context', at: NOW, events: device.events, mirror: quietCalendar(NOW), tokens: { mirror: true } }
}

// ============================================================================
// Row 2. Arriving: fresh, emptied on purpose, long used, and away
// ============================================================================

/**
 * Somebody who had habits and goals and put every one of them away. An empty
 * list here is an answer, and nothing may fill it in again.
 */
export function emptiedOnPurpose(): Scenario {
  const device = new CompassDevice()
  device
    .habit(sgt('2026-12-01', '08:00'), 'habit-stretch', { label: 'Stretch', category: 'health' })
    .tick(sgt('2026-12-02', '08:00'), 'habit-stretch', '2026-12-02')
    .upsert(sgt('2026-12-20', '08:00'), 'habit', 'habit-stretch', { archived_at: sgtIso('2026-12-20', '08:00') })
  countables(device, [SWIM.id])
  device.tap(SWIM.id, '2026-12-05').remove(sgt('2026-12-20', '08:01'), 'goal', SWIM.id)
  return { name: 'emptied-on-purpose', at: NOW, events: device.events, mirror: quietCalendar(NOW), tokens: { mirror: true } }
}

/** Two months of the app as it was, and nothing of the new kinds. Nobody has mapped anything to anything. */
export function oldJournal(): Scenario {
  const device = oldMeridian(new FakeDevice())
  return { name: 'old-journal', at: NOW, events: device.events, mirror: quietCalendar(NOW), tokens: { mirror: true } }
}

/** The last day before the silence. */
export const LAST_SEEN = '2027-01-11'

/** The fictional owner's record, and then ten days in which nothing at all was said. Opens on Friday 22 January. */
export function tenSilentDays(): Scenario {
  const at = sgt(addDays(LAST_SEEN, 11), '09:20')
  const before = fictionalOwner().events.filter(event => event.ts < sgt(TODAY) && event.entityId !== `tower:${SIGN_OFF}` && event.entityId !== SIGN_OFF)
  return { name: 'ten-silent-days', at, events: before, mirror: quietCalendar(at), tokens: { mirror: true } }
}

// ============================================================================
// Rows 3 and 4. One thing said two ways, and two things said one way
// ============================================================================

/** Countable goals with a little history, and nothing said about yesterday or today. */
export function aQuietTuesday(extra: readonly JournalEvent[] = []): Scenario {
  const device = countables(new CompassDevice())
    .taps(SWIM.id, ['2027-01-05', '2027-01-07'])
    .taps(STRETCH.id, daysFrom('2027-01-07', '2027-01-10'))
  return {
    name: 'a-quiet-tuesday',
    at: NOW,
    events: [...device.events, ...extra],
    mirror: quietCalendar(NOW),
    tokens: { mirror: true },
  }
}

/** A goal for walking as well, so that a sentence about swimming and walking has somewhere to go. */
export const WALK = { id: 'goal-walk', name: 'Walk' } as const

export function swimmingAndWalking(): Scenario {
  const walk = new CompassDevice('fade0005').countable(WRITTEN, WALK.id, {
    area: 'health',
    name: WALK.name,
    text: 'A walk most days',
    importance: 'nice',
    cadence: { count: 4, per: 'week', unit: 'days' },
    sources: DIRECT,
  })
  return { ...aQuietTuesday(walk.events), name: 'swimming-and-walking' }
}

// ============================================================================
// Row 5. A run of twenty-three
// ============================================================================

/** Friday 18 December to Saturday 9 January: twenty-three days, every one confirmed. */
export const RUN = { first: '2026-12-18', last: '2027-01-09', length: 23 } as const
/** Two days nobody has said anything about. */
export const GAP = ['2027-01-10', '2027-01-11'] as const

export function twentyThreeDays(): Scenario {
  const device = countables(new CompassDevice(), [STRETCH.id]).taps(STRETCH.id, daysFrom(RUN.first, RUN.last))
  return { name: 'twenty-three-days', at: NOW, events: device.events, mirror: quietCalendar(NOW), tokens: { mirror: true } }
}

// ============================================================================
// Row 6. Weights 5, 3 and 1
// ============================================================================

/**
 * Build holds three weekly targets, worth 5, 3 and 1, standing at four of five,
 * two of three and one of one in the seven days ending today:
 *
 *   (5 × 0.8 + 3 × 2/3 + 1 × 1) / 9 = 7/9   →  0.30 + 0.70 × 7/9 = 0.8444
 *
 * A third session of the middle one makes it 8/9, and 0.9222. The other areas
 * are the three ends of the scale: Health has one goal explicitly not met,
 * Family has one nobody has said anything about, Self has one that is full, and
 * Work has none at all.
 */
export const WEIGHTED = {
  five: { id: 'goal-weight-five', name: 'Bench time' },
  three: { id: 'goal-weight-three', name: 'Sketching' },
  one: { id: 'goal-weight-one', name: 'Sweep the floor' },
  zero: { id: 'goal-zero', name: 'Cold dip' },
  unknown: { id: 'goal-unknown', name: 'Letters home' },
  full: { id: 'goal-full', name: 'Sit by the water' },
} as const

export const GLOW = { before: 0.8444, after: 0.9222, zero: 0.3, unknown: 0.65, full: 1, none: 0.65 } as const

export function weights(): Scenario {
  const device = new CompassDevice()
  const weekly = (count: number) => ({ count, per: 'week' as const, unit: 'times' })
  device
    .countable(WRITTEN, WEIGHTED.five.id, { area: 'build', name: WEIGHTED.five.name, text: 'Five sessions at the bench', importance: 'essential', cadence: weekly(5), sources: DIRECT })
    .countable(WRITTEN + MINUTE, WEIGHTED.three.id, { area: 'build', name: WEIGHTED.three.name, text: 'Three sketching sessions', importance: 'important', cadence: weekly(3), sources: DIRECT })
    .countable(WRITTEN + 2 * MINUTE, WEIGHTED.one.id, { area: 'build', name: WEIGHTED.one.name, text: 'Sweep up once a week', importance: 'nice', cadence: weekly(1), sources: DIRECT })
    .countable(WRITTEN + 3 * MINUTE, WEIGHTED.zero.id, { area: 'health', name: WEIGHTED.zero.name, text: 'A cold dip once a day', importance: 'important', cadence: { count: 1, per: 'day', unit: 'days' }, sources: DIRECT })
    .countable(WRITTEN + 4 * MINUTE, WEIGHTED.unknown.id, { area: 'family', name: WEIGHTED.unknown.name, text: 'A letter a week', importance: 'important', cadence: weekly(1), sources: DIRECT })
    .countable(WRITTEN + 5 * MINUTE, WEIGHTED.full.id, { area: 'self', name: WEIGHTED.full.name, text: 'Sit by the water once a week', importance: 'important', cadence: weekly(1), sources: DIRECT })
    .taps(WEIGHTED.five.id, ['2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10'])
    .taps(WEIGHTED.three.id, ['2027-01-08', '2027-01-10'])
    .tap(WEIGHTED.one.id, '2027-01-09')
    .tap(WEIGHTED.full.id, '2027-01-10')
  // Nothing done, and said so, on every day anybody could look at.
  for (const day of daysFrom('2026-12-15', YESTERDAY)) device.missed(WEIGHTED.zero.id, day)
  device.missed(WEIGHTED.zero.id, TODAY, sgt(TODAY, '08:00'))
  return { name: 'weights', at: NOW, events: device.events, mirror: quietCalendar(NOW), tokens: { mirror: true } }
}

/** Family holds one habit nobody put a number on, and nothing else: it can be checked and is weighed against nothing. Work holds one plain sentence. */
export const LETTERS = { id: 'goal-letters', name: 'Write to somebody' } as const

export function noNumber(): Scenario {
  const device = countables(new CompassDevice(), [DARK.id]).countable(WRITTEN, LETTERS.id, {
    area: 'family',
    kind: 'wish',
    name: LETTERS.name,
    text: 'Write to somebody now and then',
    sources: DIRECT,
  })
  return { name: 'no-number', at: NOW, events: device.events, mirror: quietCalendar(NOW), tokens: { mirror: true } }
}

/** The same target in two areas, met on the same day: seven hours of it in Build, eleven in Work. */
export function longHours(): Scenario {
  const device = new CompassDevice()
  const stretches = [
    { area: 'build', id: 'goal-build-session', pulse: 'pulse-build-session', said: 'seven hours at it', hours: 7 },
    { area: 'work', id: 'goal-work-session', pulse: 'pulse-work-session', said: 'eleven hours at it', hours: 11 },
  ] as const
  for (const { area, id, pulse, said, hours } of stretches) {
    device
      .pulse(sgt(YESTERDAY, '19:59'), pulse, said)
      .countable(WRITTEN, id, {
        area,
        name: 'A real session',
        text: 'One real session a week',
        importance: 'important',
        cadence: { count: 1, per: 'week', unit: 'times' },
        sources: DIRECT,
      })
      .fromNote(sgt(YESTERDAY, '20:00'), pulse, id, YESTERDAY, { times: 1, amount: { value: hours, unit: 'hours', quality: 'stated' } })
  }
  return { name: 'long-hours', at: NOW, events: device.events, mirror: quietCalendar(NOW), tokens: { mirror: true } }
}

// ============================================================================
// Row 7. A ceiling
// ============================================================================

/** Three finished local weeks: nobody said, somebody said about every day, and one too many. */
export const WEEKS = {
  unknown: { first: '2026-12-21', last: '2026-12-27' },
  covered: { first: '2026-12-28', last: '2027-01-03' },
  broken: { first: '2027-01-04', last: '2027-01-10' },
} as const
export const THIRD_SUPPER = '2027-01-09'

/** Sunday evening at the end of the broken week, before anybody has looked. */
export function ceiling(at = sgt(WEEKS.broken.last, '20:00')): Scenario {
  const device = countables(new CompassDevice(), [SUPPERS.id, TOGETHER.id])
  const covered = daysFrom(WEEKS.covered.first, WEEKS.covered.last)
  for (const day of covered) {
    if (day === '2026-12-30' || day === '2027-01-02') device.tap(SUPPERS.id, day)
    else device.missed(SUPPERS.id, day)
  }
  device.taps(SUPPERS.id, ['2027-01-05', '2027-01-07', THIRD_SUPPER])
  device.taps(TOGETHER.id, ['2027-01-04', '2027-01-06', '2027-01-08', '2027-01-09'])
  return { name: 'ceiling', at, events: device.events, mirror: quietCalendar(at), tokens: { mirror: true } }
}

// ============================================================================
// Row 8. A morning of work, and the call after it
// ============================================================================

export const MORNING_PARTS = [
  { id: 'replies', label: 'Replies that matter' },
  { id: 'team', label: 'Direction for the team' },
  { id: 'piece', label: 'One real piece of work' },
] as const

/** The day's calendar as the mirror writes it at some moment: one call, at half past six. */
export const oneLateCall = (at: number) =>
  mirrorOf({
    generatedAt: at - 6 * MINUTE,
    events: [timed(CALENDARS.team, 'Late call', sgt(TODAY, '18:30'), sgt(TODAY, '19:00'))],
    calendars: EVERY_CALENDAR,
  })

/** First check of the month, while the work window is still open. */
export function morningAndPlan(at = sgt(TODAY, '13:45')): Scenario {
  const device = countables(new CompassDevice(), [PLAN.id])
  device.directionPrefs(sgt('2027-01-05', '09:00'), {
    mapCalendars: CALENDAR_AREAS,
    workMorning: { enabled: true, window: { startMin: 540, endMin: 840, days: [1, 2, 3, 4, 5] }, parts: [...MORNING_PARTS] },
  })
  return { name: 'morning-and-plan', at, events: device.events, mirror: oneLateCall(at), tokens: { mirror: true } }
}

/** Tuesday at eleven: the morning is protected until noon, and there is that one call. */
export function workingMorning(at = sgt(TODAY, '11:00')): Scenario {
  const device = countables(new CompassDevice(), [PLAN.id])
  device.taps(PLAN.id, [...daysFrom('2027-01-04', '2027-01-08'), YESTERDAY]).directionPrefs(sgt('2027-01-05', '09:00'), {
    mapCalendars: CALENDAR_AREAS,
    workMorning: { enabled: true, window: { startMin: 9 * 60, endMin: 12 * 60, days: [1, 2, 3, 4, 5] }, parts: [...MORNING_PARTS] },
  })
  return { name: 'working-morning', at, events: device.events, mirror: oneLateCall(at), tokens: { mirror: true } }
}

// ============================================================================
// Row 10. Two devices
// ============================================================================

/** The same quiet Tuesday with its journal backed up, for anything about sync. */
export function backedUp(): Scenario {
  return { ...aQuietTuesday(), name: 'backed-up', tokens: { journal: true, mirror: true } }
}

/** What the laptop did while the phone was out of reach: checked the swim the phone is about to be told of. */
export function meanwhileOnTheLaptop(at = NOW - 2 * HOUR): JournalEvent[] {
  return new CompassDevice('fade0006').tap(SWIM.id, YESTERDAY, at).events
}
