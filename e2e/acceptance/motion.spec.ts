/**
 * The lake into the journal and back: every way in, every way out, and every
 * way of changing one's mind (DESIGN.md, "Motion contract").
 *
 * These run on the browser's own clock and frames. Only `Date` is moved, so a
 * duration measured here is a duration.
 *
 * Proves: tap, drag, flick, a short drag, a cancelled one, reversal part way,
 * keys, Escape and Back all end in exactly one of the two positions, with one
 * history entry for an open journal and none for a closed one; focus goes with
 * a key and is never left behind in the half that is switched off.
 * Does not prove: that a thumb on glass feels any of it, nor how iOS shares a
 * touch between the drag, its own scroll and its back-swipe. The touch tests
 * here are Chromium's.
 */

import type { Locator, Page } from '@playwright/test'

import { walkthroughB } from '../fixtures/scenarios'
import { drag, flick, touchDrag, touchTakenAway } from '../support/gestures'
import type { Point } from '../support/gestures'
import { timeTransition } from '../support/motion'
import { scene, sceneReady, settled } from '../support/scene'
import type { Scene } from '../support/scene'
import { seed, startWallClock } from '../support/seed'
import { expect, test } from '../support/test'
import type { Wire } from '../support/wire'

async function open(page: Page, wire: Wire): Promise<Scene> {
  await seed(page, wire, walkthroughB(), '/', startWallClock)
  return sceneReady(page)
}

const entries = (page: Page) => page.evaluate(() => history.length)
const layers = (page: Page) =>
  page.evaluate(() => (history.state as { layers?: string[] } | null)?.layers ?? [])

