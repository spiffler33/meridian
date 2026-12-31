/**
 * Watching something move, two ways, because one cannot answer for the other.
 *
 * `timeTransition` uses the browser's own frames and clock. It says how long a
 * motion really took on this machine and what the frames did on the way. It
 * needs the wall clock (`startWallClock`), not the test's: `page.clock`
 * replaces `requestAnimationFrame` with a timer, and a measurement made
 * through that is a measurement of the replacement.
 *
 * `stepTransition` uses the test's clock, stopped, and lets it out a few
 * milliseconds at a time with a photograph after each. Every frame is the real
 * page at an exact moment of its own animation, however slow the machine is,
 * so frames can be compared, inspected and strung into a film. It says nothing
 * about smoothness, and a film made from it must not be offered as evidence of
 * any.
 *
 * Neither looks at the scene's internals. What is followed is the box of
 * whatever element the caller names.
 */

import type { Locator, Page } from '@playwright/test'

import { changedShare, decodePng, photograph } from './pixels'
import type { Picture } from './pixels'

export interface TimedFrame {
  /** Milliseconds since the watching began. */
  at: number
  top: number
}

export interface Timing {
  frames: TimedFrame[]
  /** From the last frame before anything moved to the first frame at rest. */
  elapsedMs: number
  /** The longest wait between two frames while it was moving. */
  longestGapMs: number
  from: number
  to: number
  /** How far it ever went back on itself, in pixels. Zero for a motion with no bounce. */
  reversedPx: number
}

/** Follow one element's top edge through a motion, frame by frame, in real time. */
export async function timeTransition(
  page: Page,
  followed: Locator,
  act: () => Promise<unknown>,
  forMs = 1_200
): Promise<Timing> {
  const handle = await followed.elementHandle()
  if (handle === null) throw new Error('nothing to follow')
  const watching = page.evaluate(
    ([element, limit]) =>
      new Promise<{ at: number; top: number }[]>(resolve => {
        const began = performance.now()
        const frames: { at: number; top: number }[] = []
        const step = () => {
          const at = performance.now() - began
          frames.push({ at, top: (element as Element).getBoundingClientRect().top })
          if (at < (limit as number)) requestAnimationFrame(step)
          else resolve(frames)
        }
        requestAnimationFrame(step)
      }),
    [handle, forMs] as const
  )
  await act()
  const frames = await watching

  const moved = (a: TimedFrame, b: TimedFrame) => Math.abs(a.top - b.top) > 0.01
  const first = frames.findIndex((frame, at) => at > 0 && moved(frame, frames[at - 1]))
  let last = 0
  for (let at = 1; at < frames.length; at += 1) if (moved(frames[at], frames[at - 1])) last = at
  if (first === -1) {
    const { top } = frames[0]
    return { frames, elapsedMs: 0, longestGapMs: 0, from: top, to: top, reversedPx: 0 }
  }

  const moving = frames.slice(first - 1, last + 1)
  const from = moving[0].top
  const to = moving[moving.length - 1].top
  const sign = Math.sign(to - from)
  let reversedPx = 0
  let longestGapMs = 0
  for (let at = 1; at < moving.length; at += 1) {
    reversedPx = Math.max(reversedPx, (moving[at - 1].top - moving[at].top) * sign)
    longestGapMs = Math.max(longestGapMs, moving[at].at - moving[at - 1].at)
  }
  return { frames, elapsedMs: moving[moving.length - 1].at - moving[0].at, longestGapMs, from, to, reversedPx }
}

export interface Step {
  /** Milliseconds of the page's own clock since the act. */
  atMs: number
  png: Buffer
  picture: Picture
}

export interface Stepped {
  steps: Step[]
  /** The last step that still looked like the first one. */
  startsAfterMs: number
  /** The first step that already looks like the last one. */
  settledByMs: number
}

/**
 * Photograph a motion at fixed intervals of the page's own clock.
 *
 * Stops the clock first, and leaves it stopped: call `page.clock.resume()` when
 * done. A CSS transition does not run on that clock and is not stepped.
 */
export async function stepTransition(
  page: Page,
  act: () => Promise<unknown>,
  { everyMs = 25, forMs = 500 }: { everyMs?: number; forMs?: number } = {}
): Promise<Stepped> {
  await page.clock.pauseAt(await page.evaluate(() => Date.now()))
  const shoot = async (atMs: number): Promise<Step> => {
    const png = await page.screenshot()
    return { atMs, png, picture: decodePng(png) }
  }
  const steps = [await shoot(0)]
  await act()
  for (let atMs = everyMs; atMs <= forMs; atMs += everyMs) {
    await page.clock.runFor(everyMs)
    steps.push(await shoot(atMs))
  }

  const same = (a: Step, b: Step) => changedShare(a.picture, b.picture) < 0.0005
  const last = steps[steps.length - 1]
  const settled = steps.findIndex(step => same(step, last))
  let still = 0
  while (still + 1 < steps.length && same(steps[still + 1], steps[0])) still += 1
  return { steps, startsAfterMs: steps[still].atMs, settledByMs: steps[settled].atMs }
}

export { photograph }
