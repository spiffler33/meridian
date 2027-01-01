/**
 * Defects that were found from outside, fixed, and have to stay fixed.
 *
 * Each was reproduced here first and watched to fail. The numbers are the
 * entries in docs/meridian-2027/review/QA.md.
 */

import type { Page } from '@playwright/test'

import { fresh, walkthroughB } from './fixtures/scenarios'
import { workerInControl } from './support/assets'
import { EDITING_AT, editBox, editShown, makeAnEdit } from './support/edits'
import { sgt } from './support/instants'
import { FakeDevice } from './support/journal'
import { deployBehind } from './support/origin'
import { sceneReady, settled } from './support/scene'
import { appReady, jumpTo, launch, queuedEvents, seed, startClock, startWallClock } from './support/seed'
import { expect, test } from './support/test'

const AFTERNOON = sgt('2027-01-12', '14:15')

for (const route of ['/#view=tower', '/#view=pulse', '/#view=direction', '/#view=now', '/#/read', '/#/read/raw/a-made-up-entry']) {
  test(`Q1: one Back leaves the app when it was opened at ${route}`, async ({ page, baseURL }) => {
    await page.goto('/boot.js')
    await page.goto(route)
    await appReady(page)
    await page.goBack()
    await expect(page).toHaveURL(`${baseURL}/boot.js`)
    // And Forward comes back to the same place, from which Back leaves again.
    await page.goForward()
    await appReady(page)
    await page.goBack()
    await expect(page).toHaveURL(`${baseURL}/boot.js`)
  })
}

const oneHabit = () =>
  new FakeDevice().habit(sgt('2026-12-01', '09:00'), 'habit-stretch', { label: 'Stretch', category: 'health' }).events

test.describe('Q3: an app left open over New Year', () => {
  const overMidnight = async (page: Page, route = '/') => {
    await startClock(page, sgt('2026-12-31', '23:59'))
    await launch(page, route)
    await jumpTo(page, sgt('2027-01-01', '00:01'))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  }

  // Habits has no key any more, so the day is read where every dated page keeps
  // it, which is its address.
  test('opens Year on the new day and the new year', async ({ page }) => {
    await overMidnight(page)
    await page.keyboard.press('y')
    await expect(page.getByText('2027', { exact: true })).toBeVisible()
    await expect(page).toHaveURL(/date=2027-01-01&year=2027$/)
  })

  // It ticked one of the ten habits an empty device used to be given. There are
  // none now, so the device has one of its own.
  test('a tick made after midnight belongs to the new day', async ({ page, wire }) => {
    await seed(page, wire, { name: 'one-habit', at: sgt('2026-12-31', '23:59'), events: oneHabit() }, '/#view=habits')
    await expect(page.getByText('0/1 habits completed')).toBeVisible()
    await jumpTo(page, sgt('2027-01-01', '00:01'))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByText('1 January 2027')).toBeVisible()
    await page.locator('main button', { hasText: /^[○●]$/ }).first().click()
    await expect.poll(async () => (await queuedEvents(page)).map(event => event.fields?.date)).toEqual(['2027-01-01'])
  })

  test('keeps a clean address on Now, and adds nothing to the history', async ({ page, baseURL }) => {
    await startClock(page, sgt('2026-12-31', '23:59'))
    await launch(page)
    const before = await page.evaluate(() => history.length)
    await jumpTo(page, sgt('2027-01-01', '00:01'))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('Friday, 1 January').first()).toBeVisible()
    await expect(page).toHaveURL(`${baseURL}/`)
    expect(await page.evaluate(() => history.length)).toBe(before)
  })

  test('a day the owner chose stays chosen', async ({ page }) => {
    await overMidnight(page, '/#view=habits&date=2026-12-24&year=2026')
    await expect(page.getByText('24 December 2026')).toBeVisible()
    await page.clock.runFor(60_000)
    await expect(page.getByText('24 December 2026')).toBeVisible()
  })
})

test('Q5: the date is set the way the design sets it, whatever the engine thinks', async ({ page }) => {
  await startClock(page, AFTERNOON)
  await launch(page)
  await expect(page.getByText('Tuesday, 12 January').first()).toBeVisible()
})

test('Q7: the arrow keys do nothing on the lake', async ({ page }) => {
  await startClock(page, AFTERNOON)
  await launch(page)
  const before = await page.evaluate(() => history.length)
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  expect(await page.evaluate(() => history.length)).toBe(before)
  // The day they used to move unseen is the one the next dated page opens on.
  await page.keyboard.press('y')
  await expect(page).toHaveURL(/date=2027-01-12&/)
})

test('Q9: an update waits for the owner to finish typing, and then happens', async ({ page, origin }) => {
  await page.goto(`${origin.url}${EDITING_AT}`)
  await appReady(page)
  await workerInControl(page)
  const finish = await deployBehind(origin)
  await page.reload()
  await appReady(page)
  let loads = 0
  page.on('domcontentloaded', () => (loads += 1))

  const box = editBox(page)
  await box.fill('half a sentence, not yet')
  finish()
  await page.waitForTimeout(3_000)
  await expect(box).toHaveValue('half a sentence, not yet')
  expect(loads, 'held while the field has the cursor').toBe(0)

  // Put down unsaved, the field lets go, and the update comes in once.
  await box.fill('')
  await box.blur()
  await expect.poll(() => loads).toBe(1)
  await appReady(page)
  await page.waitForTimeout(1_500)
  expect(loads).toBe(1)
})

test('Q11: Settings lists the keys for Now and Direction', async ({ page }) => {
  await launch(page, '/#view=settings')
  // The bar across the top has a "now" of its own, without the dash.
  await expect(page.getByText(/^now — /)).toBeVisible()
  await expect(page.getByText(/^direction — /)).toBeVisible()
})