async function middle(locator: Locator): Promise<Point> {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The position is one of the two, and everything agrees which. */
async function expectAt(page: Page, position: 'open' | 'folded'): Promise<void> {
  await settled(page, position)
  await expect.poll(() => layers(page)).toEqual(position === 'open' ? ['journal'] : [])
  const parts = scene(page)
  await expect(parts.pill).toHaveCount(position === 'open' ? 0 : 1)
  await expect(parts.fold).toHaveCount(position === 'open' ? 1 : 0)
  // Focus is never inside the half that is switched off.
  expect(await page.evaluate(() => document.activeElement?.closest('[inert]') === null)).toBe(true)
}

test('a tap opens it and a tap folds it, one history entry each time, twice over', async ({ page, wire }) => {
  const { pill, today, fold, dock } = await open(page, wire)
  const before = await entries(page)
  await pill.click()
  await expectAt(page, 'open')
  expect(await entries(page)).toBe(before + 1)
  await fold.click()
  await expectAt(page, 'folded')

  // The other way in, and the other way out.
  await today.click()
  await expectAt(page, 'open')
  await dock('Now').click()
  await expectAt(page, 'folded')
  // A closed journal leaves only the entry Forward would use.
  expect(await entries(page)).toBe(before + 1)
})

test('opening takes 425 ms and folding 375, and neither goes back on itself', async ({ page, wire }) => {
  const { pill, fold, now } = await open(page, wire)
  const paper = now.getByRole('region', { name: 'Field Journal' })
  // Each once to warm up: the first run also lays out everything for the first time.
  await pill.click()
  await settled(page, 'open')
  await fold.click()
  await settled(page, 'folded')

  const opening = await timeTransition(page, paper, () => pill.click())
  await settled(page, 'open')
  const folding = await timeTransition(page, paper, () => fold.click())
  await settled(page, 'folded')
  test.info().annotations.push({
    type: 'measured',
    description:
      `opening ${opening.elapsedMs.toFixed(0)} ms, longest frame ${opening.longestGapMs.toFixed(0)}; ` +
      `folding ${folding.elapsedMs.toFixed(0)} ms, longest frame ${folding.longestGapMs.toFixed(0)}`,
  })

  for (const [timing, wanted] of [
    [opening, 425],
    [folding, 375],
  ] as const) {
    expect(timing.reversedPx, 'no bounce').toBeLessThan(0.5)
    // The end is reached on the first frame after its time, and the start is
    // seen on the frame before the first movement, so a machine that drops
    // frames can only be late, by a frame at each end.
    expect(timing.elapsedMs).toBeGreaterThan(wanted * 0.75)
    expect(timing.elapsedMs).toBeLessThan(wanted + 2 * timing.longestGapMs + 40)
  }
})

test('a drag up on the pill follows the finger, then opens', async ({ page, wire }) => {
  const { pill, now } = await open(page, wire)
  const paper = now.getByRole('region', { name: 'Field Journal' })
  const before = await entries(page)
  const start = await middle(pill)
  const rest = (await paper.boundingBox())!
  const length = rest.height * 1.04

  await drag(page, start, { x: start.x, y: start.y - 160 }, {
    moves: 10,
    beforeRelease: async () => {
      // Linear, and one to one: the paper has come up by what the finger has.
      const held = (await paper.boundingBox())!
      const followed = rest.y - held.y
      expect(followed).toBeGreaterThan((160 / length) * length - 3)
      expect(followed).toBeLessThan((160 / length) * length + 3)
      // Nothing is decided while the finger is down.
      expect(await entries(page)).toBe(before)
    },
  })
  await expectAt(page, 'open')
  expect(await entries(page)).toBe(before + 1)
})

test('a slow, short drag goes back, and does not count as a tap', async ({ page, wire }) => {
  const { pill } = await open(page, wire)
  const before = await entries(page)
  const start = await middle(pill)
  await drag(page, start, { x: start.x, y: start.y - 40 }, { holdMs: 200 })
  await expectAt(page, 'folded')
  expect(await entries(page)).toBe(before)
  // The next touch is a real one, and is not swallowed.
  await pill.click()
  await expectAt(page, 'open')
})

test('a quick flick opens it from a shorter distance than a drag would', async ({ page, wire }) => {
  const { pill, fold } = await open(page, wire)
  const before = await entries(page)
  const start = await middle(pill)
  // 45 px is half of what a drag needs. At 0.75 px/ms it is enough.
  await flick(page, pill, start, { x: start.x, y: start.y - 45 }, 60)
  await expectAt(page, 'open')
  expect(await entries(page)).toBe(before + 1)
  const header = await middle(fold)
  await flick(page, fold, header, { x: header.x, y: header.y + 45 }, 60)
  await expectAt(page, 'folded')
})

test('a press that barely moves is a tap', async ({ page, wire }) => {
  const { pill } = await open(page, wire)
  const start = await middle(pill)
  await drag(page, start, { x: start.x + 2, y: start.y - 3 }, { moves: 2 })
  await expectAt(page, 'open')
})

test('a drag down on the paper folds it, and a short one does not', async ({ page, wire }) => {
  const { pill, fold, journal } = await open(page, wire)
  await pill.click()
  await expectAt(page, 'open')
  const header = await middle(fold)
  await drag(page, header, { x: header.x, y: header.y + 30 }, { holdMs: 200 })
  await expectAt(page, 'open')
  await drag(page, header, { x: header.x, y: header.y + 160 })
  await expectAt(page, 'folded')

  // And from the page itself, at the top of it.
  await pill.click()
  await expectAt(page, 'open')
  const row = await middle(journal.getByText('Team call'))
  await drag(page, row, { x: row.x, y: row.y + 160 })
  await expectAt(page, 'folded')
})

test('a finger that changes its mind is followed back', async ({ page, wire }) => {
  const { pill, now } = await open(page, wire)
  const paper = now.getByRole('region', { name: 'Field Journal' })
  const before = await entries(page)
  const start = await middle(pill)
  const rest = (await paper.boundingBox())!.y
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  for (let up = 20; up <= 200; up += 20) await page.mouse.move(start.x, start.y - up)
  expect((await paper.boundingBox())!.y).toBeLessThan(rest - 150)
  for (let up = 180; up >= 0; up -= 20) await page.mouse.move(start.x, start.y - up)
  await page.waitForTimeout(150)
  await page.mouse.up()
  await expectAt(page, 'folded')
  expect(await entries(page)).toBe(before)
})

test('Escape part way up turns it round from where it is', async ({ page, wire }) => {
  const { pill, now } = await open(page, wire)
  const paper = now.getByRole('region', { name: 'Field Journal' })
  const height = page.viewportSize()!.height
  const timing = await timeTransition(
    page,
    paper,
    async () => {
      await pill.click()
      await page.waitForFunction(
        ([node, limit]) => (node as Element).getBoundingClientRect().top < (limit as number) * 0.9,
        [await paper.elementHandle(), height] as const
      )
      await page.keyboard.press('Escape')
    },
    1_500
  )
  await expectAt(page, 'folded')
  // It turned: it never jumped to either end first.
  const tops = timing.frames.map(frame => frame.top)
  const highest = Math.min(...tops)
  expect(highest).toBeLessThan(height * 0.95)
  // However few frames this machine draws: it was never up, and once it had
  // turned it only went down.
  expect(highest, 'it had not arrived').toBeGreaterThan(height * 0.523 + 20)
  const after = tops.slice(tops.indexOf(highest))
  expect(after.every((top, at) => at === 0 || top >= after[at - 1] - 0.5), 'and did not turn again').toBe(true)
})

test('a pointer that is taken away puts things back', async ({ page, wire }) => {
  const { pill } = await open(page, wire)
  const before = await entries(page)
  const start = await middle(pill)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  for (let up = 20; up <= 160; up += 20) await page.mouse.move(start.x, start.y - up)
  await pill.dispatchEvent('pointercancel', { pointerId: 1, isPrimary: true, bubbles: true, pointerType: 'mouse' })
  await expectAt(page, 'folded')
  await page.mouse.up()
  await expectAt(page, 'folded')
  expect(await entries(page)).toBe(before)
  // And the scene is not left waiting for a finger that is gone.
  await pill.click()
  await expectAt(page, 'open')
})

test('keys: Enter opens and goes with it, Escape comes back to where it was', async ({ page, wire }) => {
  const { pill, today, fold } = await open(page, wire)
  for (const [opener, key] of [
    [pill, 'Enter'],
    [today, 'Space'],
  ] as const) {
    await opener.focus()
    await page.keyboard.press(key)
    await expectAt(page, 'open')
    await expect(fold).toBeFocused()
    await page.keyboard.press('Escape')
    await expectAt(page, 'folded')
    await expect(opener).toBeFocused()
  }
  await pill.focus()
  await page.keyboard.press('Enter')
  await expectAt(page, 'open')
  await page.keyboard.press('Enter')
  await expectAt(page, 'folded')
  await expect(pill).toBeFocused()
})

test('Tab goes through what is showing, in the order it is seen, and nothing that is not', async ({ page, wire }) => {
  const { pill, mark } = await open(page, wire)
  const walk = async (steps: number) => {
    const names: string[] = []
    for (let step = 0; step < steps; step += 1) {
      await page.keyboard.press('Tab')
      names.push(
        await page.evaluate(() => {
          const node = document.activeElement as HTMLElement
          if (node.closest('[inert]') !== null) return `INERT ${node.outerHTML.slice(0, 60)}`
          return (node.getAttribute('aria-label') ?? node.innerText).replaceAll('\n', ' ').trim()
        })
      )
    }
    return names
  }
  await mark.focus()
  const rest = await walk(10)
  expect(rest).toEqual([
    expect.stringContaining('Project sign-off'),
    'Today, open Field Journal',
    'Read at the cabin',
    expect.stringMatching(/^Health/),
    expect.stringMatching(/^Work/),
    expect.stringMatching(/^Family/),
    expect.stringMatching(/^Build/),
    expect.stringMatching(/^Self/),
    expect.stringContaining('Expand Field Journal'),
    expect.stringMatching(/^Pulse/),
  ])

  await pill.click()
  await expectAt(page, 'open')
  await mark.focus()
  const paper = await walk(12)
  expect(paper.slice(0, 7)).toEqual([
    expect.stringMatching(/^Health/),
    expect.stringMatching(/^Work/),
    expect.stringMatching(/^Family/),
    expect.stringMatching(/^Build/),
    expect.stringMatching(/^Self/),
    expect.stringMatching(/Lakeside$/),
    'Mark Project sign-off done',
  ])
  expect(paper.join(' ')).not.toContain('INERT')
})

test('Back folds the journal, Forward opens it, and a reload keeps the place', async ({ page, wire, baseURL }) => {
  const { pill } = await open(page, wire)
  await pill.click()
  await expectAt(page, 'open')
  await page.goBack()
  await expectAt(page, 'folded')
  await page.goForward()
  await expectAt(page, 'open')
  await page.reload()
  await sceneReady(page)
  await expectAt(page, 'open')
  expect(page.url()).toBe(`${baseURL}/`)
  await page.goBack()
  await expectAt(page, 'folded')
})

test('a sheet over the journal closes first, by Escape and by Back, and the journal is still open', async ({ page, wire }) => {
  const { pill, light, sheet } = await open(page, wire)
  await pill.click()
  await expectAt(page, 'open')
  for (const close of [() => page.keyboard.press('Escape'), () => page.goBack()]) {
    await light('Health').click()
    await expect(sheet).toBeVisible()
    expect(await layers(page)).toEqual(['journal', 'sheet:light:health'])
    await close()
    await expect(sheet).toHaveCount(0)
    await expectAt(page, 'open')
  }
  await page.keyboard.press('Escape')
  await expectAt(page, 'folded')
})

test('going to Read and coming back finds the journal as it was', async ({ page, wire }) => {
  const { pill, dock } = await open(page, wire)
  await pill.click()
  await expectAt(page, 'open')
  await dock('Read').click()
  await expect(page.getByRole('tablist', { name: 'Reading surfaces' })).toBeVisible()
  await page.goBack()
  await sceneReady(page)
  await expectAt(page, 'open')
})

test('shortcuts still work over the lake, and n folds the journal', async ({ page, wire }) => {
  const { pill } = await open(page, wire)
  await pill.click()
  await expectAt(page, 'open')
  await page.keyboard.press('n')
  await expectAt(page, 'folded')
  await page.keyboard.press('y')
  await expect(page.getByRole('main', { name: 'Year' })).toBeVisible()
  await page.keyboard.press('0')
  await sceneReady(page)
  await expectAt(page, 'folded')
})

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  test('it is there at once, and nothing travels', async ({ page, wire }) => {
    const { pill, now, fold, sheet, light } = await open(page, wire)
    const paper = now.getByRole('region', { name: 'Field Journal' })
    const opening = await timeTransition(page, paper, () => pill.click())
    // Two places and nothing between them. On a slow machine the first frame seen can already be the second place.
    expect(new Set(opening.frames.map(frame => Math.round(frame.top))).size).toBeLessThanOrEqual(2)
    await expectAt(page, 'open')
    const folding = await timeTransition(page, paper, () => fold.click())
    expect(new Set(folding.frames.map(frame => Math.round(frame.top))).size).toBeLessThanOrEqual(2)
    await expectAt(page, 'folded')

    // A drag still decides, it just does not show itself.
    const start = await middle(pill)
    await drag(page, start, { x: start.x, y: start.y - 160 })
    await expectAt(page, 'open')
    await light('Self').click()
    await expect(sheet).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
  })
})

