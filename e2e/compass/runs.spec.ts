/**
 * Row 5. A run of twenty-three days, two days nobody mentioned, and then a word
 * about all of it.
 *
 * Nothing recorded is not a miss, so the two blank days break nothing; and it is
 * not a yes either, so they are not stepped over. The twenty-three stay where
 * they are until the owner says what happened on the 10th, the 11th and today,
 * and then it is twenty-six. Said the other way, a real miss ends the run and
 * nothing can join across it.
 *
 * Proves: what the row and the month say in each case, and that nobody is asked
 * to fill anything in.
 * Does not prove: weekly and monthly runs, which src/direction tests by rule.
 */

import { GAP, RUN, STRETCH, TODAY, twentyThreeDays } from '../fixtures/compass'
import { CompassDevice, daysFrom } from '../support/compass'
import { REPROACH, openLight } from '../support/habits'
import { MINUTE, sgt } from '../support/instants'
import { done, say, standingOn } from '../support/notes'
import { withService } from '../support/reading'
import { sceneReady } from '../support/scene'
import { launch, queuedEvents, seed } from '../support/seed'
import { expect, test } from '../support/test'

/** Two ways of saying the same three days: one by one, and as one stretch. */
const ALL_THREE = [
  { said: 'Stretched on Sunday, on Monday and again this morning', days: [...GAP, TODAY] },
  { said: 'Stretched every single morning since Sunday', every: [GAP[0], TODAY] },
] as const
const waits = { annotation: { type: 'waits for', description: 'engine (runs) and lights (the row and the month)' } }

test('the last confirmed twenty-three stay in view beside the gap, and nothing asks for the gap', waits, async ({ page, wire }) => {
  await seed(page, wire, twentyThreeDays())
  const { now } = await sceneReady(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await now.innerText()).not.toMatch(REPROACH)

  const health = await openLight(page, 'Health')
  await expect(health.row(STRETCH.name).line).toContainText(/\blast run 23 days\b/i, { useInnerText: true })
  expect(await health.sheet.innerText()).not.toMatch(REPROACH)
  const month = await health.month(STRETCH.name)
  const seen = await month.days([...daysFrom('2027-01-01', RUN.last), ...GAP, TODAY])
  expect(seen.confirmed).toEqual(daysFrom('2027-01-01', RUN.last))
  expect(seen.unknown, 'blank, and called blank').toEqual([...GAP, TODAY])
  expect(seen.missed).toEqual([])
  expect(await month.sheet.innerText()).not.toMatch(REPROACH)

  // December holds the other fourteen.
  await month.previous.click()
  const december = daysFrom('2026-12-01', '2026-12-31')
  expect((await month.days(december)).confirmed).toEqual(daysFrom(RUN.first, '2026-12-31'))
  expect(await queuedEvents(page), 'looking back writes nothing').toEqual([])
})

for (const { said, ...when } of ALL_THREE) {
  withService(
    `“${said}” joins them: twenty-six`,
    { annotation: { type: 'waits for', description: 'pulse: a report over several expressly stated days' } },
    async ({ page, wire, service }) => {
      service.when(said, { stated: [{ goalId: STRETCH.id, ...when }] })
      await seed(page, wire, { ...twentyThreeDays(), meta: service.switchedOn })
      await say(page, said)
      await expect.poll(async () => (await standingOn(page)).map(fact => fact.day)).toEqual([...GAP, TODAY])
      await done(page)
      const health = await openLight(page, 'Health')
      await expect(health.row(STRETCH.name).line).toContainText(/\b26 days in a row\b/i, { useInnerText: true })
      await expect(health.row(STRETCH.name).line).not.toContainText(/last run/i, { useInnerText: true })
    }
  )
}

