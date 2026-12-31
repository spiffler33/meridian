/**
 * The morning walkthrough, steps 1 to 3 (docs/meridian-2027/ACCEPTANCE.md).
 *
 * Every line of it is asked of the production build with invented data and a
 * clock the test owns. What is said is read by accessible name; what is
 * durable is read from the device's own outbox.
 *
 * Proves: the words, the order, the single action and its undo, and that
 * nothing about it reloads or changes address.
 * Does not prove: how it feels under a thumb, or on a phone.
 */

import { SIGN_OFF, fresh, overlapping, walkthroughA, walkthroughB } from '../fixtures/scenarios'
import { sgt } from '../support/instants'
import { colorAt, lightOf, photograph } from '../support/pixels'
import { AREA_LABELS, sceneReady, settled } from '../support/scene'
import { appReady, jumpTo, launch, queuedEvents, seed } from '../support/seed'
import { expect, test } from '../support/test'

/** Words that would mean the app is keeping score, or chasing. */
const REPROACH = /welcome|good (morning|afternoon|evening)|streak|missed|overdue|behind|catch up|catching up|badge|keep going|well done|\bgoal(s)?\b|unread/i

test.describe('1. Friday 1 January 2027, 08:15', () => {
  test('a break is on: the lake, the right day, and a quiet direction', async ({ page, wire }) => {
    await seed(page, wire, walkthroughA())
    const { now, heading, pill, lights } = await sceneReady(page)

    await expect(now.getByText('Friday, 1 January').first()).toBeVisible()
    await expect(heading).toContainText('Time together')
    await expect(heading).toContainText('Winter break')
    await expect(pill).toHaveAccessibleName('Today. Expand Field Journal')
    await expect(lights).toHaveCount(5)

    // Nothing to fill in, nothing to dismiss, nothing owed.
    await expect(page.getByRole('textbox')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(await now.innerText()).not.toMatch(REPROACH)

    const picture = await photograph(page)
    expect(lightOf(picture).mean).toBeGreaterThan(0.35)
    const [r, , b] = colorAt(picture, 0.5, 0.01)
    expect(b - r, 'sky at the top edge').toBeGreaterThan(20)
    // Opening is looking. It writes nothing.
    expect(await queuedEvents(page)).toEqual([])
  })

  test('without those fixtures, a blank profile is an honest neutral frame', async ({ page, wire }) => {
    await seed(page, wire, fresh())
    const { now, heading, pill, light, journal, rows, undo } = await sceneReady(page)

    await expect(now.getByText('Tuesday, 12 January').first()).toBeVisible()
    await expect(heading).toHaveText(/^Today\. Why now\?$/)
    await expect(pill).toHaveAccessibleName('Today. Expand Field Journal')
    for (const label of AREA_LABELS) {
      await expect(light(label)).toHaveAccessibleName(`${label}, nothing recorded yet`)
    }
    await expect(page.getByRole('textbox')).toHaveCount(0)

    // No calendar is not a free day, and is not said to be one.
    await pill.click()
    await settled(page, 'open')
    await expect(journal.getByText('calendar not connected')).toBeVisible()
    await expect(journal).not.toContainText(/\bopen\b|\bfree\b/i)
    await expect(rows).toHaveCount(0)
    await expect(journal.getByRole('button', { name: /^mark\b/i })).toHaveCount(0)
    await expect(undo).toHaveCount(0)
  })

  test('a commitment that is real is still seen inside the break, and the break comes back', async ({ page, wire }) => {
    await seed(page, wire, overlapping())
    const { heading, pill, markDone, fold } = await sceneReady(page)
    await expect(heading).toContainText('Release sign-off')
    await expect(heading).toContainText('15 min · Due by 11:00')

    await pill.click()
    await settled(page, 'open')
    await markDone('Release sign-off').click()
    await expect(heading).toContainText('Time together')
    await fold.click()
    await settled(page, 'folded')
    await expect(heading).toContainText('Time together')
  })
})

test.describe('2. Tuesday 12 January 2027, 14:15', () => {
  test('the sign-off is in the sky and the next anchor is on the water', async ({ page, wire }) => {
    await seed(page, wire, walkthroughB())
    const { now, heading, pill } = await sceneReady(page)
    await expect(now.getByText('Tuesday, 12 January').first()).toBeVisible()
    await expect(heading).toContainText('Project sign-off')
    await expect(heading).toContainText('20 min · Due by 17:00')
    await expect(pill).toHaveText('16:00Gym · in 1h 45m')
    await expect(pill).toHaveAccessibleName('16:00 Gym, in 1 hour 45 minutes. Expand Field Journal')
  })

  test('the interval keeps the time on the wall, to the minute', async ({ page, wire }) => {
    await seed(page, wire, walkthroughB())
    const { pill, heading, now } = await sceneReady(page)
    // All of 14:15 is an hour and three quarters away. 14:16 is not.
    await jumpTo(page, sgt('2027-01-12', '14:15') + 55_000)
    await expect(pill).toContainText('in 1h 45m')
    await jumpTo(page, sgt('2027-01-12', '14:16') + 1_000)
    await expect(pill).toContainText('in 1h 44m')
    await jumpTo(page, sgt('2027-01-12', '15:58') + 30_000)
    await expect(pill).toContainText('in 2m')

    // Begun, it is now. Ended, it is gone, and the next one is there.
    await jumpTo(page, sgt('2027-01-12', '16:00') + 1_000)
    await expect(pill).toHaveAccessibleName(/^16:00 Gym, now\. /)
    await jumpTo(page, sgt('2027-01-12', '17:00') + 1_000)
    await expect(pill).toHaveAccessibleName(/^17:30 Team call, in 30 minutes\. /)
    expect(await now.innerText()).not.toMatch(/-\d|in 0/)
    // The sign-off was due at 17:00 and nobody has said it is done.
    await expect(heading).toContainText('Project sign-off')
  })

  test('in the last minute the event is still a minute away', async ({ page, wire }) => {
    test.fail(true, 'Q14: under sixty seconds reads as now, so 15:59 calls a 16:00 event begun')
    await seed(page, wire, walkthroughB())
    const { pill } = await sceneReady(page)
    await jumpTo(page, sgt('2027-01-12', '15:59') + 1_000)
    await expect(pill).toContainText('in 1m', { timeout: 3_000 })
  })

  test('the pill lifts the same scene into the journal', async ({ page, wire, baseURL }) => {
    await seed(page, wire, walkthroughB())
    const { pill, journal, heading, rows, lights, light, today, now, mark } = await sceneReady(page)

    // A mark on each thing that must still be the same thing afterwards.
    await now.evaluate(node => {
      const marked = node as HTMLElement & { e2eKept?: boolean }
      marked.e2eKept = true
      for (const element of node.querySelectorAll('*')) (element as typeof marked).e2eKept = true
    })
    let loads = 0
    page.on('load', () => (loads += 1))

    await pill.click()
    await settled(page, 'open')
    await expect(journal).toBeVisible()
    expect(page.url(), 'no route changed').toBe(`${baseURL}/`)
    expect(loads, 'and nothing was loaded again').toBe(0)

    // The same decision, on paper.
    await expect(journal.getByText('Tuesday, 12 January')).toBeVisible()
    await expect(heading).toHaveText('Project sign-off')
    await expect(journal.getByText('20 min · Due by 17:00')).toBeVisible()
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toHaveText('16:00GymIn 1h 45m')
    await expect(rows.nth(1)).toHaveText('17:30Team call')
    await expect(rows.nth(2)).toHaveText('19:00Home')

    // The painting and the lights were moved, not replaced.
    const replaced = await now.evaluate(node => {
      const painted = [...node.querySelectorAll<HTMLElement>('*')].filter(element =>
        getComputedStyle(element).backgroundImage.includes('.webp')
      )
      const five = [...node.querySelectorAll('[aria-label="The five lights"] button')]
      return {
        paintings: painted.length,
        strangers: [...painted, ...five].filter(element => !(element as { e2eKept?: boolean }).e2eKept).length,
      }
    })
    expect(replaced).toEqual({ paintings: 1, strangers: 0 })

    // All five still there, in order, and still answer.
    await expect(lights).toHaveCount(5)
    for (const [index, label] of AREA_LABELS.entries()) {
      await expect(lights.nth(index)).toHaveAccessibleName(new RegExp(`^${label}, `))
      await expect(light(label)).toBeInViewport({ ratio: 1 })
    }
    await expect(mark).toBeVisible()
    // What was only said at rest is out of reach.
    await expect(today).toHaveCount(0)
    await expect(pill).toHaveCount(0)
  })
})

test.describe('3. Complete once', () => {
  test('done, folded, reopened by the truck, undone: one item throughout', async ({ page, wire }) => {
    await seed(page, wire, walkthroughB())
    const { pill, journal, heading, rows, fold, today, undo, markDone, light } = await sceneReady(page)
    await expect(light('Build')).toHaveAccessibleName('Build, needs attention')
    await pill.click()
    await settled(page, 'open')

    await markDone('Project sign-off').click()
    await expect(heading).toHaveText('Open until 16:00')
    await expect(markDone('Project sign-off')).toHaveCount(0)
    await expect(undo).toHaveAccessibleName('Undo Project sign-off')
    await expect(light('Build')).not.toHaveAccessibleName('Build, needs attention')
    // Finishing something is not having been anywhere.
    await expect(rows).toHaveCount(3)
    const done = await queuedEvents(page)
    expect(done.map(event => [event.entity, event.entityId, event.fields?.status])).toEqual([
      ['towerItem', SIGN_OFF, 'done'],
    ])

    await fold.click()
    await settled(page, 'folded')
    await expect(heading).toContainText('Open until 16:00')
    await today.click()
    await settled(page, 'open')
    await expect(heading).toHaveText('Open until 16:00')

    await undo.click()
    await expect(heading).toHaveText('Project sign-off')
    await expect(journal.getByText('20 min · Due by 17:00')).toBeVisible()
    await expect(markDone('Project sign-off')).toHaveCount(1)
    await expect(light('Build')).toHaveAccessibleName('Build, needs attention')
    const after = await queuedEvents(page)
    expect(after).toHaveLength(2)
    expect(after[1]).toMatchObject({ entity: 'towerItem', entityId: SIGN_OFF, fields: { status: 'active', done_at: null } })

    // The same item, in the tool it lives in.
    await launch(page, '/#view=tower')
    await expect(page.getByText('Project sign-off')).toHaveCount(1)
  })

  for (const gapMs of [0, 80, 180, 300]) {
    test(`a second tap ${gapMs} ms after the first neither repeats it nor takes it back`, async ({ page, wire }) => {
      test.fail(gapMs > 0, 'Q13: the check has become Undo by then, in the same place, and the second tap presses it')
      await seed(page, wire, walkthroughB())
      const { pill, heading, markDone, undo } = await sceneReady(page)
      await pill.click()
      await settled(page, 'open')
      const box = (await markDone('Project sign-off').boundingBox())!
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
      await page.mouse.click(x, y)
      if (gapMs > 0) await page.waitForTimeout(gapMs)
      await page.mouse.click(x, y)

      // Long enough for a stray undo to have been written and shown.
      await page.waitForTimeout(800)
      expect((await queuedEvents(page)).map(event => event.fields?.status)).toEqual(['done'])
      await expect(heading).toHaveText('Open until 16:00', { timeout: 2_000 })
      await expect(undo).toHaveCount(1)
    })
  }

  test('a reload keeps it done, once, and still offers the way back', async ({ page, wire }) => {
    await seed(page, wire, walkthroughB())
    const { pill, heading, markDone, undo } = await sceneReady(page)
    await pill.click()
    await settled(page, 'open')
    await markDone('Project sign-off').click()
    await expect(heading).toHaveText('Open until 16:00')

    await page.reload()
    await appReady(page)
    await sceneReady(page)
    // The journal was open, so it still is.
    await settled(page, 'open')
    await expect(heading).toHaveText('Open until 16:00')
    expect(await queuedEvents(page)).toHaveLength(1)
    await undo.click()
    await expect(heading).toHaveText('Project sign-off')
    expect(await queuedEvents(page)).toHaveLength(2)
  })

  test('a backup that fails changes nothing about it, is visible, and can be retried', async ({ page, wire }) => {
    await seed(page, wire, { ...walkthroughB(), tokens: { journal: true, mirror: true } })
    const { now, pill, heading, markDone, sheet } = await sceneReady(page)
    wire.github.standingTrouble = 'server-error'
    await pill.click()
    await settled(page, 'open')
    await markDone('Project sign-off').click()
    await expect(heading).toHaveText('Open until 16:00')
    await page.clock.runFor(6_000)

    await expect(heading).toHaveText('Open until 16:00')
    const warning = now.getByRole('button', { name: 'Not everything is backed up' })
    await expect(warning).toBeVisible()
    await warning.click()
    await expect(sheet).toContainText('backup failed')
    wire.github.standingTrouble = null
    await sheet.getByRole('button', { name: 'retry' }).click()
    await expect.poll(async () => (await queuedEvents(page)).length).toBe(0)
    expect(wire.github.repeatedEventIds()).toEqual([])
    expect(
      wire.github.events().filter(event => event.entityId === SIGN_OFF && event.fields?.status === 'done')
    ).toHaveLength(1)
    await expect(heading).toHaveCount(1)
  })
})
