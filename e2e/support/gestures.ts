/**
 * A finger, as far as each engine lets a test have one.
 *
 * `drag` moves a pointer with the mouse button down: real pointer events, both
 * engines, and the scene's own gesture code. It is not a touch, so it says
 * nothing about `touch-action` or about who wins between a drag and a scroll.
 *
 * `touchDrag` sends real touches through the browser's own arbitration. Only
 * Chromium offers that. The same question on WebKit needs an iPhone.
 */

import type { CDPSession, Page } from '@playwright/test'

export interface Point {
  x: number
  y: number
}

export interface DragOptions {
  /** Moves between start and end. More of them is a slower, steadier finger. */
  moves?: number
  /** Wait after the last move and before letting go. Over 95 ms is not a flick. */
  holdMs?: number
  /** Called with the finger still down. */
  beforeRelease?: () => Promise<unknown>
}

function along(from: Point, to: Point, moves: number): Point[] {
  return Array.from({ length: moves }, (_, index) => {
    const part = (index + 1) / moves
    return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }
  })
}

export async function drag(page: Page, from: Point, to: Point, options: DragOptions = {}): Promise<void> {
  const { moves = 8, holdMs = 0, beforeRelease } = options
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (const point of along(from, to, moves)) await page.mouse.move(point.x, point.y)
  if (holdMs > 0) await page.waitForTimeout(holdMs)
  await beforeRelease?.()
  await page.mouse.up()
}

/** Real touches. Chromium only. */
export async function touchDrag(page: Page, from: Point, to: Point, options: DragOptions = {}): Promise<void> {
  const { moves = 8, holdMs = 0, beforeRelease } = options
  const session: CDPSession = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: Point[]) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  try {
    await send('touchStart', [from])
    for (const point of along(from, to, moves)) await send('touchMove', [point])
    if (holdMs > 0) await page.waitForTimeout(holdMs)
    await beforeRelease?.()
    await send('touchEnd', [])
  } finally {
    await session.detach()
  }
}

/** A touch the system takes away part way through: a call, a notification pulled down. */
export async function touchTakenAway(page: Page, from: Point, to: Point): Promise<void> {
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
    for (const point of along(from, to, 6)) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  } finally {
    await session.detach()
  }
}
