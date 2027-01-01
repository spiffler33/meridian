/**
 * The regression table of docs/meridian-2027/ACCEPTANCE.md, the rows that show.
 *
 * Returning, day change, work, context, scope, evidence, consent and calendar,
 * each as the owner would meet it on the production build. Sync is
 * sync.spec.ts, navigation routes.spec.ts, capture capture.spec.ts and
 * voice.spec.ts, privacy privacy.spec.ts, the exchange exchange.spec.ts.
 *
 * Proves: what the screen says in each of these states, and what it writes.
 * Does not prove: that every combination was thought of. The projection's own
 * rules are tested by the hundred in src/direction.
 */

import type { Locator, Page } from '@playwright/test'

import { CALENDARS } from '../fixtures/calendars'
import type { CalendarVariant } from '../fixtures/calendars'
import {
  EVENING_STUDY,
  WINTER_BREAK,
  conflicting,
  fresh,
  overlapping,
  populated,
  tenDaysAway,
  twoDaysAway,
  walkthroughB,
} from '../fixtures/scenarios'
import { directionReady } from '../support/direction'
import { MINUTE, sgt } from '../support/instants'
import { FakeDevice } from '../support/journal'
import { mirrorOf, timed } from '../support/mirror'
import { AREA_LABELS, sceneReady, settled } from '../support/scene'
import type { AreaLabel } from '../support/scene'
import { jumpTo, launch, queuedEvents, seed } from '../support/seed'
import type { Scenario } from '../support/seed'
import { expect, test } from '../support/test'

/** Words that would mean the app is keeping score, or chasing. */
const REPROACH = /streak|missed|overdue|behind|was due|catch|welcome back|you haven|0 of|days ago since/i

/** How the week has gone is one tap deeper in an area that has habits. One with none shows it at once. */
async function openWeek(sheet: Locator): Promise<void> {
  const week = sheet.getByRole('button', { name: 'This week' })
  if ((await week.count()) > 0) await week.click()
}

/** Open one light, read it, and put it away. */
async function read(page: Page, label: AreaLabel): Promise<string> {
  const { light, sheet } = await sceneReady(page)
  await light(label).click()
  await expect(sheet).toBeVisible()
  await openWeek(sheet)
  const text = await sheet.innerText()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  return text
}

/** The app comes back to the front after a while asleep. */
async function wakeAt(page: Page, at: number): Promise<void> {
  await jumpTo(page, at)
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
}

test.describe('Returning', () => {
  /** Something the owner once hoped would come by the tenth. It was never a promise. */
  const hopedFor = new FakeDevice('fade0002').towerItem(sgt('2027-01-08', '10:00'), 'item-tiller', {
    text: 'Sand the tiller',
    expects_by: '2027-01-10',
  }).events

  for (const make of [twoDaysAway, tenDaysAway]) {
    const scenario = make()
    test(`${scenario.name}: no debt, nothing invented, and today works at once`, async ({ page, wire }) => {
      await seed(page, wire, { ...scenario, events: [...scenario.events, ...hopedFor] })
      const { now, light, heading, pulse, sheet } = await sceneReady(page)
      for (const label of AREA_LABELS) await expect(light(label)).not.toHaveAccessibleName(/needs attention/)
      await expect(heading).not.toContainText('Sand the tiller')
      expect(await now.innerText()).not.toMatch(REPROACH)
      const health = await read(page, 'Health')
      expect(health).not.toMatch(REPROACH)
      // A silent day is a blank one. It is not a nought.
      expect(health).toContain('nothing recorded')
      expect(health).not.toMatch(/\b0\b/)
      expect(await queuedEvents(page), 'coming back writes nothing').toEqual([])

      await pulse.click()
      await sheet.getByRole('textbox', { name: 'The note' }).fill('Back on the water')
      await sheet.getByRole('button', { name: 'Save' }).click()
      await sheet.getByRole('button', { name: 'Build', exact: true }).click()
      await expect(sheet.getByRole('button', { name: 'Undo Build' })).toBeVisible()
      await sheet.getByRole('button', { name: 'Done', exact: true }).click()
      await expect(light('Build')).toHaveAccessibleName('Build, some evidence this week')
      expect(await read(page, 'Build')).toContain('Back on the water')

      // What was true before is still there, further back.
      await light('Health').click()
      await openWeek(sheet)
      await sheet.getByRole('button', { name: '28 days' }).click()
      expect(await sheet.innerText()).toContain('something recorded')
    })
  }
})

