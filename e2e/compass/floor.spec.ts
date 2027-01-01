/**
 * Under the floor: faults in the app as it was live on 1 January 2027, found
 * while this build was being planned, which new screens would have inherited.
 *
 * Every test states what should happen. One marked `test.fail` passes while the
 * fault is there and goes red the day it is fixed, saying "Expected to fail,
 * but passed": that red is good news, and deleting the `test.fail` line turns
 * the test into what keeps it fixed. The letters are the rows of the table in
 * docs/meridian-2027/review/COMPASS-QA.md.
 *
 * Nothing here knows what a screen is called or how it is laid out beyond its
 * address, because the screens are what is changing.
 */

import type { Page } from '@playwright/test'

import { A_LONG_TIME_AGO, SWIM, emptiedOnPurpose, oldJournal } from '../fixtures/compass'
import { fresh } from '../fixtures/scenarios'
import { CompassDevice } from '../support/compass'
import { openLight } from '../support/habits'
import { sgt } from '../support/instants'
import { AREA_LABELS, sceneReady } from '../support/scene'
import { launch, queuedEvents, seed } from '../support/seed'
import type { QueuedEvent } from '../support/seed'
import { expect, test } from '../support/test'

/** Everything a page says, with what is in its boxes, its tooltips and its accessible names. */
async function saidOn(page: Page): Promise<string> {
  return page.evaluate(() => {
    const said = [document.body.innerText]
    for (const box of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) said.push(box.value)
    for (const element of document.querySelectorAll('[aria-label], [title]')) {
      said.push(element.getAttribute('aria-label') ?? '', element.getAttribute('title') ?? '')
    }
    return said.join('\n')
  })
}

/** Which day Settings says a week begins on. The old page shows it by a colour alone, so its class is read too. */
async function weekBeginsOn(page: Page): Promise<string[]> {
  const chosen: string[] = []
  for (const day of ['monday', 'sunday']) {
    const control = page.getByRole('button', { name: new RegExp(`^${day}$`, 'i') }).or(page.getByRole('radio', { name: new RegExp(`^${day}$`, 'i') }))
    const on = await control.first().evaluate(
      node =>
        node.getAttribute('aria-pressed') === 'true' ||
        node.getAttribute('aria-checked') === 'true' ||
        (node instanceof HTMLInputElement && node.checked) ||
        node.classList.contains('border-accent')
    )
    if (on) chosen.push(day)
  }
  return chosen
}

const choose = (page: Page, day: 'monday' | 'sunday') =>
  page
    .getByRole('button', { name: new RegExp(`^${day}$`, 'i') })
    .or(page.getByRole('radio', { name: new RegExp(`^${day}$`, 'i') }))
    .first()
    .click({ force: true })

test.describe('B1. The start of the week', () => {
  test('is Monday until the owner says otherwise, whatever a profile from before says', async ({ page, wire }) => {
    // The field came over from the old database and has not been honoured since. It is not a choice anybody made lately.
    const old = new CompassDevice().profile(sgt('2026-08-01', '09:00'), { display_name: 'Test Owner', week_starts_on: 0 })
    await seed(page, wire, { name: 'old-profile', at: sgt('2027-01-12', '14:15'), events: old.events }, '/#view=settings')
    await expect.poll(() => weekBeginsOn(page)).toEqual(['monday'])
  })

  test('once chosen, is still chosen after a restart, and is in the journal', async ({ page, wire }) => {
    test.fail(true, 'B1: the choice lives in memory and nothing writes it down')
    await seed(page, wire, fresh(), '/#view=settings')
    await choose(page, 'sunday')
    await expect.poll(() => weekBeginsOn(page)).toEqual(['sunday'])
    await launch(page, '/#view=settings')
    await expect.poll(() => weekBeginsOn(page), { timeout: 3_000 }).toEqual(['sunday'])
    const written = (await queuedEvents(page)).filter(event => event.entity === 'directionPrefs')
    expect(written.at(-1)?.fields).toMatchObject({ weekStart: 7 })
  })

  /** Three swims on Sunday the 3rd, Monday the 4th and Tuesday the 5th: one week of three if weeks begin on Sunday, and none if on Monday. */
  const acrossTheSeam = (weekStart: number | null) => {
    const phone = new CompassDevice()
    phone
      .countable(sgt('2026-12-01', '09:00'), SWIM.id, { area: 'health', name: SWIM.name, text: 'Three swims a week', cadence: { count: 3, per: 'week', unit: 'times' } })
      .taps(SWIM.id, ['2027-01-03', '2027-01-04', '2027-01-05'])
    // Chosen on another device, and arriving here with the rest of the journal.
    const laptop = new CompassDevice('fade000a')
    if (weekStart !== null) {
      laptop.upsert(sgt('2027-01-02', '09:00'), 'directionPrefs', 'direction', { weekStart })
    }
    return { name: `week-start-${weekStart}`, at: sgt('2027-01-12', '14:15'), events: [...phone.events, ...laptop.events] }
  }
  for (const { weekStart, first, kept } of [
    { weekStart: null, first: 'Monday', kept: false },
    { weekStart: 7, first: 'Sunday', kept: true },
  ]) {
    test.fixme(
      `${weekStart === null ? 'left alone' : 'chosen on another device'}, is the grid’s first column and the week a target is counted in: ${first}`,
      { annotation: { type: 'waits for', description: 'engine (Preferences.weekStart) and lights (the grid)' } },
      async ({ page, wire }) => {
        await seed(page, wire, acrossTheSeam(weekStart))
        const health = await openLight(page, 'Health')
        const month = await health.month(SWIM.name)
        await expect(month.sheet.getByRole('columnheader').first()).toContainText(first)
        const facts = await month.sheet.innerText()
        if (kept) expect(facts).toMatch(/\b1 week\b|one week/i)
        else expect(facts).not.toMatch(/\b1 week\b|one week/i)
      }
    )
  }
})

