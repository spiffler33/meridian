/**
 * Row 3, and the first working increment of this build from one end to the
 * other. One thing done, said twice, and then put right.
 *
 * The owner checks a swim off, tells Pulse about the same swim, loses the
 * network, comes back, and corrects what they said. It was one swim on one day
 * throughout; the check they made by hand is theirs and outlives the note; and
 * everywhere the day is shown agrees after every change.
 *
 * The words are typed, and what they mean is scripted (`support/interpreter`):
 * nothing here was spoken and nothing was understood.
 *
 * Proves: identity, counting, offline replay, correction and undo, on the
 * production build, read from the screen and from the device's own outbox.
 * Does not prove: that a real service would read these sentences this way.
 */

import type { Page } from '@playwright/test'

import { SWIM, TODAY, YESTERDAY, aQuietTuesday, backedUp } from '../fixtures/compass'
import { openLight } from '../support/habits'
import { done, putRight, say, standingAnywhere, understood } from '../support/notes'
import { withService } from '../support/reading'
import { sceneReady, settled } from '../support/scene'
import { appReady, launch, queuedEvents, readStore, seed } from '../support/seed'
import { expect } from '../support/test'
import type { Wire } from '../support/wire'
import { foreground } from '../support/waking'

const SAID = 'Good swim at the lido this morning'
const CORRECTED = 'Good swim at the lido yesterday, not today'

/** A swim in January is on the 5th, the 7th, and whatever this test adds. */
const BEFORE = ['2027-01-05', '2027-01-07']

/** What stands about the swim on the two days this is about, backed up or not. */
const lately = (page: Page, wire: Wire) => async () =>
  (await standingAnywhere(page, wire)).filter(fact => fact.goalId === SWIM.id && fact.day >= YESTERDAY)

withService(
  'checked by hand, told to Pulse, replayed offline and corrected: one day, and the check survives',
  { annotation: { type: 'waits for', description: 'engine (observations), lights (the check), pulse (a reading applied to facts)' } },
  async ({ page, wire, service, origin }) => {
    // One long walk through the app, on purpose: every step leans on the one before.
    withService.setTimeout(180_000)
    const standing = lately(page, wire)
    service
      .when(SAID, { stated: [{ goalId: SWIM.id, days: [TODAY], times: 1, sure: true, wording: 'swim at the lido this morning' }] })
      .when(CORRECTED, { stated: [{ goalId: SWIM.id, days: [YESTERDAY], times: 1, sure: true, wording: 'swim at the lido yesterday' }] })
    await seed(page, wire, { ...backedUp(), meta: service.switchedOn })
    const { light, pill } = await sceneReady(page)

    /** The three places a day is shown, read one after another and compared. */
    const everywhere = async (expected: { days: string[]; checked: boolean }) => {
      const health = await openLight(page, 'Health')
      await expect(health.row(SWIM.name).circle).toBeChecked({ checked: expected.checked })
      await expect(health.row(SWIM.name).line).toContainText(new RegExp(`\\b${expected.days.length} days in January\\b`), { useInnerText: true })
      const month = await health.month(SWIM.name)
      expect((await month.days([...BEFORE, YESTERDAY, TODAY])).confirmed).toEqual(expected.days)
      await month.back()
      await health.close()
      // The same in the journal, where today's habits wait folded until asked for.
      await pill.click()
      const { journal } = await sceneReady(page)
      await settled(page, 'open')
      await journal.getByRole('button', { name: /today.s habits/i }).click()
      await expect(journal.getByRole('checkbox', { name: new RegExp(`^${SWIM.name}, `) })).toBeChecked({ checked: expected.checked })
      await page.keyboard.press('Escape')
      await settled(page, 'folded')
    }

    await expect(light('Health')).toBeVisible()
    await everywhere({ days: BEFORE, checked: false })

    // 1. By hand.
    const health = await openLight(page, 'Health')
    await health.check(SWIM.name)
    await health.close()
    expect(await standing()).toEqual([{ id: `m:${SWIM.id}:${TODAY}`, goalId: SWIM.id, day: TODAY, state: 'done', source: 'manual' }])
    await everywhere({ days: [...BEFORE, TODAY], checked: true })

    // 2. And told to Pulse. The same swim: the day is not counted again, and the receipt says as much.
    const receipt = await understood(await say(page, SAID))
    await expect(receipt.line(SWIM.name)).toContainText(/already checked, counted once/i)
    await expect.poll(async () => (await standing()).length).toBe(2)
    await done(page)
    await everywhere({ days: [...BEFORE, TODAY], checked: true })
    const weekly = (await openLight(page, 'Health')).row(SWIM.name).line
    await expect(weekly, 'one of three this week, not two').toContainText(/\b1 of 3\b/, { useInnerText: true })
    await page.keyboard.press('Escape')

    // 3. Out of reach, closed, reopened, and back. Nothing is asked twice and nothing is added.
    wire.setDown(true)
    await origin.stop()
    await page.reload()
    await appReady(page)
    await sceneReady(page)
    await foreground(page)
    expect(await standing()).toHaveLength(2)
    await origin.start()
    wire.setDown(false)
    await foreground(page)
    await expect.poll(async () => (await queuedEvents(page)).length).toBe(0)
    expect(wire.github.repeatedEventIds()).toEqual([])
    expect(service.timesAsked(SAID), 'one note, one request, however often the app came and went').toBe(1)
    await everywhere({ days: [...BEFORE, TODAY], checked: true })

    // 4. The note was wrong about the day. Its own fact moves; the check made by hand does not.
    // The device hears its own words back first. What happens when it has not is S1, in `trouble`.
    await foreground(page)
    await expect.poll(async () => JSON.stringify(await readStore(page, 'journalCache'))).toContain(SAID)
    await launch(page, '/#view=pulse')
    await putRight(page, SAID, CORRECTED)
    await expect.poll(async () => (await standing()).filter(fact => fact.source === 'pulse' && fact.day === TODAY)).toEqual([])
    expect((await standing()).filter(fact => fact.source === 'manual')).toMatchObject([{ day: TODAY, state: 'done' }])
    await launch(page)
    const again = await openLight(page, 'Health')
    await expect(again.row(SWIM.name).circle, 'the owner’s own check outlives the note').toBeChecked()

    // 5. And taking back the check takes back exactly that.
    await again.undo(SWIM.name)
    await again.close()
    expect((await standing()).filter(fact => fact.day === TODAY)).toEqual([])
  }
)

