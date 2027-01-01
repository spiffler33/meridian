/**
 * What is on screen before the app is.
 *
 * Each stage of a cold load is held still by refusing to serve the next file,
 * so what is photographed is a state the page was really in and not whichever
 * frame a timer happened to catch. The device prefers dark throughout: that is
 * the only setting under which a dark flash was ever possible.
 *
 * Proves: no stage of a cold load is dark; the lake is asked for by the page
 * itself and drawn before the app's script has run; nothing spins.
 * Does not prove: how long any stage lasts on a phone, nor the splash an
 * installed iOS app shows before there is a page. The manifest's colours are
 * checked in shell.spec.ts, and that is as close as a browser gets.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { facesSettled, hashThroughPage, lockedAssets } from './support/assets'
import { REPO_ROOT } from './support/origin'
import { changedShare, colorAt, lightOf, photograph } from './support/pixels'
import type { Picture } from './support/pixels'
import { appReady, writeStores } from './support/seed'
import { expect, test } from './support/test'

test.use({ colorScheme: 'dark' })

/** The app's own script, by whatever name this build gave it. */
function appScript(): string {
  const html = readFileSync(path.join(REPO_ROOT, 'dist/index.html'), 'utf8')
  const tag = html.slice(html.indexOf('<script type="module"'))
  const source = tag.slice(tag.indexOf('src="') + 5)
  return source.slice(0, source.indexOf('"'))
}

/** Bright on the whole, with no more than the painting's own shadows in it. */
function expectDaylight(picture: Picture, stage: string): void {
  const light = lightOf(picture)
  expect(light.mean, `${stage}: mean luminance`).toBeGreaterThan(0.35)
  expect(light.dark, `${stage}: share of dark pixels`).toBeLessThan(0.1)
}

/** Blue well over red at the very top: sky, whether it is the holding colour or the painting. */
function expectSky(picture: Picture, stage: string): void {
  const [r, g, b] = colorAt(picture, 0.5, 0.01)
  expect(b - r, `${stage}: the top edge is rgb(${r}, ${g}, ${b})`).toBeGreaterThan(20)
}

/** How many different colours there are down the page. A holding colour has one. A painting has many. */
function coloursDown(picture: Picture): number {
  const colours = new Set<string>()
  for (let y = 0.05; y < 1; y += 0.05) colours.add(colorAt(picture, 0.3, y).join())
  return colours.size
}

test('a plain launch is daylight before the painting, before the app, and after', async ({ page, origin }) => {
  const releaseArt = origin.hold('.webp')
  const releaseApp = origin.hold(appScript())
  void page.goto(`${origin.url}/`, { waitUntil: 'commit' }).catch(() => undefined)

  // Styled, with neither the painting nor the app.
  await page.waitForFunction(() => document.styleSheets.length > 0)
  await expect(page.locator('html')).toHaveAttribute('data-boot', 'now')
  const holding = await photograph(page)
  expectDaylight(holding, 'before the painting')
  expectSky(holding, 'before the painting')

  // The painting has arrived and the app has not: the lake is already there.
  releaseArt()
  const painting = lockedAssets().find(asset => asset.file.endsWith('.webp'))!
  const layer = await page.locator('#root').evaluate(node => getComputedStyle(node).backgroundImage)
  const file = layer.slice(layer.indexOf('url("') + 5, layer.indexOf('")'))
  expect((await hashThroughPage(page, file)).hash).toBe(painting.hash)
  await expect.poll(async () => coloursDown(await photograph(page)), { message: 'the lake is drawn' }).toBeGreaterThan(8)
  const lake = await photograph(page)
  expectDaylight(lake, 'before the app')
  expectSky(lake, 'before the app')
  expect(
    await page.evaluate(() => document.querySelector('#root')?.childElementCount),
    'the app really had not run'
  ).toBe(0)

  releaseApp()
  await appReady(page)
  await facesSettled(page)
  const settled = await photograph(page)
  expectDaylight(settled, 'the app')
  expectSky(settled, 'the app')
})

/** A band of a picture, given as fractions of its height. */
function band(picture: Picture, from: number, to: number): Picture {
  const [top, bottom] = [Math.round(picture.height * from), Math.round(picture.height * to)]
  const row = picture.width * 4
  return { width: picture.width, height: bottom - top, data: picture.data.slice(top * row, bottom * row) }
}

