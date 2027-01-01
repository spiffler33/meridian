/**
 * A device with a life on it, and a settings file about to be brought in.
 *
 * The file is docs/meridian-2027/examples/settings-complete.example.json: five
 * intentions and twelve habits. It is read from there and never copied, so the
 * document and the tests cannot drift apart. Nothing of it is seeded: a test
 * that wants it on the device imports it through the screen.
 *
 * What was there before is here. All of it is invented.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { CompassDevice, daysFrom } from '../support/compass'
import { MINUTE, sgt } from '../support/instants'
import { mirrorOf } from '../support/mirror'
import { REPO_ROOT } from '../support/origin'
import type { Scenario } from '../support/seed'
import { CALENDARS } from './calendars'
import { NOW, YESTERDAY, oldMeridian } from './compass'

export const COMPLETE = readFileSync(path.join(REPO_ROOT, 'docs/meridian-2027/examples/settings-complete.example.json'), 'utf8')

interface FileGoal extends Record<string, unknown> {
  id: string
  area: 'health' | 'work' | 'family' | 'build' | 'self'
  text: string
  name?: string
  intentionYear?: number
}
export const PROFILE = JSON.parse(COMPLETE) as Record<string, unknown> & { goals: FileGoal[]; labels: Record<string, string>; weights: Record<string, number> }
export const INTENTIONS = PROFILE.goals.filter(goal => goal.intentionYear !== undefined)
export const HABITS = PROFILE.goals.filter(goal => goal.name !== undefined) as (FileGoal & { name: string })[]
/** What the five lights are called once the file is in. */
export const LIGHTS = { health: 'Health', work: PROFILE.labels.work, family: 'Family', build: PROFILE.labels.build, self: 'Self' } as const

/** A habit that was here before the file and is in no file. */
export const OWN = { id: 'goal-own-whittling', name: 'Whittling', text: 'Something whittled every so often' } as const
/** One note on one old day, one old tick, one old pulse: what the import may not disturb. */
export const BEFORE = { day: '2027-01-03', note: 'Frost on the jetty.', pulse: 'mended the long oar', tick: 'Ten pages' } as const

/**
 * Two months of the old app, a month of the new, and three of the file's goals
 * as version 1 knew them: a sentence and a number, and none of what makes a
 * habit.
 */
export function aLifeBefore(): Scenario {
  const written = sgt('2026-12-01', '09:00')
  const device = new CompassDevice()
  oldMeridian(device)
  device
    .dailyEntry(sgt(BEFORE.day, '22:00'), BEFORE.day, { reflection: BEFORE.note })
    .tick(sgt(BEFORE.day, '22:01'), 'habit-pages', BEFORE.day)
    .pulse(sgt(BEFORE.day, '11:00'), 'pulse-long-oar', BEFORE.pulse)
    .towerItem(sgt('2027-01-04', '10:00'), 'item-oarlocks', { text: 'Oil the oarlocks' })
    .towerItem(sgt('2027-01-05', '10:00'), 'item-lantern-order', { text: 'Order lantern paper' })
    .countable(written, OWN.id, { area: 'build', kind: 'wish', name: OWN.name, text: OWN.text, cadence: { count: 2, per: 'week', unit: 'days' }, sources: { manual: true, pulse: 'ask' } })
    .taps(OWN.id, ['2026-12-12', '2026-12-19', BEFORE.day, '2027-01-08'])
  const asVersionOne: Record<string, unknown>[] = [
    { id: 'complete-swim', area: 'health', kind: 'wish', text: 'Swim now and then', cadence: { count: 2, per: 'week' }, limit: null },
    { id: 'complete-supper-together', area: 'family', kind: 'wish', text: 'Supper together', cadence: { count: 3, per: 'week' }, limit: null },
    { id: 'complete-suppers', area: 'health', kind: 'limit', text: 'Not too many late suppers', cadence: null, limit: { max: 3, per: 'week' } },
  ]
  asVersionOne.forEach(({ id, ...fields }, index) =>
    device.upsert(written + (index + 1) * MINUTE, 'goal', String(id), {
      ...fields,
      window: null,
      counts: null,
      intentionYear: null,
      active: true,
      source: 'direction',
      sourceRef: null,
      at: new Date(written).toISOString(),
    })
  )
  return {
    name: 'a-life-before',
    at: NOW,
    events: device.events,
    mirror: mirrorOf({ generatedAt: NOW - 6 * MINUTE, events: [], calendars: Object.values(CALENDARS) }),
    tokens: { mirror: true },
  }
}

/**
 * The same, and three weeks of what such an owner would have recorded about the
 * twelve, so that a month has something in it. Two late suppers on one evening
 * are among them, from two notes.
 */
export function aLifeWithHabits(): Scenario {
  const before = aLifeBefore()
  const since = new CompassDevice('fade000c')
  const id = (name: string) => HABITS.find(habit => habit.name === name)!.id
  since
    .taps(id('Stretch'), [...daysFrom('2027-01-01', '2027-01-05'), ...daysFrom('2027-01-07', YESTERDAY)])
    .taps(id('Swim'), ['2026-12-22', '2026-12-24', '2026-12-27', '2026-12-29', '2026-12-31', '2027-01-02', '2027-01-05', '2027-01-07', '2027-01-09'])
    .taps(id('Harbour walk'), ['2026-12-26', '2027-01-02', '2027-01-10'])
    .pulse(sgt(YESTERDAY, '21:10'), 'pulse-late-one', 'soup at ten')
    .pulse(sgt(YESTERDAY, '22:30'), 'pulse-late-two', 'and toast after that')
    .fromNote(sgt(YESTERDAY, '21:10'), 'pulse-late-one', id('Late suppers'), YESTERDAY, { times: 1 })
    .fromNote(sgt(YESTERDAY, '22:30'), 'pulse-late-two', id('Late suppers'), YESTERDAY, { times: 1 })
    .taps(id('Plan the day'), ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-08', YESTERDAY])
    .taps(id('Leave before dark'), ['2027-01-06', '2027-01-08'])
    .taps(id('Supper together'), ['2026-12-28', '2026-12-30', '2027-01-01', '2027-01-03', '2027-01-04', '2027-01-06', '2027-01-08', '2027-01-09', YESTERDAY])
    .taps(id('Read aloud'), ['2027-01-04', '2027-01-07', '2027-01-09'])
    .tap(id('Orchard'), '2027-01-02')
    .taps(id('Catalogue'), ['2027-01-04', '2027-01-06', '2027-01-09', YESTERDAY])
  for (const day of daysFrom('2027-01-05', YESTERDAY)) since.missed(id('Past midnight'), day)
  return { ...before, name: 'a-life-with-habits', events: [...before.events, ...since.events] }
}
