/**
 * Fingers, not mice.
 *
 * A touch is contested: the browser may take it for a scroll, a pinch or its
 * own Back, and when it does the page is told so with a cancel. These go
 * through Chromium's real touch pipeline, where that contest happens. WebKit
 * offers no way to put a moving finger on the glass from here, so on an iPhone
 * this is still to be tried by hand.
 */

import { expect, test } from '@playwright/test'
import type { CDPSession, Page } from '@playwright/test'

import { calls, historyLength, middleOf, openHarness, openLayers, settledAt, travel } from './scene'
import type { Point } from './scene'

test.use({ hasTouch: true, isMobile: true })
test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium can be given a moving finger')

interface Finger {
  down: (at: Point) => Promise<void>
  move: (to: Point) => Promise<void>
  up: () => Promise<void>
  /** Down, along, up. */
  swipe: (from: Point, by: { dx?: number; dy?: number }, ms?: number, steps?: number) => Promise<void>
}

async function finger(page: Page): Promise<Finger & { cdp: CDPSession }> {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(p => ({ x: p.x, y: p.y, id: 1 })) })
  const hand: Finger = {
    down: at => send('touchStart', [at]).then(() => undefined),
    move: to => send('touchMove', [to]).then(() => undefined),
    up: () => send('touchEnd', []).then(() => undefined),
    swipe: async (from, by, ms = 260, steps = 12) => {
      await hand.down(from)
      for (let step = 1; step <= steps; step += 1) {
        await hand.move({
          x: from.x + ((by.dx ?? 0) * step) / steps,
          y: from.y + ((by.dy ?? 0) * step) / steps,
        })
        await page.waitForTimeout(ms / steps)
      }
      await hand.up()
    },
  }
  return { ...hand, cdp }
}

const scrollTop = (page: Page) => page.locator('.now-page').evaluate(el => el.scrollTop)

test('a finger drags the pill up from any part of it, words included', async ({ page }) => {
  await openHarness(page)
  const hand = await finger(page)
  for (const start of ['.now-later-text', '.now-later svg', '.now-later-time']) {
    const before = await historyLength(page)
    const at = await middleOf(page, start)
    await hand.down(at)
    for (let step = 1; step <= 8; step += 1) await hand.move({ x: at.x, y: at.y - step * 15 })
    expect(await travel(page), start).toBeGreaterThan(0.2)
    await hand.up()
    await settledAt(page, 1)
    expect(await openLayers(page)).toEqual(['journal'])
    expect(await historyLength(page) - before).toBeLessThanOrEqual(1)
    await page.locator('.now-fold').tap()
    await settledAt(page, 0)
  }
  expect(await calls(page)).toEqual([])
})

test('a finger pulls a journal that fits its page shut from anywhere on it', async ({ page }) => {
  await openHarness(page)
  const hand = await finger(page)
  for (const start of ['.now-fold', '.now-lead .now-headline', '.now-row:nth-child(2) .now-event', '.now-dock-item:nth-child(4)']) {
    await page.locator('.now-later').tap()
    await settledAt(page, 1)
    await hand.swipe(await middleOf(page, start), { dy: 120 })
    await settledAt(page, 0)
    expect(await openLayers(page), start).toEqual([])
  }
  expect(await calls(page), 'nothing under the finger was pressed').toEqual([])
})

test('a longer page scrolls first, and closes only when pulled from its top', async ({ page }) => {
  await openHarness(page, 'scenario=long')
  const hand = await finger(page)
  await page.locator('.now-later').tap()
  await settledAt(page, 1)
  const row = await middleOf(page, '.now-row:nth-child(2) .now-event')

  // Up: that is reading on.
  await hand.swipe(row, { dy: -120 })
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(60)
  expect(await travel(page)).toBe(1)

  // Down, part way through the page: that is reading back, however far it goes.
  const from = await scrollTop(page)
  await hand.swipe(row, { dy: 50 })
  await expect.poll(() => scrollTop(page)).toBeLessThan(from)
  expect(await travel(page)).toBe(1)
  expect(await openLayers(page)).toEqual(['journal'])

  // Down, from the top: that is putting it away.
  await page.locator('.now-page').evaluate(el => el.scrollTo(0, 0))
  await hand.swipe(row, { dy: 130 })
  await settledAt(page, 0)
  expect(await openLayers(page)).toEqual([])
})

test('the header closes a longer page wherever it has been scrolled to', async ({ page }) => {
  await openHarness(page, 'scenario=long')
  const hand = await finger(page)
  await page.locator('.now-later').tap()
  await settledAt(page, 1)
  await page.locator('.now-page').evaluate(el => el.scrollTo(0, 90))
  await hand.swipe(await middleOf(page, '.now-fold'), { dy: 120 })
  await settledAt(page, 0)
  // And it opens at its beginning next time.
  await page.waitForTimeout(600)
  expect(await scrollTop(page)).toBe(0)
})

test('sideways is not this scene’s gesture', async ({ page }) => {
  await openHarness(page)
  const hand = await finger(page)
  await hand.swipe(await middleOf(page, '.now-later'), { dx: 90, dy: -18 })
  await page.waitForTimeout(250)
  expect(await travel(page)).toBe(0)
  expect(await openLayers(page)).toEqual([])
})

test('a second finger is a pinch, and the drag lets go', async ({ page }) => {
  await openHarness(page)
  const { cdp } = await finger(page)
  const at = await middleOf(page, '.now-later')
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number; id: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  await touch('touchStart', [{ ...at, id: 1 }])
  for (let step = 1; step <= 5; step += 1) await touch('touchMove', [{ x: at.x, y: at.y - step * 14, id: 1 }])
  expect(await travel(page)).toBeGreaterThan(0.1)
  await touch('touchStart', [
    { x: at.x, y: at.y - 70, id: 1 },
    { x: at.x + 60, y: at.y - 20, id: 2 },
  ])
  await settledAt(page, 0)
  await touch('touchEnd', [])
  await page.waitForTimeout(200)
  expect(await openLayers(page)).toEqual([])
  await page.locator('.now-later').tap()
  await settledAt(page, 1)
})
