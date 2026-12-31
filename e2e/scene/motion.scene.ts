/**
 * The few hundred milliseconds between the lake and the page.
 *
 * docs/meridian-2027/DESIGN.md, "Motion contract", exercised with a real
 * pointer in a real engine: how long it takes, what a finger can and cannot do,
 * and what it leaves behind in the history.
 */

import { expect, test } from '@playwright/test'

import { EASE_AFTER_TAP, ease } from '../../src/now/motion'
import { calls, historyLength, middleOf, mouseDrag, openHarness, openLayers, record, recorded, settledAt, travel } from './scene'

/** When it arrives depends on when this machine next paints. That it never arrives early does not. */
const LATE_MS = 800

/**
 * The easing is never steeper than this, per unit of its own time (k = 4, at a
 * quarter of the way through). A step bigger than the time since the last one
 * allows is a jump, however few frames there were.
 */
const STEEPEST = 2.11

/** The normalised time at which the approved easing passes through `done`. */
function timeAt(done: number): number {
  let low = 0
  let high = 1
  for (let i = 0; i < 40; i += 1) {
    const mid = (low + high) / 2
    if (ease(mid, EASE_AFTER_TAP) < done) low = mid
    else high = mid
  }
  return (low + high) / 2
}

/**
 * How long the whole motion would take, read off the curve it actually drew:
 * each recorded position says how far through its own time the easing was, and
 * the slope of that against the clock is one over the duration. Late frames
 * move along the line, not off it, so a busy machine does not bend the answer.
 */
function drawnMs(path: { at: number; p: number }[], opening: boolean): number | null {
  const points = path
    .map(step => ({ at: step.at, done: opening ? step.p : 1 - step.p }))
    .filter(step => step.done > 0.01 && step.done < 0.995)
    .map(step => ({ x: step.at, y: timeAt(step.done) }))
  if (points.length < 4) return null
  const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length
  const mx = mean(points.map(point => point.x))
  const my = mean(points.map(point => point.y))
  const over = points.reduce((sum, point) => sum + (point.x - mx) * (point.y - my), 0)
  const under = points.reduce((sum, point) => sum + (point.x - mx) ** 2, 0)
  return under / over
}

test.beforeEach(async ({ page }) => {
  await openHarness(page)
})

test('a tap opens in 425ms and closes in 375ms, without going back or overshooting', async ({ page }, info) => {
  for (const [name, target, position, nominal] of [
    ['open', '.now-later', 1, 425],
    ['close', '.now-fold', 0, 375],
  ] as const) {
    const took: number[] = []
    const drawn: number[] = []
    for (let run = 0; run < 5; run += 1) {
      await record(page)
      await page.locator(target).click()
      await settledAt(page, position)
      const { path, clickedAt } = await page.evaluate(() => ({
        path: window.travelled ?? [],
        clickedAt: window.clickedAt ?? 0,
      }))
      const arrived = path.find(step => step.p === position)
      took.push((arrived?.at ?? 0) - clickedAt)
      const read = drawnMs(path, position === 1)
      if (read !== null) drawn.push(read)

      const values = path.map(step => step.p)
      const forwards = position === 1 ? values : values.map(p => 1 - p)
      for (let i = 1; i < forwards.length; i += 1) expect(forwards[i]).toBeGreaterThanOrEqual(forwards[i - 1])
      expect(Math.max(...values)).toBeLessThanOrEqual(1)
      expect(Math.min(...values)).toBeGreaterThanOrEqual(0)

      // Back to where the next run starts from.
      await page.locator(position === 1 ? '.now-fold' : '.now-later').click()
      await settledAt(page, position === 1 ? 0 : 1)
    }
    took.sort((a, b) => a - b)
    drawn.sort((a, b) => a - b)
    const list = (values: number[]) => values.map(ms => ms.toFixed(0)).join(', ')
    console.log(`   ${info.project.name} ${name}, nominal ${nominal}: from tap to rest ${list(took)} ms; curve drawn over ${list(drawn) || 'too few frames'} ms`)
    expect(took[0]).toBeGreaterThanOrEqual(nominal - 1)
    expect(took[0]).toBeLessThanOrEqual(nominal + LATE_MS)
    // Too few frames to read a curve from is this container's WebKit, which
    // draws in software. Chromium always has enough.
    if (info.project.name === 'chromium') expect(drawn.length).toBeGreaterThan(0)
    if (drawn.length > 0) {
      const middle = drawn[Math.floor(drawn.length / 2)]
      expect(Math.abs(middle - nominal) / nominal, `${middle.toFixed(0)}ms`).toBeLessThan(0.06)
    }
    if (name === 'open') {
      await page.locator('.now-later').click()
      await settledAt(page, 1)
    }
  }
})