test('B2. Year tells a day that has something on it from one that has nothing, however old it is', async ({ page, wire }) => {
  test.fail(true, 'B2: only the last fourteen days are ever loaded, so every older day looks blank')
  await seed(page, wire, oldJournal(), `/#view=year&date=${A_LONG_TIME_AGO.day}&year=2026`)
  /** What a cell says about its day, with the date itself taken out. */
  const about = async (day: number, month: string) => {
    const dated = new RegExp(`(^|\\D)${day} ${month}`)
    const cell = page.getByRole('button', { name: dated }).or(page.locator(`button[title^="${day} ${month}"]`)).first()
    await expect(cell).toBeAttached({ timeout: 3_000 })
    const said = `${(await cell.getAttribute('aria-label')) ?? ''} ${(await cell.getAttribute('title')) ?? ''}`
    return said.replace(dated, '')
  }
  // Ticks, a note and a task on the 24th. The 10th was before anybody had written anything down.
  expect(await about(24, 'Nov')).not.toBe(await about(10, 'Nov'))
})

test.describe('B3. A day seven weeks ago', () => {
  const OLD_DAY = `/#view=habits&date=${A_LONG_TIME_AGO.day}&year=2026`

  test('opens with what was written on it', async ({ page, wire }) => {
    test.fail(true, 'B3: the day is drawn without being loaded, so it is shown blank')
    await seed(page, wire, oldJournal(), OLD_DAY)
    await expect.poll(() => saidOn(page), { timeout: 5_000 }).toContain(A_LONG_TIME_AGO.note)
  })

  test('cannot be written over by somebody who was never shown it', async ({ page, wire }) => {
    test.fail(true, 'B3: a letter typed into the blank box replaces the note that was there')
    await seed(page, wire, oldJournal(), OLD_DAY)
    await expect(page.getByText(/24 November/).first()).toBeVisible()
    await page.waitForTimeout(800)
    // Whatever on this screen takes words, if anything does, is given some, after what is already in it.
    for (const box of await page.getByRole('textbox').all()) {
      if (!(await box.isEditable())) continue
      await box.press('End')
      await box.pressSequentially(' and rain')
      await box.blur()
    }
    await page.waitForTimeout(1_500)
    const losses = (await queuedEvents(page)).filter(
      (event: QueuedEvent) => event.entity === 'dailyEntry' && typeof event.fields?.reflection === 'string' && !event.fields.reflection.includes(A_LONG_TIME_AGO.note)
    )
    expect(losses, 'notes replaced by ones that do not contain them').toEqual([])
  })
})

test('B4. A tick on a habit that was never stored still has its name', async ({ page, wire }) => {
  test.fail(true, 'B4: the name is only in a list of defaults, and only shown where there is no other habit')
  // Ticked under the built-in id `sleep`, on a device that never changed its list. Nothing in the journal says what that is called.
  await seed(page, wire, oldJournal(), `/#view=habits&date=${A_LONG_TIME_AGO.day}&year=2026`)
  await expect.poll(() => saidOn(page), { timeout: 5_000 }).toContain('Slept 7+')
})

test.describe('B5 and B7. Nobody is given habits they did not ask for', () => {
  /** The ten, less "Read" and "Strength", which are also ordinary words on ordinary screens. */
  const TEN = ['Smoke-free', 'No salt', 'No bread', 'No sugar', 'Protein', 'Greens', 'Slept 7+', 'Shipped']
  for (const scenario of [fresh(), emptiedOnPurpose()]) {
    test(`${scenario.name}: none of the ten, on the old address or in Settings, before or after a restart`, async ({ page, wire }) => {
      test.fail(true, 'B5: an empty list is filled with ten habits, every time it is read. B7: they can be neither edited nor removed')
      await seed(page, wire, scenario, '/#view=habits')
      for (const route of ['/#view=habits', '/#view=settings', '/#view=habits']) {
        await launch(page, route)
        await page.waitForTimeout(400)
        const said = await saidOn(page)
        expect(TEN.filter(name => said.includes(name)), route).toEqual([])
      }
    })
  }
})

test('B6. Ticks nobody gave to an area light nothing', async ({ page, wire }) => {
  test.fail(true, 'B6: a habit’s old category is taken for the area it belongs to')
  await seed(page, wire, oldJournal())
  const { lights } = await sceneReady(page)
  await expect
    .poll(() => lights.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))), { timeout: 5_000 })
    .toEqual(AREA_LABELS.map(label => `${label}, nothing recorded yet`))
})