withService(
  'the corrected words are read in their turn, once, and the fact goes to the day they name',
  { annotation: { type: 'waits for', description: 'pulse, phase 2: a correction in the history is read again' } },
  async ({ page, wire, service }) => {
    const standing = lately(page, wire)
    service
      .when(SAID, { stated: [{ goalId: SWIM.id, days: [TODAY], wording: 'swim at the lido this morning' }] })
      .when(CORRECTED, { stated: [{ goalId: SWIM.id, days: [YESTERDAY], wording: 'swim at the lido yesterday' }] })
    await seed(page, wire, { ...aQuietTuesday(), meta: service.switchedOn })
    await understood(await say(page, SAID))
    await done(page)
    await launch(page, '/#view=pulse')
    await putRight(page, SAID, CORRECTED)
    await expect.poll(async () => (await standing()).map(fact => [fact.source, fact.day])).toEqual([['pulse', YESTERDAY]])
    expect(service.timesAsked()).toBe(2)
  }
)

withService(
  'a check that something else also confirms can be taken back, and says what still stands',
  { annotation: { type: 'waits for', description: 'lights and engine: NEXT.md, "If another independent confirmation still exists, show its source"' } },
  async ({ page, wire, service }) => {
    const standing = lately(page, wire)
    service.when(SAID, { stated: [{ goalId: SWIM.id, days: [TODAY], sure: true, wording: 'swim at the lido this morning' }] })
    await seed(page, wire, { ...backedUp(), meta: service.switchedOn })
    const health = await openLight(page, 'Health')
    await health.check(SWIM.name)
    await health.close()
    await say(page, SAID)
    await expect.poll(async () => (await standing()).length).toBe(2)
    await done(page)

    const again = await openLight(page, 'Health')
    await again.row(SWIM.name).circle.click()
    await expect.poll(async () => (await standing()).map(fact => fact.source)).toEqual(['pulse'])
    // Still done, because the note still says so, and the row says where that comes from and offers to correct it.
    await expect(again.row(SWIM.name).circle).toBeChecked()
    await expect(again.row(SWIM.name).line).toContainText(/from a note/i, { useInnerText: true })
    await expect(again.row(SWIM.name).line.getByRole('button', { name: /^not right/i })).toBeVisible()
    expect((await standing()).filter(fact => fact.state === 'missed'), 'an undo is never a "not done"').toEqual([])
    const month = await again.month(SWIM.name)
    expect(await month.status(TODAY)).toBe('confirmed')
  }
)