test('the painting is one element, and the same one, all the way there and back', async ({ page }) => {
  await page.evaluate(() => {
    const painting = document.querySelector('.now-backdrop')
    Object.assign(window, { painting })
  })
  const same = () =>
    page.evaluate(() => {
      const all = document.querySelectorAll('.now-backdrop')
      const images = [...document.querySelectorAll<HTMLElement>('.now-frame *')].filter(el =>
        getComputedStyle(el).backgroundImage.includes('lake')
      )
      return {
        same: all[0] === (window as unknown as { painting: Element }).painting,
        count: all.length,
        images: images.length,
      }
    })
  await page.locator('.now-later').click()
  await page.waitForTimeout(120)
  expect(await same()).toEqual({ same: true, count: 1, images: 1 })
  await settledAt(page, 1)
  expect(await same()).toEqual({ same: true, count: 1, images: 1 })
  await page.locator('.now-fold').click()
  await settledAt(page, 0)
  expect(await same()).toEqual({ same: true, count: 1, images: 1 })
})

test('two cycles, by each of the ways in and out, one history entry at a time', async ({ page }) => {
  const start = await historyLength(page)
  const ways: [string, () => Promise<unknown>][] = [
    ['fold', () => page.locator('.now-fold').click()],
    ['dock Now', () => page.getByRole('button', { name: 'Now', exact: true }).click()],
    ['Escape', () => page.keyboard.press('Escape')],
    ['Back', () => page.goBack()],
  ]
  for (const opener of ['.now-later', '.now-place-day']) {
    for (const [, close] of ways) {
      await page.locator(opener).click()
      await settledAt(page, 1)
      expect(await openLayers(page)).toEqual(['journal'])
      expect(await historyLength(page)).toBe(start + 1)
      await close()
      await settledAt(page, 0)
      expect(await openLayers(page)).toEqual([])
    }
  }
  expect(await historyLength(page)).toBe(start + 1)
})

test('a drag on the pill follows the finger, commits once, and its click is not a tap', async ({ page }) => {
  const before = await historyLength(page)
  const pill = await middleOf(page, '.now-later')
  const paper = await page.locator('.now-paper').evaluate(el => (el as HTMLElement).offsetHeight)

  await mouseDrag(page, pill, { dy: -120 }, { steps: 12, ms: 400, release: false })
  expect(await travel(page)).toBeCloseTo(120 / (paper * 1.04), 2)
  expect(await openLayers(page), 'nothing is decided while the finger is down').toEqual([])
  expect(await historyLength(page)).toBe(before)

  await page.mouse.up()
  await settledAt(page, 1)
  expect(await openLayers(page)).toEqual(['journal'])
  expect(await historyLength(page)).toBe(before + 1)
  await page.waitForTimeout(200)
  expect(await travel(page), 'the click after the drag did nothing').toBe(1)
  expect(await calls(page), 'and pressed nothing that had moved under the pointer').toEqual([])
})

test('a drag down on the paper closes it, from the header or from the page', async ({ page }) => {
  for (const handle of ['.now-fold', '.now-lead', '.now-dock']) {
    await page.locator('.now-later').click()
    await settledAt(page, 1)
    const box = await page.locator(handle).boundingBox()
    await mouseDrag(page, { x: (box?.x ?? 0) + 60, y: (box?.y ?? 0) + 14 }, { dy: 110 }, { ms: 400 })
    await settledAt(page, 0)
    expect(await openLayers(page), handle).toEqual([])
    expect(await calls(page), handle).toEqual([])
  }
})

