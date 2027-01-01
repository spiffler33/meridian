/** What every scene test needs: getting there, and asking where the scene is. */

import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

export async function openHarness(page: Page, query = 'scenario=reference'): Promise<void> {
  await page.goto(`/dev/now-harness.html?${query}`)
  await page.locator('.now-frame').waitFor()
  await page.evaluate(() => document.fonts.ready)
}

export function travel(page: Page): Promise<number> {
  return page.evaluate(() =>
    Number(document.querySelector<HTMLElement>('.now-frame')?.style.getPropertyValue('--travel'))
  )
}

/** Wait for the scene to come to rest in a position. */
export async function settledAt(page: Page, position: 0 | 1): Promise<void> {
  await expect.poll(() => travel(page), { intervals: [16, 16, 33, 50, 100] }).toBe(position)
}

export const historyLength = (page: Page) => page.evaluate(() => window.history.length)

export const openLayers = (page: Page) =>
  page.evaluate(() => (window.history.state as { layers?: string[] } | null)?.layers ?? [])

export const calls = (page: Page) => page.evaluate(() => window.nowHarness?.calls ?? [])

export interface Point {
  x: number
  y: number
}

export async function middleOf(page: Page, selector: string): Promise<Point> {
  const box = await page.locator(selector).first().boundingBox()
  if (!box) throw new Error(`${selector} is not on screen`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Press, move through `steps` even stages over `ms`, and optionally let go. */
export async function mouseDrag(
  page: Page,
  from: Point,
  by: { dx?: number; dy?: number },
  { steps = 12, ms = 240, release = true }: { steps?: number; ms?: number; release?: boolean } = {}
): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(from.x + ((by.dx ?? 0) * step) / steps, from.y + ((by.dy ?? 0) * step) / steps)
    await page.waitForTimeout(ms / steps)
  }
  if (release) await page.mouse.up()
}

declare global {
  interface Window {
    nowHarness?: { calls: string[]; habits?: { calls: string[] } }
    /** Every value `--travel` has been given since recording began, with the time. */
    travelled?: { at: number; p: number }[]
    recorder?: MutationObserver
    clickedAt?: number
  }
}

/** Record every value the engine writes from now on, and when the next click lands. */
export async function record(page: Page): Promise<void> {
  await page.evaluate(() => {
    const frame = document.querySelector<HTMLElement>('.now-frame')
    if (!frame) return
    window.recorder?.disconnect()
    window.travelled = []
    window.clickedAt = undefined
    window.addEventListener('click', () => (window.clickedAt = performance.now()), { capture: true, once: true })
    window.recorder = new MutationObserver(() => {
      const p = Number(frame.style.getPropertyValue('--travel'))
      // The paper's own height is written on the same element; only travel counts.
      if (window.travelled?.at(-1)?.p !== p) window.travelled?.push({ at: performance.now(), p })
    })
    window.recorder.observe(frame, { attributes: true, attributeFilter: ['style'] })
  })
}

export const recorded = (page: Page) => page.evaluate(() => window.travelled ?? [])
