/**
 * The installed app with nothing behind it.
 *
 * "Offline" here is the server being stopped, not the browser being told to
 * pretend. What is left to answer is the service worker and the device's own
 * database, which is the claim.
 *
 * Proves: after one online visit the app opens, reloads, takes a write and
 * keeps it, with no server at all; a new build replaces the old one without
 * losing what was queued.
 * Does not prove: that a first-ever visit works offline — the third test pins
 * that it does not — nor anything about iOS evicting an installed app's
 * storage, which needs the phone.
 */

import type { Page } from '@playwright/test'

import { facesSettled, workerInControl } from './support/assets'
import { EDITING_AT, editShown, makeAnEdit } from './support/edits'
import { sgt } from './support/instants'
import { nextBuild } from './support/origin'
import { appReady, queuedEvents, startClock } from './support/seed'
import { expect, test } from './support/test'

const AT = sgt('2027-01-12', '14:15')

test('one online visit is enough to reload with the server gone', async ({ context, page, origin, wire }) => {
  await startClock(page, AT)
  await page.goto(`${origin.url}/`)
  await appReady(page)
  await workerInControl(page)
  await origin.stop()

  const failed: string[] = []
  context.on('requestfailed', request => failed.push(request.url()))
  const served = origin.served.length

  await page.reload()
  await appReady(page)
  await facesSettled(page)
  await expect(page.getByRole('main', { name: 'Now' })).toBeVisible()
  await expect(page.getByText('Tuesday, 12 January').first()).toBeVisible()

  expect(failed, 'requests that needed a network').toEqual([])
  expect(origin.served.length).toBe(served)
  expect(wire.log).toEqual([])
})

test('a new tab opens cold on any route with the server gone', async ({ context, page, origin }) => {
  await page.goto(`${origin.url}/`)
  await appReady(page)
  await workerInControl(page)
  await page.close()
  await origin.stop()

  for (const [route, landmark] of [
    ['/', (cold: Page) => cold.getByRole('main', { name: 'Now' })],
    ['/#view=tower', (cold: Page) => cold.getByRole('heading', { name: 'Commitments' })],
    ['/#/read/tape', (cold: Page) => cold.getByRole('tab', { name: 'Tape', selected: true })],
  ] as const) {
    const cold = await context.newPage()
    await cold.goto(`${origin.url}${route}`)
    await expect(landmark(cold)).toBeVisible()
    await cold.close()
  }
})

test('a first-ever visit needs the network, and nothing here says otherwise', async ({ page, origin }) => {
  const url = origin.url
  await origin.stop()
  await expect(page.goto(url)).rejects.toThrow()
})

test('what is written offline is there after an offline reload, once', async ({ page, origin }) => {
  await startClock(page, AT)
  await page.goto(`${origin.url}${EDITING_AT}`)
  await appReady(page)
  await workerInControl(page)
  await origin.stop()
  await page.reload()

  await makeAnEdit(page, 'Return the borrowed ladder')
  await page.reload()

  await expect(editShown(page, 'Return the borrowed ladder')).toHaveCount(1)
  expect((await queuedEvents(page)).map(event => event.fields?.text)).toEqual(['Return the borrowed ladder'])
})

test('a new build takes over once, and what was queued survives it', async ({ page, origin }) => {
  await startClock(page, AT)
  await page.goto(`${origin.url}${EDITING_AT}`)
  await appReady(page)
  await workerInControl(page)
  await makeAnEdit(page, 'Return the borrowed ladder')

  await origin.deploy(nextBuild())
  const mark = page.locator('meta[name="e2e-build"]')
  await expect(mark).toHaveCount(0)

  let loads = 0
  page.on('domcontentloaded', () => (loads += 1))
  // The visit that finds the new build is still served the old one.
  await page.reload()
  await appReady(page)
  // And it waits for the sheet the edit was made in to be put away.
  await expect(editShown(page, 'Return the borrowed ladder')).toHaveCount(1)
  await page.goBack()
  await expect(mark).toHaveCount(1)
  await appReady(page)
  expect(await queuedEvents(page)).toHaveLength(1)

  // The reload the update caused is the only one: no loop.
  await workerInControl(page)
  await page.waitForTimeout(1_500)
  expect(loads).toBe(2)
  await page.goto(`${origin.url}${EDITING_AT}`)
  await expect(editShown(page, 'Return the borrowed ladder').first()).toBeVisible()
})
