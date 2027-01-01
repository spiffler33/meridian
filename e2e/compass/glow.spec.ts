/**
 * Row 6. Weights of 5, 3 and 1, and how bright a light is for them.
 *
 * Build holds three weekly targets standing at 4 of 5, 2 of 3 and 1 of 1, which
 * is 0.30 + 0.70 x 7/9 = 84.44%. A third session of the middle one makes it
 * 92.22%. A fourth changes nothing. Nothing done is 30%, nothing known is 65%,
 * everything done is 100%, and none of these numbers is ever on the screen.
 *
 * The glow is read from the light's own style, and then the picture is measured
 * as well: a number that no pixel follows would be a number nobody can see.
 *
 * Proves: the arithmetic end to end, from the journal to what is drawn.
 * Does not prove: that anybody would notice the difference. Look at the pictures.
 */

import type { Page } from '@playwright/test'

import { DARK, GLOW, LETTERS, TODAY, WEIGHTED, YESTERDAY, longHours, noNumber, weights } from '../fixtures/compass'
import { PERCENT, drawn, openLight, rippling } from '../support/habits'
import { sgt } from '../support/instants'
import { luminance, photograph } from '../support/pixels'
import { AREA_LABELS, sceneReady, settled } from '../support/scene'
import type { AreaLabel } from '../support/scene'
import { launch, seed } from '../support/seed'
import { expect, test } from '../support/test'

const waits = { annotation: { type: 'waits for', description: 'engine (levels) and lights (drawing them)' } }

/** How much light the painting of one beam gives off: the mean over its box, against the same box with no light in it. */
async function lightFrom(page: Page, label: AreaLabel): Promise<number> {
  const { light } = await sceneReady(page)
  // A sheet closed with a key leaves the keyboard on its light, which wears a
  // dark ring for it. That ring is no part of how bright the light is.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const box = (await light(label).boundingBox())!
  const picture = await photograph(page)
  const scale = picture.width / (page.viewportSize()?.width ?? picture.width)
  let sum = 0
  let count = 0
  // The middle half of its width: the beam, and not the water either side of it.
  for (let y = Math.round(box.y * scale); y < Math.round((box.y + box.height * 0.8) * scale); y += 1) {
    for (let x = Math.round((box.x + box.width * 0.25) * scale); x < Math.round((box.x + box.width * 0.75) * scale); x += 1) {
      const at = (y * picture.width + x) * 4
      sum += luminance(picture.data[at], picture.data[at + 1], picture.data[at + 2])
      count += 1
    }
  }
  return sum / count
}

/** Everything anybody could read or be read: words, names, titles, descriptions. */
async function everythingSaid(page: Page): Promise<string> {
  return page.evaluate(() => {
    const said = [document.body.innerText]
    for (const element of document.querySelectorAll('*')) {
      for (const name of ['aria-label', 'aria-valuetext', 'aria-description', 'title', 'alt']) said.push(element.getAttribute(name) ?? '')
    }
    return said.join('\n')
  })
}

test('seven ninths, then eight, and a fourth session adds nothing', waits, async ({ page, wire }) => {
  await seed(page, wire, weights())
  const before = await drawn(page, 'Build')
  expect(before.glow).toBeCloseTo(GLOW.before, 3)

  const build = await openLight(page, 'Build')
  await build.check(WEIGHTED.three.name)
  await build.close()
  const third = await drawn(page, 'Build')
  expect(third.glow).toBeCloseTo(GLOW.after, 3)
  expect(third.tall).toBeGreaterThanOrEqual(before.tall)

  // A fourth, said on another day of the same seven.
  await launch(page)
  const again = await openLight(page, 'Build')
  const month = await again.month(WEIGHTED.three.name)
  await month.check(YESTERDAY)
  await month.back()
  await again.close()
  const fourth = await drawn(page, 'Build')
  expect(fourth.glow, 'enough is enough').toBeCloseTo(GLOW.after, 3)
  expect(fourth.tall).toBeCloseTo(third.tall, 1)
})

test('nothing done, nothing known and everything done are the two ends and the middle', waits, async ({ page, wire }) => {
  await seed(page, wire, weights())
  expect((await drawn(page, 'Health')).glow, 'a goal explicitly not met').toBeCloseTo(GLOW.zero, 3)
  expect((await drawn(page, 'Family')).glow, 'a goal nobody has mentioned').toBeCloseTo(GLOW.unknown, 3)
  expect((await drawn(page, 'Self')).glow, 'a goal that is met').toBeCloseTo(GLOW.full, 3)
  expect((await drawn(page, 'Work')).glow, 'no goal at all').toBeCloseTo(GLOW.none, 3)
  // Judged alone: nothing said in Build moves any other light.
  const build = await openLight(page, 'Build')
  await build.check(WEIGHTED.three.name)
  await build.close()
  expect((await drawn(page, 'Health')).glow).toBeCloseTo(GLOW.zero, 3)
  expect((await drawn(page, 'Self')).glow).toBeCloseTo(GLOW.full, 3)
})