test('Q12: one thing added to Tower is one row', async ({ page }) => {
  await launch(page, EDITING_AT)
  for (const text of ['Wind the clock', 'Post the seed order']) {
    await makeAnEdit(page, text)
    await expect(editShown(page, text)).toHaveCount(1)
  }
  await page.waitForTimeout(500)
  await expect(editShown(page, 'Wind the clock')).toHaveCount(1)
  await expect(editShown(page, 'Post the seed order')).toHaveCount(1)
  expect(await queuedEvents(page)).toHaveLength(2)
})

test.describe('Q13: a double tap', () => {
  for (const gapMs of [80, 180, 300, 500]) {
    test(`on the check is one completion, ${gapMs} ms apart`, async ({ page, wire }) => {
      await seed(page, wire, walkthroughB())
      const { pill, heading, markDone, undo } = await sceneReady(page)
      await pill.click()
      await settled(page, 'open')
      const box = (await markDone('Project sign-off').boundingBox())!
      const at = [box.x + box.width / 2, box.y + box.height / 2] as const
      await page.mouse.click(...at)
      await page.waitForTimeout(gapMs)
      await page.mouse.click(...at)
      await page.waitForTimeout(900)
      expect((await queuedEvents(page)).map(event => event.fields?.status)).toEqual(['done'])
      await expect(heading).toHaveText('Open until 16:00')

      // The way back still works, and is as deaf to a second tap.
      await undo.click()
      await page.waitForTimeout(gapMs)
      await page.mouse.click(...at)
      await page.waitForTimeout(900)
      expect((await queuedEvents(page)).map(event => event.fields?.status)).toEqual(['done', 'active'])
      await expect(heading).toHaveText('Project sign-off')
    })
  }
})

test('Q16: on a phone held sideways a sheet is a phone wide beside the painting, and so is its type', async ({ page, wire }) => {
  await page.setViewportSize({ width: 852, height: 393 })
  await seed(page, wire, walkthroughB())
  const { light, pulse, sheet } = await sceneReady(page)
  for (const opener of [light('Health'), pulse]) {
    await opener.click()
    const title = sheet.getByRole('heading', { level: 2 })
    await expect(title).toBeVisible()
    expect((await sheet.boundingBox())!.width).toBeLessThanOrEqual(480)
    expect(await title.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeLessThanOrEqual(36)
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
  }
})

test('Q18: a note given an area moves its light at once', async ({ page, wire }) => {
  await seed(page, wire, fresh())
  const { pulse, sheet, light } = await sceneReady(page)
  // Any moment but the first instant of a minute.
  await page.clock.runFor(3_000)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('Back on the water')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await sheet.getByRole('button', { name: 'Self', exact: true }).click()
  await expect(sheet.getByRole('button', { name: 'Undo Self' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(light('Self')).toHaveAccessibleName('Self, some evidence this week', { timeout: 3_000 })
})

test('Q4: something expected today is due today at seven in the morning', async ({ page, wire }) => {
  const device = new FakeDevice().towerItem(sgt('2027-01-10', '09:00'), 'item-permit', {
    text: 'Kite permit form',
    expects_by: '2027-01-12',
  })
  await seed(page, wire, { name: 'due-today', at: sgt('2027-01-12', '07:00'), events: device.events }, '/#view=tower')
  await expect(page.getByText('Kite permit form')).toBeVisible()
  await expect(page.getByText(/today · added/)).toBeVisible({ timeout: 2_000 })
})

test('Q17: Forward does not open the microphone', async ({ page, wire }) => {
  // Counted, not granted, so that both engines can be asked.
  await page.addInitScript(() => {
    const scope = window as unknown as Record<string, unknown> & { e2eAsked: number }
    scope.e2eAsked = 0
    const refuse = () => {
      scope.e2eAsked += 1
      return Promise.reject(new DOMException('no', 'NotAllowedError'))
    }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: refuse } })
    scope.MediaRecorder ??= Object.assign(class {}, { isTypeSupported: () => true })
  })
  await seed(page, wire, walkthroughB(), '/', startWallClock)
  const { pulse, sheet } = await sceneReady(page)
  const asked = () => page.evaluate(() => (window as unknown as { e2eAsked: number }).e2eAsked)
  await pulse.click()
  await expect(sheet).toBeVisible()
  // The tap did ask. Going back before it had would leave nothing for Forward to be compared with.
  await expect.poll(asked).toBe(1)
  await page.goBack()
  await expect(sheet).toHaveCount(0)
  await page.goForward()
  await expect(sheet).toBeVisible()
  await page.waitForTimeout(400)
  expect(await asked()).toBe(1)
})

test('Q8: typing in a drop-down chooses an option and does not change view', async ({ page, wire }) => {
  await seed(page, wire, { name: 'one-habit', at: AFTERNOON, events: oneHabit() }, '/#view=settings')
  await page.getByText('Stretch').hover()
  await page.getByRole('button', { name: 'edit' }).first().click({ force: true })
  await page.getByRole('combobox').first().focus()
  await page.keyboard.press('w')
  await expect(page.getByRole('heading', { name: 'settings' })).toBeVisible({ timeout: 2_000 })
})

test('Q10: a licence can be read at its address once the app is installed', async ({ page, origin }) => {
  await page.goto(`${origin.url}/`)
  await appReady(page)
  await workerInControl(page)
  await page.goto(`${origin.url}/licenses/DMSans-OFL.txt`)
  await expect(page.getByText('SIL OPEN FONT LICENSE').first()).toBeVisible({ timeout: 2_000 })
})