test.describe('Day change', () => {
  const newYear = (): Scenario => {
    const at = sgt('2026-12-31', '23:59')
    return {
      name: 'new-year',
      at,
      events: new FakeDevice()
        .habit(sgt('2026-12-20', '08:00'), 'habit-pages', { label: 'Ten pages', category: 'learning' })
        .yearTheme(sgt('2026-01-02', '08:00'), 2026, 'A year of small boats').events,
      mirror: mirrorOf({
        generatedAt: at - 6 * MINUTE,
        events: [
          timed(CALENDARS.household, 'Lantern supper', sgt('2026-12-31', '19:00'), sgt('2026-12-31', '23:58')),
          timed(CALENDARS.household, 'Harbour swim', sgt('2027-01-01', '11:00'), sgt('2027-01-01', '12:00')),
        ],
      }),
      tokens: { mirror: true },
    }
  }

  test('asleep over New Year: the day, the calendar and the year are right without a reload', async ({ page, wire }) => {
    await seed(page, wire, newYear())
    const { now, pill, light, journal, rows, dock } = await sceneReady(page)
    await expect(now.getByText('Thursday, 31 December').first()).toBeVisible()
    let loads = 0
    page.on('load', () => (loads += 1))
    await wakeAt(page, sgt('2027-01-01', '00:01'))
    await expect(now.getByText('Friday, 1 January').first()).toBeVisible()
    await expect(pill).toHaveAccessibleName(/^11:00 Harbour swim, in 10 hours 59 minutes\. /)
    // Yesterday's habit was not ticked, and nobody says so.
    expect(await now.innerText()).not.toMatch(REPROACH)
    expect(await now.innerText()).not.toContain('Ten pages')
    for (const label of AREA_LABELS) await expect(light(label)).not.toHaveAccessibleName(/needs attention/)
    await pill.click()
    await settled(page, 'open')
    await expect(rows).toHaveCount(1)
    await expect(journal).not.toContainText('Lantern supper')
    await dock('Year').click()
    await expect(page.getByText('2027', { exact: true })).toBeVisible()
    expect(loads).toBe(0)
  })

  test('midnight passes with the lake open and nobody touching it', async ({ page, wire }) => {
    await seed(page, wire, newYear())
    const { now } = await sceneReady(page)
    // Awake: the timers run, nothing announces a return.
    await page.clock.runFor(70_000)
    await expect(now.getByText('Friday, 1 January').first()).toBeVisible()
  })

  for (const { zone, stored, day, time } of [
    { zone: 'Pacific/Auckland', stored: null, day: 'Friday, 1 January', time: '16:00' },
    { zone: 'Europe/Lisbon', stored: null, day: 'Thursday, 31 December', time: '03:00' },
    { zone: 'Pacific/Auckland', stored: 'Asia/Singapore', day: 'Thursday, 31 December', time: '11:00' },
  ]) {
    test.describe(`opened in ${zone}${stored === null ? '' : `, keeping ${stored}`}`, () => {
      test.use({ timezoneId: zone })
      test('the local day and the times on it follow', async ({ page, wire }) => {
        const scenario = newYear()
        const prefs = new FakeDevice('fade0003').directionPrefs(sgt('2026-12-20', '08:00'), { timeZone: stored }).events
        await seed(page, wire, { ...scenario, events: [...scenario.events, ...prefs] })
        const { now } = await sceneReady(page)
        await expect(now.getByText(day).first()).toBeVisible()
        await wakeAt(page, sgt('2027-01-01', '10:00'))
        await expect(now.getByRole('button', { name: new RegExp(`^${time} Harbour swim, in 1 hour\\. `) })).toBeVisible()
      })
    })
  }
})