test('the picture follows the number, and even the dimmest light is a light', waits, async ({ page, wire }) => {
  await seed(page, wire, weights())
  await sceneReady(page)
  const dim = await lightFrom(page, 'Build')
  const build = await openLight(page, 'Build')
  await build.check(WEIGHTED.three.name)
  await build.close()
  // Past the one ripple a new check gets.
  await page.clock.runFor(4_000)
  expect(await lightFrom(page, 'Build')).toBeGreaterThan(dim)
  for (const label of AREA_LABELS) {
    const { light } = await sceneReady(page)
    await expect(light(label)).toBeVisible()
    await expect(light(label)).toHaveAccessibleName(/\S, \S/)
  }
})

test('no screen says a percentage, a fraction of everything, or a total', waits, async ({ page, wire }) => {
  await seed(page, wire, weights())
  const { pill } = await sceneReady(page)
  expect(await everythingSaid(page), 'the lake').not.toMatch(PERCENT)
  await pill.click()
  await settled(page, 'open')
  expect(await everythingSaid(page), 'the journal').not.toMatch(PERCENT)
  await page.keyboard.press('Escape')
  await settled(page, 'folded')
  for (const label of AREA_LABELS) {
    const sheet = await openLight(page, label)
    expect(await everythingSaid(page), label).not.toMatch(PERCENT)
    await sheet.close()
  }
  for (const route of ['/#view=direction', '/#view=pulse', '/#view=settings']) {
    await launch(page, route)
    expect(await everythingSaid(page), route).not.toMatch(PERCENT)
  }
})

test('nor does Year', { annotation: { type: 'waits for', description: 'shell, phase 2: Year without its grade' } }, async ({ page, wire }) => {
  await seed(page, wire, weights(), '/#view=year')
  await expect(page.getByRole('navigation', { name: 'Meridian' })).toBeVisible()
  expect(await everythingSaid(page)).not.toMatch(PERCENT)
})

test('Monday and the first of a month are not cliffs', waits, async ({ page, wire }) => {
  const scenario = weights()
  // The same goals, seen late on Sunday the 10th and early on Monday the 11th.
  const sunday = scenario.events.filter(event => event.ts < sgt('2027-01-11'))
  await seed(page, wire, { ...scenario, name: 'sunday-night', at: sgt('2027-01-10', '23:50'), events: sunday })
  const late = await drawn(page, 'Build')
  await page.clock.runFor(20 * 60_000)
  await launch(page)
  const early = await drawn(page, 'Build')
  expect(Math.abs(early.glow - late.glow), 'nothing happened at midnight').toBeLessThan(0.1)
  expect(early.glow).toBeGreaterThan(0.6)
})

test('eleven hours shine no brighter than seven', waits, async ({ page, wire }) => {
  // Work and Build hold the same target, met on the same day. One took far longer.
  await seed(page, wire, longHours())
  const [seven, eleven] = [await drawn(page, 'Build'), await drawn(page, 'Work')]
  expect(seven.glow).toBeCloseTo(1, 3)
  expect(eleven).toEqual(seven)
})

test('a habit nobody put a number on is checked like any other, and weighed against nothing', waits, async ({ page, wire }) => {
  await seed(page, wire, noNumber())
  const before = await drawn(page, 'Family')
  expect(before.glow).toBeCloseTo(GLOW.none, 3)
  const family = await openLight(page, 'Family')
  await family.check(LETTERS.name)
  const month = await family.month(LETTERS.name)
  expect(await month.status(TODAY)).toBe('confirmed')
  await month.back()
  await family.close()
  await expect.poll(() => rippling(page, 'Family'), { intervals: [20, 40, 80] }).toBe(true)
  const after = await drawn(page, 'Family')
  expect(after.glow, 'there is no "enough" for it to be nearer to').toBeCloseTo(GLOW.none, 3)
  expect(after.tall, 'and something happened').toBeGreaterThan(before.tall)

  // A plain sentence is words, and nothing to tick.
  const work = await openLight(page, 'Work')
  await expect(work.sheet.getByText(DARK.text)).toBeVisible()
  await expect(work.sheet.getByRole('checkbox')).toHaveCount(0)
})
