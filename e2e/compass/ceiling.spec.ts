/**
 * Row 7. At most two late suppers a week.
 *
 * One week nobody said anything about, one in which every day was accounted
 * for, and one with three. Only the second was kept to as far as anybody knows;
 * the first is not evidence of restraint. The third is a breach, it counts
 * against that goal and nothing else, and it goes the moment one of the three
 * is taken back. At no point is anybody told how many they have left.
 *
 * Proves: what the sheet and the month say about a ceiling, and where a breach
 * does and does not reach.
 * Does not prove: the optional cap on a light, which is off and stays off here.
 */

import { SUPPERS, THIRD_SUPPER, TOGETHER, WEEKS, ceiling } from '../fixtures/compass'
import { daysFrom } from '../support/compass'
import { REPROACH, drawn, openLight, rippling } from '../support/habits'
import { sgt } from '../support/instants'
import { standingOn } from '../support/notes'
import { sceneReady } from '../support/scene'
import { launch, queuedEvents, seed } from '../support/seed'
import { expect, test } from '../support/test'

const waits = { annotation: { type: 'waits for', description: 'engine (ceilings) and lights (how a limit reads)' } }

/** What a ceiling must never turn into: an allowance, a remainder, a goal, or a pat on the back. */
const ALLOWANCE = /\b(\d+ (left|more|remaining|to go|of 2)|left this week|allowance|budget|you can still|room for|use up|on track)\b/i

test('an unknown week claims nothing, a covered one is kept to, and a broken one is broken', waits, async ({ page, wire }) => {
  await seed(page, wire, ceiling())
  const health = await openLight(page, 'Health')
  const line = health.row(SUPPERS.name).line
  // Three this week, said as what was recorded and not as three out of two.
  await expect(line).toContainText(/\bit happened on 3 days this week\b/i, { useInnerText: true })
  expect(await health.sheet.innerText()).not.toMatch(ALLOWANCE)
  expect(await health.sheet.innerText()).not.toMatch(REPROACH)

  const month = await health.month(SUPPERS.name)
  expect((await month.days(daysFrom(WEEKS.broken.first, WEEKS.broken.last))).confirmed).toEqual(['2027-01-05', '2027-01-07', THIRD_SUPPER])
  expect(await month.sheet.innerText()).not.toMatch(ALLOWANCE)
  await month.previous.click()
  // The blank week is blank on every day of it. Nobody is congratulated for it.
  expect((await month.days(daysFrom(WEEKS.unknown.first, WEEKS.unknown.last))).unknown).toHaveLength(7)
  // The covered one says so day by day: two with one, and the rest expressly without.
  const covered = await month.days(daysFrom(WEEKS.covered.first, '2026-12-31'))
  expect(covered.unknown).toEqual([])
  expect(covered.confirmed).toEqual(['2026-12-30'])
  expect(await month.sheet.innerText()).not.toMatch(ALLOWANCE)
  // One kept week, and the unknown one before it is not joined to it.
  await expect(month.sheet.getByText(/\b[2-9] weeks\b/)).toHaveCount(0)
})

test('the breach is this goal’s alone, and it is gone when one of the three is taken back', waits, async ({ page, wire }) => {
  await seed(page, wire, ceiling())
  const broken = await drawn(page, 'Health')
  const family = await drawn(page, 'Family')
  const health = await openLight(page, 'Health')
  const month = await health.month(SUPPERS.name)
  // The circle asks whether the day was clear. On a day it happened a tap takes that back, and claims nothing in its place.
  const circle = await month.choose(THIRD_SUPPER)
  await expect(circle).not.toBeChecked()
  await circle.click()
  await expect.poll(() => month.status(THIRD_SUPPER)).not.toBe('confirmed')
  expect(await queuedEvents(page)).toHaveLength(1)
  expect(await month.status(THIRD_SUPPER), 'taken back is blank. It is not a claim that there was none').toBe('unknown')
  expect((await standingOn(page)).filter(fact => fact.state === 'missed')).toEqual([])
  await month.back()
  await health.close()

  expect((await drawn(page, 'Health')).glow).toBeGreaterThan(broken.glow)
  expect(await drawn(page, 'Family'), 'nothing to do with supper together').toEqual(family)
  const together = await openLight(page, 'Family')
  await expect(together.row(TOGETHER.name).line).toContainText(/\b4 of 4 days this week\b/i, { useInnerText: true })
})

test('its circle says a day was clear, and that it happened is said on purpose and never rewarded', waits, async ({ page, wire }) => {
  await seed(page, wire, ceiling())
  const ring = () => rippling(page, 'Health')
  const often = { intervals: [20, 40, 80] }
  let health = await openLight(page, 'Health')
  await health.check(SUPPERS.name)
  await expect(health.row(SUPPERS.name).circle).toHaveAccessibleName(`${SUPPERS.name}, clear today`)
  const today = { goalId: SUPPERS.id, day: WEEKS.broken.last, source: 'manual' }
  expect(await standingOn(page)).toMatchObject([{ ...today, state: 'missed' }])
  await health.close()
  await expect.poll(ring, { ...often, message: 'a clear day is answered on the water' }).toBe(true)
  await expect.poll(ring, often).toBe(false)

  health = await openLight(page, 'Health')
  await health.undo(SUPPERS.name)
  expect(await standingOn(page), 'taken back is blank, and not that it happened').toEqual([])

  const month = await health.month(SUPPERS.name)
  await month.sayOther(WEEKS.broken.last)
  expect(await month.status(WEEKS.broken.last)).toBe('confirmed')
  expect(await standingOn(page)).toMatchObject([{ ...today, state: 'done' }])
  expect(await month.sheet.innerText()).not.toMatch(ALLOWANCE)
  expect(await month.sheet.innerText()).not.toMatch(REPROACH)
  await month.back()
  await expect(health.row(SUPPERS.name).circle).not.toBeChecked()
  await health.close()
  for (let look = 0; look < 15; look += 1) {
    expect(await ring(), 'nothing is celebrated').toBe(false)
    await page.waitForTimeout(100)
  }
})

test('the new week begins open, and below the ceiling nothing suggests using it', waits, async ({ page, wire }) => {
  await seed(page, wire, ceiling(sgt('2027-01-12', '18:30')))
  const { now, heading } = await sceneReady(page)
  await expect(heading).not.toContainText(SUPPERS.name)
  expect(await now.innerText()).not.toMatch(ALLOWANCE)
  const health = await openLight(page, 'Health')
  expect(await health.sheet.innerText()).not.toMatch(ALLOWANCE)
  expect(await health.sheet.innerText()).not.toMatch(/\b(kept|within|under) (to )?(it|your limit|the limit)\b/i)
  await health.close()
  await launch(page, '/#view=direction')
  await expect(page.getByRole('main', { name: 'Direction' })).not.toContainText(ALLOWANCE)
})
