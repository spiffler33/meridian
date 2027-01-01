/**
 * Something real, from a line in Commitments to the sky over the lake and back.
 *
 * Every step is the owner's: the item is typed, its time is chosen in the
 * sheet, and what Now then says comes from that and nothing else. No fixture
 * holds a due time here.
 *
 * Proves: an item given a time becomes the direction, is finished and undone
 * once, survives a reload as one item, and never leaves the device; the sheet
 * writes only when asked to; finishing, waiting, putting by and bringing back
 * are each one change to the record it always was; the Field Journal leads here.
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

/** Write one down the way it is done, and wait for it to be durable. */
async function addItem(page: Page, text: string): Promise<void> {
  const before = (await queuedEvents(page)).length
  const box = page.getByLabel('Something to do')
  await box.fill(text)
  await box.press('Enter')
  await expect.poll(async () => (await queuedEvents(page)).length).toBeGreaterThan(before)
}

/** The sheet for one item, open. */
async function openWhen(page: Page, item: string): Promise<Locator> {
  // On the list, and not in the sky behind it.
  await page.getByRole('dialog', { name: 'Commitments' }).getByRole('button', { name: new RegExp(`^${item}`) }).click()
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

test('written down, given a time, seen in the sky, finished, undone, still one item', async ({ context, page, wire, baseURL }) => {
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
  await expect(page.getByText('Due 17:00 · 20 min')).toBeVisible()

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
  const list = page.getByRole('dialog', { name: 'Commitments' })
  await expect(list.getByText(ITEM, { exact: true })).toHaveCount(1)
  await expect(list.getByText('Due 17:00 · 20 min')).toHaveCount(1)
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
      await expect(page.getByRole('button', { name: ITEM, exact: true }), 'nothing is said of it').toBeVisible()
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
    await expect(page.getByRole('dialog', { name: 'Order lantern paper' })).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'Commitments' })).toBeVisible()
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
    await expect(page.getByText('Due Thu 14 Jan, 09:00 · 15 min')).toBeVisible()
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
    await expect(page.getByRole('button', { name: /^Project sign-off\s*20 min$/ })).toBeVisible()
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

test.describe('the rest of what can be said about one', () => {
  test.beforeEach(async ({ page, wire }) => {
    await seed(page, wire, fresh(), '/#view=tower')
    await addItem(page, ITEM)
  })
  const changes = async (page: Page) => (await queuedEvents(page)).slice(1).map(event => event.fields)
  const circle = (page: Page) => page.getByRole('checkbox', { name: ITEM })

  test('its words are changed in its sheet', async ({ page }) => {
    const sheet = await openWhen(page, ITEM)
    await sheet.getByLabel('What it is').fill('Kite permit form, signed')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('button', { name: 'Kite permit form, signed' })).toBeVisible()
    expect((await changes(page)).map(fields => fields?.text)).toEqual(['Kite permit form, signed'])
  })

  test('its circle finishes it where it stands, and takes that back', async ({ page }) => {
    await circle(page).click()
    await expect(circle(page)).toBeChecked()
    await page.waitForTimeout(500)
    await circle(page).click()
    await expect(circle(page)).not.toBeChecked()
    expect((await changes(page)).map(fields => fields?.status)).toEqual(['done', 'active'])
  })

  test('it can wait on somebody', async ({ page }) => {
    const sheet = await openWhen(page, ITEM)
    await sheet.getByRole('radio', { name: 'Waiting' }).check({ force: true })
    await sheet.getByLabel('Waiting on').fill('the map shop')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('list', { name: 'Waiting' })).toContainText('On the map shop')
    expect((await changes(page)).map(fields => [fields?.status, fields?.waiting_on])).toEqual([['waiting', 'the map shop']])
  })

  test('put by, it is among the older records, and comes back from there', async ({ page }) => {
    const sheet = await openWhen(page, ITEM)
    await sheet.getByRole('radio', { name: 'Someday' }).check({ force: true })
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(circle(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Older records' }).click()
    await page.getByRole('button', { name: `Bring back ${ITEM}` }).click()
    await expect(page.getByRole('dialog').getByText(ITEM)).toHaveCount(0)
    await page.goBack()
    await expect(circle(page)).toBeVisible()
    expect((await changes(page)).map(fields => fields?.status)).toEqual(['someday', 'active'])
  })

  test('the Field Journal leads to it, and Back leads out again one step at a time', async ({ page }) => {
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const { pill, journal } = await sceneReady(page)
    await pill.click()
    await settled(page, 'open')
    await journal.getByRole('button', { name: 'Commitments' }).click()
    const list = page.getByRole('dialog', { name: 'Commitments' })
    await expect(list.getByRole('checkbox', { name: ITEM })).toBeVisible()
    await page.waitForTimeout(300)
    expect(await audit(page, list)).toEqual(CLEAN)
    const sheet = await openWhen(page, ITEM)
    await page.goBack()
    await expect(sheet).toHaveCount(0)
    await expect(list).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(journal).toBeVisible()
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