// The truck, the shore and the first of the water: painting with nothing of the
// app's drawn over it. An installed phone's page is 59 px shorter.
for (const [width, height, from, to] of [
  [393, 852, 0.47, 0.58],
  [393, 793, 0.43, 0.55],
] as const) {
  test(`the lake moves by half a pixel at most when the app takes over, ${width}x${height}`, async ({ page, origin }) => {
    await page.setViewportSize({ width, height })
    const releaseApp = origin.hold(appScript())
    void page.goto(`${origin.url}/`, { waitUntil: 'commit' }).catch(() => undefined)
    await page.waitForFunction(() => document.styleSheets.length > 0)
    await expect.poll(async () => coloursDown(await photograph(page)), { message: 'the lake is drawn' }).toBeGreaterThan(8)
    await page.waitForTimeout(500)
    const before = await photograph(page)
    expect(await page.evaluate(() => document.querySelector('#root')?.childElementCount)).toBe(0)

    releaseApp()
    await appReady(page)
    await expect(page.getByRole('main', { name: 'Now' })).toBeVisible()
    await facesSettled(page)
    const after = await photograph(page)
    // A page whose height is odd puts the painting on a quarter pixel, and the
    // engines round that their own way: measured, half a CSS pixel at 393x793
    // and nothing at 393x852. So one device pixel (half a CSS one) is allowed,
    // and two are not: a real jump is far past the share asked for here.
    const share = (devicePixels: number) => {
      const by = devicePixels / after.height
      return changedShare(band(before, from, to), band(after, from + by, to + by), 8)
    }
    expect(Math.min(share(-1), share(0), share(1))).toBeLessThan(0.2)
    expect(Math.min(share(-3), share(3))).toBeGreaterThan(0.5)
  })
}

test('the page asks for the painting itself, ahead of any script or stylesheet', async ({ page, origin }) => {
  const releaseRest = origin.hold('.css', '.js')
  void page.goto(`${origin.url}/`, { waitUntil: 'commit' }).catch(() => undefined)
  await expect
    .poll(() => origin.served.some(line => line.endsWith('.webp')), {
      message: 'requested while every script and stylesheet was still held back',
    })
    .toBe(true)
  releaseRest()
  await appReady(page)
  // The preload and the stylesheet agree on the file, or it would be fetched twice under two names.
  expect(new Set(origin.served.filter(line => line.endsWith('.webp'))).size).toBe(1)
})

test('nothing spins, and nothing is said to be loading', async ({ page, origin }) => {
  const releaseApp = origin.hold(appScript())
  void page.goto(`${origin.url}/`, { waitUntil: 'commit' }).catch(() => undefined)
  await page.waitForFunction(() => document.styleSheets.length > 0)

  const waiting = () =>
    page.evaluate(() => ({
      roles: document.querySelectorAll('[role="progressbar"], [aria-busy="true"]').length,
      words: document.body.innerText.toLowerCase().includes('loading'),
      // A spinner is an animation that never ends.
      endless: document
        .getAnimations()
        .filter(animation => animation.effect?.getComputedTiming().iterations === Infinity).length,
    }))
  expect(await waiting(), 'before the app').toEqual({ roles: 0, words: false, endless: 0 })
  releaseApp()
  await appReady(page)
  expect(await waiting(), 'the app').toEqual({ roles: 0, words: false, endless: 0 })
})

test('an older view opens on paper, not on the dark', async ({ page, origin }) => {
  const releaseApp = origin.hold(appScript())
  void page.goto(`${origin.url}/#view=records`, { waitUntil: 'commit' }).catch(() => undefined)
  await page.waitForFunction(() => document.styleSheets.length > 0)
  await expect(page.locator('html')).toHaveAttribute('data-boot', 'view')
  const holding = await photograph(page)
  expectDaylight(holding, 'older records, before the app')
  expect(coloursDown(holding), 'no lake behind a view that is not Now').toBe(1)

  releaseApp()
  await appReady(page)
  expectDaylight(await photograph(page), 'older records')
})

test('a device that chose the night palette still opens Now in daylight, and keeps its choice', async ({ page }) => {
  await page.goto('/')
  await appReady(page)
  await page.goto('/boot.js')
  await writeStores(page, [{ store: 'meta', key: 'theme', value: 'night' }])

  await page.goto('/')
  await appReady(page)
  const now = await photograph(page)
  expectDaylight(now, 'Now, with night chosen')
  expectSky(now, 'Now, with night chosen')

  await page.goto('/#/read')
  await appReady(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night')
  // The harness can tell the difference, which is what makes the rest mean anything.
  expect(lightOf(await photograph(page)).mean).toBeLessThan(0.1)
})
