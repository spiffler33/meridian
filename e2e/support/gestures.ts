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

import type { CDPSession, Locator, Page } from '@playwright/test'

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

/**
 * A flick: a short distance at a known speed.
 *
 * The press and the release are real. What is between them is dispatched
 * inside the page, because a flick is judged on the last few hundredths of a
 * second and a busy machine can take longer than that to deliver one event
 * from out here.
 */
export async function flick(page: Page, surface: Locator, from: Point, to: Point, overMs: number): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await surface.evaluate(
    (node, [start, end, lasts]) =>
      new Promise<void>(done => {
        const began = performance.now()
        let lastPart = 0
        const send = (type: string, part: number) =>
          node.dispatchEvent(
            new PointerEvent(type, {
              // The mouse is always pointer 1, and it really is down.
              pointerId: 1,
              isPrimary: true,
              pointerType: 'mouse',
              bubbles: true,
              cancelable: true,
              buttons: type === 'pointerup' ? 0 : 1,
              clientX: start.x + (end.x - start.x) * part,
              clientY: start.y + (end.y - start.y) * part,
            })
          )
        const step = () => {
          // Not cut off at the end: a last move that is short for its time is a
          // finger slowing down, and that is judged as one.
          const part = (performance.now() - began) / lasts
          lastPart = part
          send('pointermove', part)
          if (part < 1) {
            setTimeout(step, 8)
            return
          }
          send('pointerup', lastPart)
          done()
        }
        setTimeout(step, 8)
      }),
    [from, to, overMs] as const
  )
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
    for (const point of along(from, to, moves)) {
      await send('touchMove', [point])
      // A frame each. Faster than any finger, Chromium takes it for a fling and
      // withholds the click of the next tap, whatever the page does.
      await page.waitForTimeout(16)
    }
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