test.describe('Work', () => {
  const PARTS = [
    { id: 'replies', label: 'Replies that matter' },
    { id: 'team', label: 'Direction for the team' },
    { id: 'piece', label: 'One real piece of work' },
  ]
  const morning = (at: number): Scenario => ({
    name: 'work-morning',
    at,
    events: new FakeDevice().directionPrefs(sgt('2027-01-05', '09:00'), {
      mapCalendars: { [CALENDARS.team]: ['work'] },
      workMorning: { enabled: true, window: { startMin: 540, endMin: 720, days: [1, 2, 3, 4, 5] }, parts: PARTS },
    }).events,
    mirror: mirrorOf({
      generatedAt: at - 6 * MINUTE,
      events: [timed(CALENDARS.team, 'Late call', sgt('2027-01-12', '18:30'), sgt('2027-01-12', '19:00'))],
    }),
    tokens: { mirror: true },
  })

  test('protected, then partly covered, then released early, and the later call stays', async ({ page, wire }) => {
    await seed(page, wire, morning(sgt('2027-01-12', '10:00')))
    const { heading, pill, light, sheet } = await sceneReady(page)
    await expect(heading).toContainText('Work')
    await expect(heading).toContainText('Replies that matter · Direction for the team · One real piece of work')
    await heading.getByRole('button').click()
    await expect(sheet.getByText('Your work morning runs until 12:00.')).toBeVisible()
    await expect(sheet.getByRole('checkbox')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)

    await launch(page, '/#view=direction')
    const lens = (await directionReady(page)).section('Work morning')
    await lens.getByRole('button', { name: 'Replies that matter' }).click()
    await page.keyboard.press('n')
    await sceneReady(page)
    await expect(heading).not.toContainText('Replies that matter')
    await expect(heading).toContainText('Direction for the team')

    await launch(page, '/#view=direction')
    await directionReady(page)
    await lens.getByRole('button', { name: 'The whole morning' }).click()
    await expect(lens.getByText('The whole morning is covered')).toBeVisible()
    await page.keyboard.press('n')
    await sceneReady(page)
    await expect(heading).toContainText('Open until 18:30')
    await expect(light('Work')).toHaveAccessibleName('Work, enough for now')
    await expect(pill).toHaveAccessibleName(/^18:30 Late call, /)
  })

  test('past the cutoff it asks for nothing, covered or not, and the call is still there', async ({ page, wire }) => {
    await seed(page, wire, morning(sgt('2027-01-12', '12:01')))
    const { now, heading, pill, light } = await sceneReady(page)
    await expect(heading).toContainText('Open until 18:30')
    for (const part of PARTS) await expect(now.getByText(part.label)).toHaveCount(0)
    await expect(pill).toHaveAccessibleName(/^18:30 Late call, /)
    await expect(light('Work')).toHaveAccessibleName('Work, nothing recorded yet')
    expect(await now.innerText()).not.toMatch(REPROACH)
    await launch(page, '/#view=direction')
    const { section } = await directionReady(page)
    await expect(section('Work morning').getByRole('button', { name: 'The whole morning' })).toHaveCount(0)
  })

  test('at a weekend it says nothing at all', async ({ page, wire }) => {
    await seed(page, wire, morning(sgt('2027-01-16', '10:00')))
    const { heading } = await sceneReady(page)
    await expect(heading).not.toContainText('Work')
    await expect(heading).not.toContainText('Replies that matter')
  })
})

test.describe('Context', () => {
  test('the exception is brief, the break comes back, and Tuesday is ordinary', async ({ page, wire }) => {
    await seed(page, wire, overlapping())
    const { heading, light, sheet } = await sceneReady(page)
    await expect(heading).toContainText('Release sign-off')
    await heading.getByRole('button').click()
    await expect(sheet.getByText(/through Monday, 4 January/)).toBeVisible()
    await sheet.getByRole('button', { name: 'Mark Release sign-off done' }).click()
    await expect(heading).toContainText('Time together')
    await expect(light('Build')).not.toHaveAccessibleName(/needs attention/)
    if ((await sheet.count()) > 0) await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)

    await wakeAt(page, sgt('2027-01-04', '23:58'))
    await expect(heading, 'through Monday includes Monday night').toContainText('Time together')
    await wakeAt(page, sgt('2027-01-05', '00:01'))
    await expect(heading, 'and not Tuesday').not.toContainText('Time together')
    // The other one has its own days and hours and never noticed.
    await wakeAt(page, sgt('2027-01-05', '20:30'))
    await expect(heading).toContainText('Study time')
  })

  test('ending one leaves the other; undo brings it back; a new last day is kept to', async ({ page, wire }) => {
    await seed(page, wire, overlapping(), '/#view=direction')
    const { section } = await directionReady(page)
    const contexts = section('Contexts')
    await contexts.getByRole('button', { name: 'End Winter break' }).click()
    await expect(contexts.getByRole('button', { name: 'Undo ending Winter break' })).toBeVisible()
    await expect(contexts.getByRole('button', { name: 'End Evening study' })).toBeVisible()
    const touched = async () => (await queuedEvents(page)).map(event => event.entityId)
    expect(new Set(await touched())).toEqual(new Set([WINTER_BREAK]))

    await contexts.getByRole('button', { name: 'Undo ending Winter break' }).click()
    await expect(contexts.getByRole('button', { name: 'End Winter break' })).toBeVisible()
    await contexts.getByRole('button', { name: 'Edit Winter break' }).click()
    const form = contexts.getByRole('form', { name: 'Edit Winter break' })
    await form.getByLabel('Through', { exact: true }).fill('2027-01-03')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveCount(0)
    expect(await touched()).not.toContain(EVENING_STUDY)

    await page.keyboard.press('n')
    const { heading } = await sceneReady(page)
    await wakeAt(page, sgt('2027-01-03', '15:00'))
    await expect(heading, 'the last day is included').toContainText(/Time together|Release sign-off/)
    await wakeAt(page, sgt('2027-01-04', '09:00'))
    await expect(heading).not.toContainText('Time together')
  })
})

