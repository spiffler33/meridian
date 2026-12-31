/**
 * A new build arriving while something is being written.
 *
 * The app reloads itself onto a new build. Each test here gets one ready and
 * waiting, makes the device's storage slow, does something an owner would do,
 * and leaves in the most inconvenient way: by putting the app away, closing
 * the sheet, or going somewhere else. Then the reload is allowed to happen, it
 * is checked that it did, and the write is counted.
 *
 * Proves: what was sent before the reload is durable after it, once.
 * Does not prove: what a phone does when it kills the app outright. Nothing in
 * the page runs then; that case is the outbox's (sync.spec.ts).
 */

import type { BrowserContext, Page } from '@playwright/test'

import { directionReady } from './support/direction'
import { workerInControl } from './support/assets'
import { deployBehind } from './support/origin'
import type { Origin } from './support/origin'
import { sceneReady } from './support/scene'
import { appReady, holdStore, queuedEvents, readStore } from './support/seed'
import { expect, test } from './support/test'

/** How long storage is made to take. Well past the calm second the reload waits for. */
const SLOW_MS = 2_500

/** Open the app with the next build held back, one step from taking over. */
async function almostUpdated(page: Page, origin: Origin, route: string) {
  await page.goto(`${origin.url}${route}`)
  await appReady(page)
  await workerInControl(page)
  const finish = await deployBehind(origin)
  await page.reload()
  await appReady(page)
  let loads = 0
  page.on('domcontentloaded', () => (loads += 1))
  return {
    /** Let the new build in. Something on the page must be in hand, or it reloads at once. */
    arrive: async () => {
      finish()
      await page.waitForTimeout(3_000)
      expect(loads, 'held while something is in hand').toBe(0)
    },
    /** The reload happened, once, and the app is up again. */
    reloaded: async () => {
      await expect.poll(() => loads, { timeout: 20_000 }).toBe(1)
      await appReady(page)
      await page.waitForTimeout(500)
      expect(loads).toBe(1)
    },
  }
}

/** Another page of the same device, for making its storage slow. */
async function slowDown(context: BrowserContext, origin: Origin, store: string): Promise<void> {
  const other = await context.newPage()
  await other.goto(`${origin.url}/boot.js`)
  await holdStore(other, store, SLOW_MS)
}

/** The app is put away: out of sight, and told so. */
async function putAway(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

for (const store of ['meta', 'outbox', 'state']) {
  test(`Q15: a Tower item sent as the app is put away, with a slow ${store}`, async ({ context, page, origin }) => {
    const update = await almostUpdated(page, origin, '/#view=tower')
    const box = page.getByPlaceholder('what needs doing?')
    await box.fill('Order the blue enamel paint')
    await update.arrive()
    await slowDown(context, origin, store)
    await box.press('Enter')
    await putAway(page)
    await update.reloaded()
    expect((await queuedEvents(page)).map(event => event.fields?.text)).toEqual(['Order the blue enamel paint'])
    await expect(page.getByText('Order the blue enamel paint')).toHaveCount(1)
  })
}

test('two Tower items sent one after the other are both there', async ({ context, page, origin }) => {
  const update = await almostUpdated(page, origin, '/#view=tower')
  const box = page.getByPlaceholder('what needs doing?')
  await box.fill('Order the blue enamel paint')
  await update.arrive()
  await slowDown(context, origin, 'meta')
  await box.press('Enter')
  // The field comes back when the first has landed, and is used again at once.
  await expect(box).toBeEnabled({ timeout: 10_000 })
  await box.fill('Oil the oarlocks')
  await box.press('Enter')
  await putAway(page)
  await update.reloaded()
  expect((await queuedEvents(page)).map(event => event.fields?.text)).toEqual([
    'Order the blue enamel paint',
    'Oil the oarlocks',
  ])
})

test('a goal saved in Direction, and the page left at once', async ({ context, page, origin }) => {
  const update = await almostUpdated(page, origin, '/#view=direction')
  const { open } = await directionReady(page)
  const health = await open('Health')
  await health.getByRole('button', { name: 'Add to Health' }).click()
  await health.getByLabel('In your own words').fill('Swim when the lido is open')
  await update.arrive()
  await slowDown(context, origin, 'meta')
  await health.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: /Lakeside/ }).click()
  await update.reloaded()
  const goals = (await queuedEvents(page)).filter(event => event.entity === 'goal')
  expect(goals.map(event => event.fields?.text)).toEqual(['Swim when the lido is open'])
})

test('a note saved, and the sheet closed before it has landed', async ({ context, page, origin }) => {
  const update = await almostUpdated(page, origin, '/')
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('The varnish is dry')
  await update.arrive()
  await slowDown(context, origin, 'meta')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await putAway(page)
  await update.reloaded()
  const notes = (await queuedEvents(page)).filter(event => event.entity === 'pulse')
  expect(notes.map(event => event.fields?.text)).toEqual(['The varnish is dry'])
  // Nothing of it is left waiting to be offered again.
  expect(await readStore(page, 'pendingAudio')).toEqual([])
})

test('words closed on and never saved are offered back', async ({ context, page, origin }) => {
  const update = await almostUpdated(page, origin, '/')
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('Half a thought about the jetty')
  await update.arrive()
  await slowDown(context, origin, 'pendingAudio')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await putAway(page)
  await update.reloaded()
  expect((await queuedEvents(page)).filter(event => event.entity === 'pulse')).toEqual([])
  const again = await sceneReady(page)
  await again.pulse.click()
  await expect(again.sheet.getByRole('textbox', { name: 'The note' })).toHaveValue('Half a thought about the jetty')
})

test('a line typed on the Pulse page, and the box left at once', async ({ context, page, origin }) => {
  const update = await almostUpdated(page, origin, '/#view=pulse')
  const box = page.getByRole('textbox', { name: 'capture a pulse' })
  await box.fill('The varnish is dry')
  await update.arrive()
  await slowDown(context, origin, 'meta')
  await box.press('Enter')
  await box.blur()
  await putAway(page)
  await update.reloaded()
  const notes = (await queuedEvents(page)).filter(event => event.entity === 'pulse')
  expect(notes.map(event => event.fields?.text)).toEqual(['The varnish is dry'])
})