test.describe('with real touches', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium can send real touches')

  test('up on the pill opens it, down on the paper folds it', async ({ page, wire }) => {
    const { pill, fold, journal } = await open(page, wire)
    const start = await middle(pill)
    await touchDrag(page, start, { x: start.x, y: start.y - 180 })
    await expectAt(page, 'open')
    const header = await middle(fold)
    await touchDrag(page, header, { x: header.x, y: header.y + 180 })
    await expectAt(page, 'folded')

    await pill.tap()
    await expectAt(page, 'open')
    const row = await middle(journal.getByText('Team call'))
    await touchDrag(page, row, { x: row.x, y: row.y + 180 })
    await expectAt(page, 'folded')
  })

  test('sideways is somebody else’s gesture', async ({ page, wire }) => {
    const { pill } = await open(page, wire)
    const before = await entries(page)
    const start = await middle(pill)
    await touchDrag(page, start, { x: start.x + 120, y: start.y - 20 })
    await expectAt(page, 'folded')
    expect(await entries(page)).toBe(before)
  })

  test('a touch the system takes away puts things back', async ({ page, wire }) => {
    const { pill } = await open(page, wire)
    const start = await middle(pill)
    await touchTakenAway(page, start, { x: start.x, y: start.y - 180 })
    await expectAt(page, 'folded')
    await pill.tap()
    await expectAt(page, 'open')
  })
})