test.describe('Scope', () => {
  test('two things that cannot both be met are one short choice, and it holds', async ({ page, wire }) => {
    await seed(page, wire, conflicting())
    const { heading, pill, journal } = await sceneReady(page)
    await expect(heading).toContainText('Two things at once')
    expect(await queuedEvents(page), 'nothing is decided for the owner').toEqual([])
    await pill.click()
    await settled(page, 'open')
    await journal.getByRole('button', { name: /Lantern quote/ }).click()
    await expect(heading).toHaveText('Lantern quote')
    // Chosen, not finished, moved or dropped.
    expect((await queuedEvents(page)).filter(event => event.entity === 'towerItem')).toEqual([])
    for (const event of await queuedEvents(page)) expect(event.fields).not.toHaveProperty('dueAt')
    await page.reload()
    await sceneReady(page)
    await expect(heading).toHaveText('Lantern quote')
    await launch(page, '/#view=tower')
    await expect(page.getByText('Kite permit form')).toHaveCount(1)
  })

  test('a vague phrase is a note and nothing else', async ({ page, wire }) => {
    await seed(page, wire, walkthroughB())
    const { pulse, sheet, heading, pill } = await sceneReady(page)
    const anchor = await pill.getAttribute('aria-label')
    await pulse.click()
    await sheet.getByRole('textbox', { name: 'The note' }).fill('maybe repaint the boat by friday at five, thirty minutes, urgent!')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
    // What is offered comes from what was already there, and not from the words.
    await expect(sheet.getByRole('group', { name: 'What this note can change' })).not.toContainText(/boat|friday|five/i)
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(heading).toContainText('Project sign-off')
    await expect(pill).toHaveAccessibleName(anchor!)
    const wrote = (await queuedEvents(page)).filter(event => event.entity !== 'pulseVocab')
    expect(wrote.map(event => event.entity)).toEqual(['pulse'])
  })
})

