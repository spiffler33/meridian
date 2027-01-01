/**
 * A new build arriving while something is being written, and storage that takes
 * its time. Used wherever the question is what survives the page reloading
 * itself onto the next build.
 */

import type { BrowserContext, Page } from '@playwright/test'

import { expect } from '@playwright/test'
import { workerInControl } from './assets'
import { deployBehind } from './origin'
import type { Origin } from './origin'
import { appReady, holdStore } from './seed'

/** How long storage is made to take. Well past the calm second the reload waits for. */
export const SLOW_MS = 2_500

export interface Update {
  /** Let the new build in. Something on the page must be in hand, or it reloads at once. */
  arrive: () => Promise<void>
  /** The reload happened, once, and the app is up again. */
  reloaded: () => Promise<void>
}

/** With the app already open at this origin, hold the next build back one step from taking over. */
export async function holdNextBuild(page: Page, origin: Origin): Promise<Update> {
  await workerInControl(page)
  const finish = await deployBehind(origin)
  await page.reload()
  await appReady(page)
  let loads = 0
  page.on('domcontentloaded', () => (loads += 1))
  return {
    arrive: async () => {
      finish()
      await page.waitForTimeout(3_000)
      expect(loads, 'held while something is in hand').toBe(0)
    },
    reloaded: async () => {
      await expect.poll(() => loads, { timeout: 20_000 }).toBe(1)
      await appReady(page)
      await page.waitForTimeout(500)
      expect(loads).toBe(1)
    },
  }
}

/** Another page of the same device, for making its storage slow. */
export async function slowDown(context: BrowserContext, origin: string, store: string): Promise<void> {
  const other = await context.newPage()
  await other.goto(`${origin}/boot.js`)
  await holdStore(other, store, SLOW_MS)
}

/** The app is put away: out of sight, and told so. */
export async function putAway(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
}
