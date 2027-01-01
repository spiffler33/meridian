/**
 * Time passing while nobody is looking.
 *
 * The app asleep and then back in front, which is how a day usually changes on
 * a phone: the clock jumps, and the page hears that it is visible again.
 */

import { createHash } from 'node:crypto'
import type { Page } from '@playwright/test'

import type { FakeMirror } from './mirror'
import { jumpTo } from './seed'
import type { Wire } from './wire'

/** The app comes back to the front at `at`, after a while asleep. */
export async function wakeAt(page: Page, at: number): Promise<void> {
  await jumpTo(page, at)
  await foreground(page)
}

/** The app is brought to the front, at whatever time it is. */
export async function foreground(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
}

/**
 * The calendar mirror has been written again, as it is every half hour, and the
 * app will find it the next time it looks.
 *
 * Without this an afternoon is spent with a calendar that went quiet at lunch,
 * and the app is right not to call it open.
 */
export function mirrorWritten(wire: Wire, mirror: FakeMirror): void {
  wire.github.calendar = { head: createHash('sha1').update(mirror.text).digest('hex'), text: mirror.text }
}
