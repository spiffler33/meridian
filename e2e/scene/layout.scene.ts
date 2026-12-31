/**
 * The composition on real shapes of screen.
 *
 * The same questions of every one of them, in both positions: is the painting
 * its own shape, are the truck and the cabin in view, can everything be
 * reached with a thumb, is anything on top of anything else, and are the words
 * whole.
 */

import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { openHarness, settledAt } from './scene'

const SCREENS: [string, number, number][] = [
  ['the measuring frame', 393, 852],
  ['installed, 393pt phone', 393, 793],
  ['390 × 844', 390, 844],
  ['installed, 390pt phone', 390, 797],
  ['large phone', 430, 932],
  ['installed, large phone', 430, 873],
  ['tall phone', 360, 800],
  ['SE, whole screen', 375, 667],
  ['SE, installed', 375, 647],
  ['Safari with its toolbars', 393, 660],
  ['SE in Safari', 375, 553],
  ['sideways', 852, 393],
  ['SE sideways', 667, 375],
  ['laptop', 1280, 800],
  ['small laptop window', 1280, 633],
  ['tablet', 768, 1024],
]

/** Where the landmarks are in the painting itself, in its own 852 × 1846 pixels. */
const TRUCK = { left: 84, top: 836, right: 374, bottom: 943 }
const CABIN = { left: 490, top: 663, right: 828, bottom: 893 }

interface Audit {
  distortion: number
  truck: number
  cabin: number
  small: string[]
  overlapping: string[]
  clipped: string[]
  lightsAbovePaper: number
  rowsInView: number
  sideways: boolean
}

function audit(page: Page): Promise<Audit> {
  return page.evaluate(
    ([truck, cabin]) => {
      const need = <T,>(value: T | null, what: string): T => {
        if (value === null) throw new Error(`${what} is missing`)
        return value
      }
      const query = (selector: string) => need(document.querySelector<HTMLElement>(selector), selector)
      const frame = query('.now-frame').getBoundingClientRect()
      const painting = query('.now-backdrop').getBoundingClientRect()
      const paper = query('.now-paper').getBoundingClientRect()
      const open = query('.now-frame').dataset.open === 'true'

      // The image is laid in at the full width of its box, centred, at its own ratio.
      const scale = painting.width / 852
      const offset = painting.top + (painting.height - 1846 * scale) / 2
      const beside = paper.left > frame.left + 1
      const floor = open && !beside ? Math.min(paper.top, frame.bottom) : frame.bottom
      const inView = (box: { left: number; top: number; right: number; bottom: number }) => {
        const top = offset + box.top * scale
        const bottom = offset + box.bottom * scale
        const left = painting.left + box.left * scale
        const right = painting.left + box.right * scale
        const tall = Math.max(0, Math.min(bottom, floor) - Math.max(top, frame.top)) / (bottom - top)
        const wide = Math.max(0, Math.min(right, frame.right) - Math.max(left, frame.left)) / (right - left)
        return tall * wide
      }

      const small: string[] = []
      const boxes: { name: string; page: boolean; x0: number; x1: number; y0: number; y1: number }[] = []
      for (const button of document.querySelectorAll<HTMLElement>('.now-frame button')) {
        if (button.closest('[inert]')) continue
        const name = (button.getAttribute('aria-label') ?? button.textContent ?? '').trim().slice(0, 28)
        const box = button.getBoundingClientRect()
        const reach = Number.parseFloat(getComputedStyle(button, '::after').bottom) || 0
        const inPage = button.closest('.now-page') !== null
        const x0 = Math.max(box.left, frame.left)
        const x1 = Math.min(box.right, frame.right)
        const y0 = Math.max(box.top, frame.top)
        // The mark's press area reaches below its own box.
        const y1 = Math.min(box.bottom + (button.classList.contains('now-brand') ? -reach : 0), frame.bottom)
        boxes.push({ name, page: inPage, x0, x1, y0, y1 })
        if (x1 - x0 < 43.9 || y1 - y0 < 43.9) {
          // A row further down a scrolling page is reached by scrolling.
          if (!inPage) small.push(`${name} ${(x1 - x0).toFixed(1)}×${(y1 - y0).toFixed(1)}`)
        }
      }
      const overlapping: string[] = []
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach(b => {
          if (a.page !== b.page) return
          const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
          const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
          if (w > 1 && h > 1) overlapping.push(`${a.name} / ${b.name}`)
        })
      )

      const clipped: string[] = []
      const words = open
        ? ['.now-lead .now-headline', '.now-lead .now-caption', '.now-fold .now-date', '.now-fold-text']
        : ['.now-hero .now-kicker', '.now-hero .now-headline', '.now-hero .now-caption', '.now-later-text', '.now-place-day .now-tag']
      for (const selector of [...words, '.now-light:nth-child(3) .now-light-label', '.now-light:nth-child(5) .now-light-label']) {
        const element = document.querySelector<HTMLElement>(selector)
        if (!element) continue
        const box = element.getBoundingClientRect()
        if (
          element.scrollWidth > element.clientWidth + 1 ||
          box.left < frame.left - 0.5 ||
          box.right > frame.right + 0.5 ||
          box.top < frame.top - 0.5
        )
          clipped.push(selector)
      }

      const label = query('.now-light-label').getBoundingClientRect()
      const page = query('.now-page').getBoundingClientRect()
      const rows = [...document.querySelectorAll('.now-row')].filter(row => {
        const box = row.getBoundingClientRect()
        return box.top + box.height / 2 < page.bottom && box.top >= page.top
      })
      return {
        distortion: Math.abs(painting.width / painting.height - 393 / 852),
        truck: inView(truck),
        cabin: inView(cabin),
        small,
        overlapping,
        clipped,
        lightsAbovePaper: beside ? 99 : paper.top - (label.bottom - 4),
        rowsInView: rows.length,
        sideways: document.documentElement.scrollWidth > window.innerWidth,
      }
    },
    [TRUCK, CABIN] as const
  )
}