test('a short slow drag settles back and changes nothing', async ({ page }) => {
  const before = await historyLength(page)
  await mouseDrag(page, await middleOf(page, '.now-later'), { dy: -40 }, { steps: 10, ms: 600 })
  expect(await travel(page)).toBeGreaterThan(0)
  await settledAt(page, 0)
  expect(await historyLength(page)).toBe(before)
  expect(await openLayers(page)).toEqual([])

  await page.locator('.now-later').click()
  await settledAt(page, 1)
  await mouseDrag(page, await middleOf(page, '.now-fold'), { dy: 40 }, { steps: 10, ms: 600 })
  await settledAt(page, 1)
  expect(await openLayers(page)).toEqual(['journal'])
  // The press that ended the drag was on the fold. It must not have folded it.
  await page.waitForTimeout(200)
  expect(await travel(page)).toBe(1)
})

test('a quick flick is enough', async ({ page }) => {
  // Four movements and a release, delivered together: as quick as a flick can
  // be said to be, on a machine whose timers cannot be relied on for one.
  const flick = (selector: string, dy: number) =>
    page.evaluate(
      ([where, distance]) => {
        const surface = document.querySelector<HTMLElement>(where as string)
        if (!surface) return
        const box = surface.getBoundingClientRect()
        const send = (type: string, moved: number) =>
          surface.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              isPrimary: true,
              pointerId: 1,
              button: 0,
              clientX: box.x + box.width / 2,
              clientY: box.y + 20 + moved,
            })
          )
        send('pointerdown', 0)
        for (let i = 1; i <= 4; i += 1) send('pointermove', ((distance as number) * i) / 4)
        send('pointerup', distance as number)
      },
      [selector, dy] as const
    )
  await flick('.now-later', -44)
  await settledAt(page, 1)
  await flick('.now-fold', 44)
  await settledAt(page, 0)
  expect(await openLayers(page)).toEqual([])
})

test('sideways, and the wrong way, are left alone', async ({ page }) => {
  const pill = await middleOf(page, '.now-later')
  await record(page)
  // Off the end of the pill: a mouse let go on the button it was pressed on is
  // a click, whatever it did in between, and that is the browser's to say.
  await mouseDrag(page, pill, { dx: 170, dy: -24 }, { ms: 200 })
  await page.waitForTimeout(150)
  expect((await recorded(page)).filter(step => step.p !== 0)).toEqual([])
  expect(await openLayers(page)).toEqual([])

  await mouseDrag(page, pill, { dy: 60 }, { ms: 200 })
  await page.waitForTimeout(150)
  expect((await recorded(page)).filter(step => step.p !== 0)).toEqual([])
})

test('caught half way, it turns round from where it is', async ({ page }) => {
  // Pressed from inside the page, on the first frame that is part way: a key
  // sent from out here can arrive after a slow machine has finished the motion.
  // One that is slower still may show no such frame, so it is asked again.
  let caught = false
  for (let attempt = 0; attempt < 6 && !caught; attempt += 1) {
    await record(page)
    await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>('.now-frame')
      if (!frame) return
      Object.assign(window, { caught: false })
      const watch = new MutationObserver(() => {
        const p = Number(frame.style.getPropertyValue('--travel'))
        if (p >= 1) watch.disconnect()
        if (p < 0.15 || p >= 1) return
        watch.disconnect()
        Object.assign(window, { caught: true })
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      })
      watch.observe(frame, { attributes: true, attributeFilter: ['style'] })
    })
    await page.locator('.now-later').click()
    await page.waitForTimeout(700)
    caught = await page.evaluate(() => (window as unknown as { caught: boolean }).caught)
    if (!caught) await page.keyboard.press('Escape')
    await settledAt(page, 0)
  }
  test.skip(!caught, 'this machine never showed a frame part way')

  expect(await openLayers(page)).toEqual([])
  const path = await recorded(page)
  const top = Math.max(...path.map(step => step.p))
  const peak = path.findIndex(step => step.p === top)
  expect(top).toBeLessThan(1)
  const fastest = (STEEPEST * top) / (375 * Math.sqrt(top))
  for (let i = peak + 1; i < path.length; i += 1) {
    const fell = path[i - 1].p - path[i].p
    expect(fell).toBeGreaterThanOrEqual(0)
    // Two frames of grace: a value is computed for its frame and seen after it.
    expect(fell).toBeLessThanOrEqual(fastest * (path[i].at - path[i - 1].at + 34))
  }
})

