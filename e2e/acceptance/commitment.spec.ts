/**
 * Something real, from a line in Tower to the sky over the lake and back.
 *
 * Every step is the owner's: the item is typed, its time is chosen in the
 * sheet, and what Now then says comes from that and nothing else. No fixture
 * holds a due time here.
 *
 * Proves: an item given a time becomes the direction, is finished and undone
 * once, survives a reload as one item, and never leaves the device; the sheet
 * writes only when asked to; Tower's own controls are as they were.
 * Does not prove: an iPhone's own date and time pickers.
 */

import type { Locator, Page } from '@playwright/test'

import { fresh, walkthroughB } from '../fixtures/scenarios'
import { CLEAN, audit } from '../support/audit'
import { sgt, sgtIso } from '../support/instants'
import { FakeDevice } from '../support/journal'
import { sceneReady, settled } from '../support/scene'
import type { AreaLabel } from '../support/scene'
import { appReady, launch, queuedEvents, seed } from '../support/seed'
import { shoot } from '../support/shots'
import { expect, test } from '../support/test'

const ITEM = 'Kite permit form'

/** Add one item to Tower the way it is done, and wait for it to be durable. */
async function addItem(page: Page, text: string): Promise<void> {
  const before = (await queuedEvents(page)).length
  const box = page.getByPlaceholder('what needs doing?')
  await box.fill(text)
  await box.press('Enter')
  await expect.poll(async () => (await queuedEvents(page)).length).toBeGreaterThan(before)
}

/** The sheet for one item, open. */
async function openWhen(page: Page, item: string): Promise<Locator> {
  await page.getByRole('button', { name: new RegExp(`${item}$`) }).filter({ hasText: /when\?|due|min/ }).click()
  const sheet = page.getByRole('dialog', { name: item })
  await expect(sheet.getByLabel('At', { exact: true })).toBeVisible()
  return sheet
}

async function fill(sheet: Locator, fields: { day?: string; at?: string; minutes?: string; areas?: AreaLabel[] }): Promise<void> {
  if (fields.day !== undefined) await sheet.getByLabel('Due', { exact: true }).fill(fields.day)
  if (fields.at !== undefined) await sheet.getByLabel('At', { exact: true }).fill(fields.at)
  if (fields.minutes !== undefined) await sheet.getByLabel('Takes, in minutes').fill(fields.minutes)
  for (const area of fields.areas ?? []) await sheet.getByRole('checkbox', { name: area }).check({ force: true })
}

test('typed in Tower, given a time, seen in the sky, finished, undone, still one item', async ({ context, page, wire, baseURL }) => {
  const foreign: string[] = []
  context.on('request', request => {
    if (request.url().startsWith('http') && !request.url().startsWith(baseURL!)) foreign.push(request.url())
  })
  await seed(page, wire, fresh(), '/#view=tower')
  await addItem(page, ITEM)
  const sheet = await openWhen(page, ITEM)
  await fill(sheet, { at: '17:00', minutes: '20', areas: ['Build'] })
  await expect(sheet.getByLabel('Due', { exact: true }), 'a time alone is today').toHaveValue('2027-01-12')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText('due 17:00 · 20 min')).toBeVisible()

  await page.keyboard.press('n')
  const { heading, pill, light, markDone, undo } = await sceneReady(page)
  await expect(heading).toContainText(ITEM)
  await expect(heading).toContainText('20 min · Due by 17:00')
  await expect(light('Build')).toHaveAccessibleName('Build, needs attention')
  await pill.click()
  await settled(page, 'open')
  await markDone(ITEM).click()
  await expect(heading).not.toContainText(ITEM)
  await expect(undo.first()).toHaveAccessibleName(`Undo ${ITEM}`)
  await page.waitForTimeout(900)
  await undo.first().click()
  await expect(heading).toHaveText(ITEM)

  await page.reload()
  await appReady(page)
  await sceneReady(page)
  await expect(heading).toHaveText(ITEM)
  await launch(page, '/#view=tower')
  await expect(page.getByText(ITEM, { exact: true })).toHaveCount(1)
  await expect(page.getByText('due 17:00 · 20 min')).toHaveCount(1)
  const mine = (await queuedEvents(page)).filter(event => event.entity === 'towerItem')
  expect(new Set(mine.map(event => event.entityId)).size).toBe(1)
  expect(mine.map(event => event.fields?.status)).toEqual(['active', 'done', 'active'])
  expect(wire.log).toEqual([])
  expect(foreign).toEqual([])
})