test.describe('Evidence', () => {
  const AT = sgt('2027-01-12', '14:15')

  test('one walk with the family is in two areas, once in each', async ({ page, wire }) => {
    const device = new FakeDevice()
      .directionPrefs(sgt('2027-01-05', '09:00'), { mapActivities: { walk: ['health', 'family'] } })
      .codedPulse(sgt('2027-01-11', '17:30'), 'pulse-walk', 'walked the harbour wall, all of us', { signal: 'event', activity: 'walk' })
    await seed(page, wire, { name: 'walk', at: AT, events: device.events })
    for (const label of ['Health', 'Family'] as const) {
      const text = await read(page, label)
      expect(text).toContain('Noted once this week.')
      expect(text).toContain('walked the harbour wall, all of us')
    }
    expect(await read(page, 'Work')).toContain('Nothing noted this week.')
  })

  test('the calendar and a note about the same hour are one thing; tomorrow\'s is not done', async ({ page, wire }) => {
    const gym = timed(CALENDARS.training, 'Gym', sgt('2027-01-11', '16:00'), sgt('2027-01-11', '17:00'))
    const next = timed(CALENDARS.training, 'Long swim', sgt('2027-01-13', '16:00'), sgt('2027-01-13', '17:00'))
    const device = new FakeDevice()
      .directionPrefs(sgt('2027-01-05', '09:00'), { mapCalendars: { [CALENDARS.training]: ['health'] }, mapActivities: { gym: ['health'] } })
      .codedPulse(sgt('2027-01-11', '17:10'), 'pulse-gym', 'gym done, legs like jelly', {
        signal: 'event',
        activity: 'gym',
        links: { eventId: gym.id },
      })
    await seed(page, wire, {
      name: 'one-hour-two-places',
      at: AT,
      events: device.events,
      mirror: mirrorOf({ generatedAt: AT - 6 * MINUTE, events: [gym, next] }),
      tokens: { mirror: true },
    })
    const text = await read(page, 'Health')
    expect(text).toContain('Noted once this week.')
    expect(text.split('gym done, legs like jelly').length - 1, 'shown as the week\'s one fact and as its source').toBeLessThanOrEqual(2)
    expect(text).not.toMatch(/^Gym$/m)
    expect(text).not.toMatch(/Long swim[\s\S]*confirmed/)
  })

  test('a calendar entry that has been and gone was still only a plan', async ({ page, wire }) => {
    const gym = timed(CALENDARS.training, 'Gym', sgt('2027-01-11', '16:00'), sgt('2027-01-11', '17:00'))
    const device = new FakeDevice().directionPrefs(sgt('2027-01-05', '09:00'), { mapCalendars: { [CALENDARS.training]: ['health'] } })
    await seed(page, wire, {
      name: 'plan',
      at: AT,
      events: device.events,
      mirror: mirrorOf({ generatedAt: AT - 6 * MINUTE, events: [gym] }),
      tokens: { mirror: true },
    })
    const { light } = await sceneReady(page)
    await expect(light('Health')).toHaveAccessibleName('Health, nothing recorded yet')
    expect(await read(page, 'Health')).toContain('Nothing noted this week.')
  })

  test('a day with an uncounted meal says at least, and a corrected line replaces the old one', async ({ page, wire }) => {
    const device = new FakeDevice()
      .pulseVocab(sgt('2027-01-05', '09:00'), { domains: ['household'], activities: { eating: 'household' }, people: [] })
      .codedPulse(sgt('2027-01-12', '08:00'), 'pulse-porridge', 'porridge, about 310', {
        signal: 'event',
        activity: 'eating',
        nutrition: { kcal: 310, kcalSource: 'stated' },
      })
      .codedPulse(sgt('2027-01-12', '12:40'), 'pulse-stew', 'some of the stew', {
        signal: 'event',
        activity: 'eating',
        nutrition: { kcal: null, kcalSource: null } as never,
      })
    await seed(page, wire, { name: 'food', at: AT, events: device.events }, '/#view=pulse')
    await expect(page.getByText(/^310\+ kcal/)).toBeVisible()
    await page.getByRole('button', { name: 'actions for the pulse at 08:00' }).click()
    await page.getByRole('button', { name: 'correct' }).click()
    const editor = page.getByRole('textbox', { name: 'correct the pulse at 08:00' })
    await editor.fill('porridge and an apple')
    await editor.press('Enter')
    await expect(page.getByText('porridge and an apple')).toHaveCount(1)
    await expect(page.getByText('porridge, about 310')).toHaveCount(0)
    // Its number went with it. What is left has none, and none is made up.
    await expect(page.getByText(/^310/)).toHaveCount(0)
  })
})