test('a hand on the paper while it is still rising picks it up from there', async ({ page }) => {
  await page.locator('.now-later').click()
  await expect.poll(() => travel(page), { intervals: [10] }).toBeGreaterThan(0.6)
  const fold = await page.locator('.now-fold').boundingBox()
  const at = { x: (fold?.x ?? 0) + 100, y: (fold?.y ?? 0) + 20 }
  await mouseDrag(page, at, { dy: 130 }, { ms: 260 })
  await settledAt(page, 0)
  expect(await openLayers(page)).toEqual([])
})

test('a pointer the browser takes away puts things back', async ({ page }) => {
  const before = await historyLength(page)
  await mouseDrag(page, await middleOf(page, '.now-later'), { dy: -160 }, { ms: 260, release: false })
  expect(await travel(page)).toBeGreaterThan(0.3)
  await page.locator('.now-later').evaluate(pill => {
    pill.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, isPrimary: true, pointerId: 1 }))
  })
  await settledAt(page, 0)
  await page.mouse.up()
  await page.waitForTimeout(200)
  expect(await travel(page)).toBe(0)
  expect(await historyLength(page)).toBe(before)

  // And nothing is stranded: the next tap is an ordinary tap.
  await page.locator('.now-later').click()
  await settledAt(page, 1)
})

test('closing and opening again before the first Back has landed ends open', async ({ page }) => {
  await page.locator('.now-later').click()
  await settledAt(page, 1)
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('.now-fold')?.click()
    document.querySelector<HTMLElement>('.now-later')?.click()
  })
  await settledAt(page, 1)
  await page.waitForTimeout(700)
  expect(await travel(page)).toBe(1)
  expect(await openLayers(page)).toEqual(['journal'])
})

test('a reload with the journal open is painted open, with nothing travelling', async ({ page }) => {
  await page.locator('.now-later').click()
  await settledAt(page, 1)
  await page.addInitScript(() => {
    // From before the app's first line: every value the scene is ever given.
    const seen: number[] = []
    Object.assign(window, { seen })
    new MutationObserver(() => {
      const frame = document.querySelector<HTMLElement>('.now-frame')
      if (frame) seen.push(Number(frame.style.getPropertyValue('--travel')))
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] })
  })
  await page.reload()
  await page.locator('.now-frame').waitFor()
  await page.waitForTimeout(500)
  const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen)
  expect(seen.length).toBeGreaterThan(0)
  expect(new Set(seen)).toEqual(new Set([1]))
  await page.goBack()
  await settledAt(page, 0)
})

test('coming Back from another view finds the journal as it was left', async ({ page }) => {
  await page.locator('.now-later').click()
  await settledAt(page, 1)
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await page.getByRole('heading', { name: 'read' }).waitFor()
  await page.goBack()
  await page.locator('.now-frame').waitFor()
  expect(await travel(page)).toBe(1)
  expect(await openLayers(page)).toEqual(['journal'])
})

test('with reduced motion it is simply there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await record(page)
  await page.locator('.now-later').click()
  await settledAt(page, 1)
  await page.locator('.now-fold').click()
  await settledAt(page, 0)
  expect(new Set((await recorded(page)).map(step => step.p))).toEqual(new Set([0, 1]))

  // A drag still commits; the scenery just does not travel with it.
  await mouseDrag(page, await middleOf(page, '.now-later'), { dy: -120 }, { ms: 300, release: false })
  expect(await travel(page)).toBe(0)
  await page.mouse.up()
  expect(await travel(page)).toBe(1)
  await page.keyboard.press('Escape')
  expect(await travel(page)).toBe(0)
})