test.describe('the sheet', () => {
  test('closed by Escape, Back, Cancel or its cross, it has written nothing; nor has Save with nothing changed', async ({ page, wire }) => {
    await seed(page, wire, fresh(), '/#view=tower')
    await addItem(page, ITEM)
    const before = await queuedEvents(page)
    const address = page.url()
    const length = await page.evaluate(() => history.length)
    for (const leave of [
      () => page.keyboard.press('Escape'),
      () => page.goBack(),
      () => page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click(),
      () => page.getByRole('dialog').getByRole('button', { name: 'Close' }).click(),
    ]) {
      const sheet = await openWhen(page, ITEM)
      await fill(sheet, { at: '17:00', minutes: '20', areas: ['Work'] })
      await leave()
      await expect(sheet).toHaveCount(0)
      expect(page.url()).toBe(address)
      await expect(page.getByRole('button', { name: `when? ${ITEM}` })).toBeVisible()
    }
    const sheet = await openWhen(page, ITEM)
    await expect(sheet.getByLabel('At', { exact: true }), 'nothing of what was given up on').toHaveValue('')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet).toHaveCount(0)
    await page.waitForTimeout(300)
    expect(await queuedEvents(page)).toEqual(before)
    expect((await page.evaluate(() => history.length)) - length, 'one step of history at most').toBeLessThanOrEqual(1)
  })

  test('a reload brings it back on the same item, and not on another', async ({ page, wire }) => {
    await seed(page, wire, fresh(), '/#view=tower')
    await addItem(page, ITEM)
    await addItem(page, 'Order lantern paper')
    await openWhen(page, 'Order lantern paper')
    await page.reload()
    await appReady(page)
    await expect(page.getByRole('dialog', { name: 'Order lantern paper' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('a day with no time is refused, and so is a number that is not one', async ({ page, wire }) => {
    await seed(page, wire, fresh(), '/#view=tower')
    await addItem(page, ITEM)
    const before = await queuedEvents(page)
    const sheet = await openWhen(page, ITEM)
    await fill(sheet, { day: '2027-01-14' })
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet.getByText('Choose a time as well, or clear the day.')).toBeVisible()
    await expect(sheet.getByLabel('At', { exact: true })).toBeFocused()
    await fill(sheet, { at: '09:00' })
    for (const wrong of ['0', '1.5', '-5', 'soon']) {
      await fill(sheet, { minutes: wrong })
      await sheet.getByRole('button', { name: 'Save' }).click()
      await expect(sheet.getByText('A whole number of minutes, above zero.')).toBeVisible()
    }
    expect(await queuedEvents(page)).toEqual(before)
    await fill(sheet, { minutes: '15' })
    await sheet.getByRole('button', { name: 'Save' }).dblclick()
    await expect(sheet).toHaveCount(0)
    await expect(page.getByText('due Thu 14 Jan, 09:00 · 15 min')).toBeVisible()
    expect((await queuedEvents(page)).length - before.length, 'two taps, one write').toBe(1)
  })

  test('taking the due time away takes it out of the sky', async ({ page, wire }) => {
    await seed(page, wire, walkthroughB(), '/#view=tower')
    const sheet = await openWhen(page, 'Project sign-off')
    await expect(sheet.getByLabel('At', { exact: true })).toHaveValue('17:00')
    await expect(sheet.getByLabel('Takes, in minutes')).toHaveValue('20')
    await sheet.getByRole('button', { name: 'Remove the due time' }).click()
    await expect(sheet).toHaveCount(0)
    // Only the due time was asked for. The minutes stay.
    await expect(page.getByRole('button', { name: '20 min Project sign-off' })).toBeVisible()
    await page.keyboard.press('n')
    const { heading, light, now } = await sceneReady(page)
    await expect(heading).toContainText('Open until 16:00')
    await expect(heading).not.toContainText('sign-off')
    await expect(light('Build')).not.toHaveAccessibleName(/needs attention/)
    await expect(now.getByText('Due by 17:00')).toHaveCount(0)
  })

  for (const [width, height] of [
    [393, 793],
    [375, 667],
    [1280, 800],
  ]) {
    test(`holds together at ${width}x${height}`, async ({ page, wire, browserName }) => {
      await page.setViewportSize({ width, height })
      await seed(page, wire, walkthroughB(), '/#view=tower')
      const sheet = await openWhen(page, 'Project sign-off')
      await page.waitForTimeout(400)
      await shoot(page, `${width}x${height}-commitment-${browserName}`)
      expect(await audit(page, sheet)).toEqual(CLEAN)
    })
  }
})

test.describe('the rest of the row is as it was', () => {
  test.beforeEach(async ({ page, wire }) => {
    await seed(page, wire, fresh(), '/#view=tower')
    await addItem(page, ITEM)
  })
  const changes = async (page: Page) => (await queuedEvents(page)).slice(1).map(event => event.fields)

  test('a tap on the words edits them', async ({ page }) => {
    await page.getByText(ITEM, { exact: true }).click()
    const editor = page.locator('input:focus')
    await expect(editor).toHaveValue(ITEM)
    await editor.fill('Kite permit form, signed')
    await page.keyboard.press('Enter')
    await expect(page.getByText('Kite permit form, signed')).toBeVisible()
    await expect.poll(async () => (await changes(page)).map(fields => fields?.text)).toEqual(['Kite permit form, signed'])
    await page.getByText('Kite permit form, signed').click()
    await page.keyboard.press('Escape')
    await expect(page.getByText('Kite permit form, signed')).toBeVisible()
  })

  test('[2 min] starts the timer, and writes nothing', async ({ page }) => {
    await page.getByRole('button', { name: '[2 min]' }).click()
    await expect(page.getByText(/^(2:00|1:5\d)$/)).toBeVisible()
    expect(await changes(page)).toEqual([])
  })

  test('[done] finishes it', async ({ page }) => {
    await page.getByRole('button', { name: '[done]' }).click()
    await expect.poll(async () => (await changes(page)).map(fields => fields?.status)).toEqual(['done'])
    await expect(page.getByText(ITEM, { exact: true })).toHaveCount(0)
  })

  test('[hold] asks what for, and puts it under follow up', async ({ page }) => {
    await page.getByRole('button', { name: '[hold]' }).click()
    await page.getByPlaceholder('waiting on...').fill('the map shop')
    await page.keyboard.press('Enter')
    await expect
      .poll(async () => (await changes(page)).map(fields => [fields?.status, fields?.waiting_on]))
      .toEqual([['waiting', 'the map shop']])
    await expect(page.getByText(/follow up/i)).toBeVisible()
  })

  test('[someday] puts it away', async ({ page }) => {
    await page.getByRole('button', { name: '[someday]' }).click()
    await expect.poll(async () => (await changes(page)).map(fields => fields?.status)).toEqual(['someday'])
  })
})

test.describe('two due the same afternoon', () => {
  test.use({ viewport: { width: 393, height: 793 } })

  test('finishing the first keeps its undo when the second takes the check, and pushes nothing off', async ({ page, wire }) => {
    const scenario = walkthroughB()
    const second = new FakeDevice('fade0002')
      .towerItem(sgt('2027-01-11', '18:30'), 'item-seed-list', { text: 'Seed list' })
      .areaLink(sgt('2027-01-11', '18:31'), 'tower:item-seed-list', {
        areas: ['family'],
        dueAt: sgtIso('2027-01-12', '18:00'),
        estimateMin: 10,
      })
    await seed(page, wire, { ...scenario, events: [...scenario.events, ...second.events] })
    const { pill, heading, markDone, journal, rows, dock, now } = await sceneReady(page)
    await pill.click()
    await settled(page, 'open')
    await markDone('Project sign-off').click()
    await expect(heading).toHaveText('Seed list')
    await expect(markDone('Seed list')).toBeVisible()
    const earlier = journal.getByRole('button', { name: 'Undo Project sign-off' })
    await expect(earlier).toBeVisible()
    await expect(rows).toHaveCount(3)
    const floor = (await dock('Now').boundingBox())!.y
    for (let index = 0; index < 3; index += 1) {
      const box = (await rows.nth(index).boundingBox())!
      expect(box.y + box.height, `row ${index + 1} is above the dock`).toBeLessThanOrEqual(floor + 1)
    }
    expect(await audit(page, now)).toEqual(CLEAN)

    await page.waitForTimeout(900)
    await earlier.click()
    await expect(heading).toHaveText('Project sign-off')
    await expect(earlier).toHaveCount(0)
    const changes = (await queuedEvents(page)).filter(event => event.entity === 'towerItem')
    expect(changes.map(event => event.fields?.status)).toEqual(['done', 'active'])
  })
})
