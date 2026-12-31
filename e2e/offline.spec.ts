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

import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'

import { facesSettled, workerInControl } from './support/assets'
import { sgt } from './support/instants'
import { REPO_ROOT } from './support/origin'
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
    ['/#view=tower', (cold: Page) => cold.getByRole('heading', { name: 'Day shape' })],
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
  await page.goto(`${origin.url}/#view=tower`)
  await appReady(page)
  await workerInControl(page)
  await origin.stop()
  await page.reload()

  const box = page.getByPlaceholder('what needs doing?')
  await box.fill('Return the borrowed ladder')
  await box.press('Enter')
  await expect.poll(async () => (await queuedEvents(page)).length).toBe(1)
  await page.reload()

  await expect(page.getByText('Return the borrowed ladder')).toHaveCount(1)
  expect((await queuedEvents(page)).map(event => event.fields?.text)).toEqual(['Return the borrowed ladder'])
})

/** The current build with a mark on it, and a worker that knows its page has changed. */
function nextBuild(): string {
  const next = path.join(REPO_ROOT, 'e2e/.artifacts/next-build')
  rmSync(next, { recursive: true, force: true })
  cpSync(path.join(REPO_ROOT, 'dist'), next, { recursive: true })
  const page = path.join(next, 'index.html')
  writeFileSync(page, readFileSync(page, 'utf8').replace('</head>', '<meta name="e2e-build" content="next"></head>'))
  const worker = path.join(next, 'sw.js')
  const source = readFileSync(worker, 'utf8')
  const marker = '{url:"index.html",revision:"'
  const at = source.indexOf(marker) + marker.length
  if (at < marker.length) throw new Error('the worker no longer lists index.html the way this reads it')
  writeFileSync(worker, `${source.slice(0, at)}00000000${source.slice(at + 8)}`)
  return next
}

test('a new build takes over once, and what was queued survives it', async ({ page, origin }) => {
  await startClock(page, AT)
  await page.goto(`${origin.url}/#view=tower`)
  await appReady(page)
  await workerInControl(page)
  const box = page.getByPlaceholder('what needs doing?')
  await box.fill('Return the borrowed ladder')
  await box.press('Enter')
  await expect.poll(async () => (await queuedEvents(page)).length).toBe(1)

  await origin.deploy(nextBuild())
  const mark = page.locator('meta[name="e2e-build"]')
  await expect(mark).toHaveCount(0)

  let loads = 0
  page.on('domcontentloaded', () => (loads += 1))
  // The visit that finds the new build is still served the old one.
  await page.reload()
  await expect(mark).toHaveCount(1)
  await appReady(page)
  await expect(page.getByText('Return the borrowed ladder')).toHaveCount(1)
  expect(await queuedEvents(page)).toHaveLength(1)

  // The reload the update caused is the only one: no loop.
  await workerInControl(page)
  await page.waitForTimeout(1_500)
  expect(loads).toBe(2)
})