test.describe('Consent', () => {
  test('a need shows when it is said, goes when it is taken back, and silence says nothing', async ({ page, wire }) => {
    await seed(page, wire, fresh(), '/#view=direction')
    const { open, area } = await directionReady(page)
    const self = await open('Self')
    await self.getByRole('button', { name: 'Needs attention' }).click()
    await expect(area('Self')).toContainText('needs attention')
    await page.keyboard.press('n')
    const { light, now } = await sceneReady(page)
    await expect(light('Self')).toHaveAccessibleName('Self, needs attention')
    for (const label of ['Health', 'Work', 'Family', 'Build'] as const) {
      await expect(light(label)).toHaveAccessibleName(`${label}, nothing recorded yet`)
    }
    expect(await now.innerText()).not.toMatch(REPROACH)
    await page.goBack()
    const again = await (await directionReady(page)).open('Self')
    const undo = again.getByRole('button', { name: /^Undo/ })
    if ((await undo.count()) > 0) {
      await undo.click()
      await expect(area('Self')).toContainText('nothing recorded yet')
    }
  })

  test('rest is a fact, and a limit is never a target', async ({ page, wire }) => {
    await seed(page, wire, fresh(), '/#view=direction')
    const { open, area } = await directionReady(page)
    const family = await open('Family')
    await family.getByRole('button', { name: 'Going easy' }).click()
    await expect(area('Family')).not.toContainText('needs attention')
    const work = await open('Work')
    await work.getByRole('button', { name: 'Add to Work' }).click()
    await work.getByLabel('Name', { exact: true }).fill('Late calls')
    await work.getByRole('button', { name: 'More about it' }).click()
    await work.getByRole('button', { name: /^Enough is/ }).click()
    await work.getByRole('radio', { name: 'No more than' }).check({ force: true })
    await work.getByLabel('At most', { exact: true }).fill('2')
    await work.getByRole('button', { name: 'Add', exact: true }).click()
    // The row, not the field that is closing over it.
    await expect(work.getByRole('paragraph').filter({ hasText: 'At most twice a week' })).toBeVisible()
    await page.keyboard.press('n')
    const { heading, light } = await sceneReady(page)
    await expect(heading, 'a limit is not a thing to go and do').not.toContainText('Late calls')
    await expect(light('Work')).toHaveAccessibleName('Work, nothing recorded yet')
    const text = await read(page, 'Work')
    expect(text).not.toMatch(/\b\d+ (of|left|remaining|to go)\b|\bcompl/i)
  })
})

test.describe('Calendar', () => {
  const rowsOf: Record<CalendarVariant, { heading: RegExp; note: string | null; rows: string[] }> = {
    current: { heading: /^Open until 16:00/, note: null, rows: ['16:00Gym', '17:30Team call', '19:00Home'] },
    // With nothing on the calendar the owner's own unmet wish is what there is to say. A tick in the old
    // checklist no longer counts toward it by its category, so the week has not met it.
    currentButEmpty: { heading: /^Move a little, most days/, note: 'nothing on the calendar today', rows: [] },
    stale: { heading: /^Today/, note: 'calendar last synced 5 hours ago', rows: ['16:00Gym', '17:30Team call', '19:00Home'] },
    neverSynced: { heading: /^Today/, note: 'calendar not connected', rows: [] },
    unreadable: { heading: /^Today/, note: 'calendar could not be read', rows: [] },
    allDay: {
      heading: /^Open until 16:00/,
      note: 'All day · Lighthouse visit · Paper lantern day',
      rows: ['16:00Gym', '17:30Team call', '19:00Home'],
    },
    ongoing: { heading: /^Pottery briefing/, note: null, rows: ['13:55Pottery briefing', '19:00Home'] },
    overlapping: { heading: /^Open until 16:00/, note: null, rows: ['16:00Gym', '16:30Kite review', '19:00Home'] },
    // One entry listed twice is one row. One occasion on two calendars has two
    // identities, and is not guessed to be the same.
    duplicates: { heading: /^Open until 16:00/, note: null, rows: ['16:00Gym', '17:30Team call', '19:00Home', '19:00Home'] },
  }

  for (const [variant, wanted] of Object.entries(rowsOf) as [CalendarVariant, (typeof rowsOf)[CalendarVariant]][]) {
    test(`${variant}: says what it knows and no more`, async ({ page, wire }) => {
      await seed(page, wire, populated(variant))
      const { heading, pill, journal, rows, now } = await sceneReady(page)
      await expect(heading).toHaveText(wanted.heading)
      expect(await now.innerText()).not.toMatch(/-\d+[hm]\b|\bfree\b/i)
      if (variant === 'ongoing') await expect(pill).toHaveAccessibleName(/^13:55 Pottery briefing, now\. /)
      await pill.click()
      await settled(page, 'open')
      await expect(journal).toBeVisible()
      if (wanted.note === null) await expect(journal.getByText(/^(calendar|nothing on)/)).toHaveCount(0)
      else await expect(journal.getByText(wanted.note)).toBeVisible()
      await expect(rows).toHaveCount(wanted.rows.length)
      for (const [index, row] of wanted.rows.entries()) await expect(rows.nth(index)).toContainText(row)
      await expect(journal).not.toContainText('Kite festival')
      // Looking at a day never says anybody was there.
      expect(await queuedEvents(page)).toEqual([])
    })
  }
})