for (const scale of [1, 1.3]) {
  test.describe(scale === 1 ? 'type as designed' : 'type at 1.3', () => {
    for (const [name, width, height] of SCREENS) {
      test(`${name}, ${width} × ${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height })
        await openHarness(page, `scenario=reference&scale=${scale}`)
        const rest = await audit(page)
        expect.soft(rest.distortion).toBeLessThan(0.0005)
        expect.soft(rest.truck).toBeGreaterThan(0.99)
        expect.soft(rest.cabin).toBeGreaterThan(0.99)
        expect.soft(rest.small).toEqual([])
        expect.soft(rest.overlapping).toEqual([])
        expect.soft(rest.clipped).toEqual([])
        expect.soft(rest.sideways).toBe(false)

        await page.locator('.now-later').click()
        await settledAt(page, 1)
        const open = await audit(page)
        expect.soft(open.truck).toBeGreaterThan(0.99)
        expect.soft(open.cabin).toBeGreaterThan(0.99)
        expect.soft(open.small).toEqual([])
        expect.soft(open.overlapping).toEqual([])
        expect.soft(open.clipped).toEqual([])
        expect.soft(open.lightsAbovePaper).toBeGreaterThan(4)
        // Three things at a glance. Two where there is no height to grant them:
        // a small phone in a browser, and large type in a short window.
        const cramped = name === 'SE in Safari' || (scale > 1 && name === 'small laptop window')
        expect.soft(open.rowsInView).toBeGreaterThanOrEqual(cramped ? 2 : 3)
      })
    }
  })
}

test('long words: two lines, three rows, and the rest within reach', async ({ page }) => {
  test.slow()
  for (const [, width, height] of SCREENS.slice(0, 10)) {
    await page.setViewportSize({ width, height })
    await openHarness(page, 'scenario=long')
    const lines = await page.locator('.now-hero .now-headline').evaluate(el => {
      const style = getComputedStyle(el)
      const inner = el.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom)
      return Math.round(inner / Number.parseFloat(style.lineHeight))
    })
    expect(lines, `${width}×${height}`).toBe(2)
    await page.locator('.now-later').click()
    await settledAt(page, 1)
    const shown = await audit(page)
    expect.soft(shown.rowsInView, `${width}×${height}`).toBeGreaterThanOrEqual(2)
    expect.soft(shown.small, `${width}×${height}`).toEqual([])
    const last = page.locator('.now-row').last()
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeInViewport()
    // At the end of the page nothing is faded, because nothing is hidden.
    await page.locator('.now-page').evaluate(el => el.scrollTo(0, el.scrollHeight))
    await expect(page.locator('.now-page')).toHaveAttribute('data-more', 'false')
    await page.keyboard.press('Escape')
    await settledAt(page, 0)
  }
})

test('a sheet is a phone’s width of paper on every screen, inside the scene', async ({ page }) => {
  test.slow()
  for (const [name, width, height] of SCREENS) {
    await page.setViewportSize({ width, height })
    await openHarness(page)
    await page.locator('.now-sky-action').click()
    const sheet = page.getByRole('dialog')
    await expect(sheet).toBeVisible()
    // Up, and finished rising: asked of the browser rather than of the clock.
    await expect(page.locator('.lk-mask')).toHaveAttribute('data-shown', 'true')
    await sheet.evaluate(element => Promise.all(element.getAnimations().map(rising => rising.finished)))
    const seen = await sheet.evaluate(element => {
      const box = element.getBoundingClientRect()
      const frame = document.querySelector('.now-frame')?.getBoundingClientRect()
      const cabin = document.querySelector('.now-place:not(.now-place-day)')?.getBoundingClientRect()
      const title = element.querySelector('h2')
      return {
        width: box.width,
        inside: frame !== undefined && box.left >= frame.left - 0.5 && box.right <= frame.right + 0.5 && box.bottom <= frame.bottom + 0.5,
        besidePainting: cabin !== undefined && box.left >= cabin.right,
        title: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
      }
    })
    expect.soft(seen.inside, name).toBe(true)
    expect.soft(seen.width, name).toBeGreaterThan(300)
    expect.soft(seen.width, name).toBeLessThanOrEqual(480)
    expect.soft(seen.title, name).toBeGreaterThanOrEqual(24)
    expect.soft(seen.title, name).toBeLessThanOrEqual(36)
    // On its side, the lake stays in view beside the words about it.
    if (width > height && height < 540) expect.soft(seen.besidePainting, name).toBe(true)
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
  }
})

test('the way back from the last thing done takes nothing from the heading or the day', async ({ page }) => {
  const at = async (scenario: string) => {
    await openHarness(page, `scenario=${scenario}`)
    await page.locator('.now-later').click()
    await settledAt(page, 1)
    const { y: heading } = (await page.locator('.now-lead h1').boundingBox()) ?? { y: Number.NaN }
    const { y: paper } = (await page.locator('.now-paper').boundingBox()) ?? { y: Number.NaN }
    const seen = await audit(page)
    await page.keyboard.press('Escape')
    await settledAt(page, 0)
    return { heading, paper, rows: seen.rowsInView, small: seen.small, overlapping: seen.overlapping }
  }
  for (const [width, height] of [[393, 793], [393, 852], [390, 797]] as const) {
    await page.setViewportSize({ width, height })
    const without = await at('reference')
    const withIt = await at('second')
    expect(withIt).toEqual({ ...without, rows: 3, small: [], overlapping: [] })
  }
  // Nothing of it on the lake.
  await openHarness(page, 'scenario=second')
  await expect(page.locator('.now-comp').getByText('Undo')).toHaveCount(0)
})

test('nothing moves when the words arrive', async ({ page }) => {
  await page.goto('/dev/now-harness.html?scenario=reference&wait=900')
  await page.locator('.now-frame').waitFor()
  await page.evaluate(() => document.fonts.ready)
  const places = () =>
    page.evaluate(() =>
      ['.now-backdrop', '.now-mark', '.now-place-day .now-tag', '.now-place:not(.now-place-day) .now-tag', '.now-lights', '.now-later', '.now-overview .now-pulse', '.now-dock'].map(
        selector => {
          const box = document.querySelector(selector)?.getBoundingClientRect()
          return box ? [box.x, box.y, box.width, box.height].map(n => Math.round(n * 100) / 100) : null
        }
      )
    )
  await expect(page.locator('.now-headline')).toHaveCount(0)
  const waiting = await places()
  await expect(page.locator('.now-hero .now-headline')).toHaveText('Project sign-off')
  await page.waitForTimeout(250)
  expect(await places()).toEqual(waiting)
})