test('checked one day at a time in the month, the same three days join it too', waits, async ({ page, wire }) => {
  await seed(page, wire, twentyThreeDays())
  const health = await openLight(page, 'Health')
  await health.check(STRETCH.name)
  // Today alone is not a run yet, and the twenty-three have not gone anywhere.
  await expect(health.row(STRETCH.name).line).toContainText(/\blast run 23 days\b/i, { useInnerText: true })
  const month = await health.month(STRETCH.name)
  for (const day of GAP) await month.check(day)
  expect((await month.days(GAP)).confirmed).toEqual([...GAP])
  await month.back()
  await expect(health.row(STRETCH.name).line).toContainText(/\b26 days in a row\b/i, { useInnerText: true })
})

test('two new days after a blank one are a run of their own, and the twenty-three are still to be seen', waits, async ({ page, wire }) => {
  const scenario = twentyThreeDays()
  const since = new CompassDevice('fade0007').tap(STRETCH.id, GAP[1]).tap(STRETCH.id, TODAY, sgt(TODAY, '07:10'))
  await seed(page, wire, { ...scenario, events: [...scenario.events, ...since.events] })
  const health = await openLight(page, 'Health')
  await expect(health.row(STRETCH.name).line).toContainText(/\b2 days in a row\b/i, { useInnerText: true })
  const month = await health.month(STRETCH.name)
  // NEXT.md: "never bridge an unknown gap. Keep the previous confirmed run visible." Starting again must not look like losing it.
  await expect(month.sheet).toContainText(/\b23 days\b/, { useInnerText: true })
  expect(await month.status(GAP[0])).toBe('unknown')
})

test('a day the owner says was missed ends the run, and nothing joins across it', waits, async ({ page, wire }) => {
  const scenario = twentyThreeDays()
  const more = new CompassDevice('fade0007')
    .missed(STRETCH.id, GAP[0], sgt(GAP[0], '21:00'))
    .tap(STRETCH.id, GAP[1], sgt(GAP[1], '21:00'))
    .tap(STRETCH.id, TODAY, sgt(TODAY, '07:10'))
  await seed(page, wire, { ...scenario, events: [...scenario.events, ...more.events] })
  const health = await openLight(page, 'Health')
  await expect(health.row(STRETCH.name).line).toContainText(/\b2 days in a row\b/i, { useInnerText: true })
  await expect(health.row(STRETCH.name).line).not.toContainText(/\b2[456] days\b/, { useInnerText: true })
  const month = await health.month(STRETCH.name)
  expect(await month.status(GAP[0])).toBe('missed')
  expect(await month.sheet.innerText()).not.toMatch(REPROACH)
})

test('taking a check back never says it was not done; that is a control of its own, and can be taken back too', waits, async ({ page, wire }) => {
  await seed(page, wire, twentyThreeDays())
  const health = await openLight(page, 'Health')
  const month = await health.month(STRETCH.name)
  const [day] = GAP
  await month.check(day)
  await month.undo(day)
  expect(await month.status(day)).toBe('unknown')
  expect(await standingOn(page)).toEqual([])
  await month.sayOther(day)
  expect(await month.status(day)).toBe('missed')
  expect(await standingOn(page)).toMatchObject([{ goalId: STRETCH.id, day, state: 'missed', source: 'manual' }])
  await month.sheet.getByRole('button', { name: /^take it back: /i }).click()
  await expect.poll(() => month.status(day)).toBe('unknown')
  expect(await standingOn(page)).toEqual([])
})

test('an unfinished today breaks nothing, and neither does midnight', waits, async ({ page, wire }) => {
  const scenario = twentyThreeDays()
  // Half past eleven on the evening after the twenty-third day, with that day not yet mentioned.
  await seed(page, wire, { ...scenario, at: sgt('2027-01-10', '23:30') })
  let health = await openLight(page, 'Health')
  await expect(health.row(STRETCH.name).line).toContainText(/\b23 days in a row\b/i, { useInnerText: true })
  await health.close()
  await page.clock.runFor(31 * MINUTE)
  await launch(page)
  health = await openLight(page, 'Health')
  await expect(health.row(STRETCH.name).line, 'now a day is blank, and the run is the last one').toContainText(/\blast run 23 days\b/i, { useInnerText: true })
  expect(await health.sheet.innerText()).not.toMatch(REPROACH)
})
