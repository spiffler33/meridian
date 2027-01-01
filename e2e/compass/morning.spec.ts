/**
 * Row 8. A morning that is covered, a call that is not, and the time between.
 *
 * One sentence can say that the whole of the agreed work is done. Then the
 * afternoon is open until the call, and the app leaves it open: it finds
 * nothing to put there, and working on regardless earns nothing.
 *
 * A morning is not a habit, so a note only offers to cover it: one line, and one
 * tap of the owner's own, however many parts the sentence named.
 *
 * The first test needs no reading of anything, and is live. The ones that do
 * have their meaning scripted (`support/interpreter`).
 *
 * Proves: the release, the call that stays, and that hours are not credit.
 * Does not prove: that a real service would hear "sorted" as covered.
 */

import type { Page } from '@playwright/test'

import { MORNING_PARTS, PLAN, TODAY, oneLateCall, workingMorning } from '../fixtures/compass'
import { directionReady } from '../support/direction'
import { drawn } from '../support/habits'
import { sgt } from '../support/instants'
import { done, say, understood } from '../support/notes'
import { withService } from '../support/reading'
import { sceneReady, settled } from '../support/scene'
import { launch, queuedEvents, seed } from '../support/seed'
import { expect, test } from '../support/test'
import { mirrorWritten, wakeAt } from '../support/waking'

const COVERED = 'Replies sent, the team has its direction and the harbour drawing is finished'
const STILL_AT_IT = 'Worked another four hours on the drawing'

const waits = { annotation: { type: 'waits for', description: 'pulse: progress on morning responsibilities from one note' } }

/** Anything that would be the app finding something for the owner to do with an open afternoon. */
const FILLER = /\b(next up|suggest|you could|why not|get ahead|make progress|start on|catch up|while you|use this time|focus)\b/i

test('covered from Direction at eleven: open until the call, the call stays, and nothing is found to fill it', async ({ page, wire }) => {
  await seed(page, wire, workingMorning(), '/#view=direction')
  const lens = (await directionReady(page)).section('Work morning')
  await lens.getByRole('button', { name: 'The whole morning' }).click()
  await expect(lens.getByText('The whole morning is covered')).toBeVisible()

  await page.keyboard.press('n')
  const { now, heading, pill, journal, rows } = await sceneReady(page)
  await expect(heading).toContainText('Open until 18:30')
  await expect(pill).toHaveAccessibleName(/^18:30 Late call, /)
  expect(await now.innerText()).not.toMatch(FILLER)
  await pill.click()
  await settled(page, 'open')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Late call')
  await expect(journal.getByRole('button', { name: /^mark\b/i }), 'nothing to tick').toHaveCount(0)
  for (const part of MORNING_PARTS) await expect(journal).not.toContainText(part.label)

  // All afternoon, it goes on saying the same thing, until the call is the thing.
  const afternoon = async (time: string) => {
    mirrorWritten(wire, oneLateCall(sgt(TODAY, time)))
    await wakeAt(page, sgt(TODAY, time))
  }
  for (const time of ['13:00', '15:30', '18:00']) {
    await afternoon(time)
    await expect(heading).toContainText('Open until 18:30')
    expect(await now.innerText()).not.toMatch(FILLER)
  }
  await afternoon('18:31')
  await expect(heading).toContainText('Late call')
  // One report, one mark. The call did not become something that happened.
  expect((await queuedEvents(page)).map(event => event.entity)).toEqual(['areaReport'])
})

/** The line a receipt offers about a work morning. */
const MORNING = 'Work morning'

/** Say it, and agree to what it says about the morning. */
async function cover(page: Page, words: string): Promise<void> {
  const receipt = await understood(await say(page, words))
  await receipt.offer(MORNING).click()
  await expect(receipt.undo(MORNING)).toBeVisible()
  await done(page)
}

/** The parts of the morning on record, each as often as it was written. */
async function covered(page: Page): Promise<string[]> {
  const reports = (await queuedEvents(page)).filter(event => event.entity === 'areaReport' && event.type === 'upsert')
  return reports.flatMap(event => (event.fields?.morningPart === 'all' ? MORNING_PARTS.map(part => part.id) : [String(event.fields?.morningPart)])).sort()
}

const EVERY_PART = MORNING_PARTS.map(part => part.id).sort()

withService.fixme('one note that covers all three parts releases the morning, with one tap and once', waits, async ({ page, wire, service }) => {
  service.when(COVERED, { morning: EVERY_PART })
  await seed(page, wire, { ...workingMorning(), meta: service.switchedOn })
  const receipt = await understood(await say(page, COVERED))
  // One sentence is one line, and not a list of three to work through.
  await expect(receipt.offers).toHaveCount(1)
  await expect(receipt.line(MORNING)).toContainText(/all of it/i)
  expect(await covered(page), 'heard is not agreed').toEqual([])
  await receipt.offer(MORNING).click()
  await expect(receipt.undo(MORNING)).toBeVisible()
  await done(page)

  const { heading, pill, now } = await sceneReady(page)
  await expect(heading).toContainText('Open until 18:30')
  await expect(pill).toHaveAccessibleName(/^18:30 Late call, /)
  expect(await now.innerText()).not.toMatch(FILLER)
  expect(await covered(page), 'each part once').toEqual(EVERY_PART)
  // Planning the day is its own thing, and nobody mentioned it.
  expect((await queuedEvents(page)).filter(event => event.fields?.goalId === PLAN.id)).toEqual([])
  expect(service.timesAsked()).toBe(1)
})

withService.fixme('closing the sheet on it covers nothing, and taking it back puts the morning back', waits, async ({ page, wire, service }) => {
  service.when(COVERED, { morning: ['all'] })
  await seed(page, wire, { ...workingMorning(), meta: service.switchedOn })
  await understood(await say(page, COVERED))
  await done(page)
  const { heading } = await sceneReady(page)
  await expect(heading).not.toContainText('Open until 18:30')
  expect(await covered(page)).toEqual([])

  const receipt = await understood(await say(page, COVERED))
  await receipt.offer(MORNING).click()
  await receipt.undo(MORNING).click()
  await expect(receipt.offer(MORNING)).toBeVisible()
  await done(page)
  await expect(heading).not.toContainText('Open until 18:30')
})

withService.fixme('working on after it is covered brightens nothing and asks for nothing', waits, async ({ page, wire, service }) => {
  service.when(COVERED, { morning: EVERY_PART }).when(STILL_AT_IT, {})
  await seed(page, wire, { ...workingMorning(), meta: service.switchedOn })
  await cover(page, COVERED)
  await page.clock.runFor(4_000)
  const before = await drawn(page, 'Work')

  mirrorWritten(wire, oneLateCall(sgt(TODAY, '16:30')))
  await wakeAt(page, sgt(TODAY, '16:30'))
  const receipt = await understood(await say(page, STILL_AT_IT))
  await expect(receipt.offers).toHaveCount(0)
  await done(page)
  await page.clock.runFor(4_000)
  expect(await drawn(page, 'Work')).toEqual(before)
  const { heading, pill } = await sceneReady(page)
  await expect(heading).toContainText('Open until 18:30')
  await expect(pill).toHaveAccessibleName(/^18:30 Late call, /)
})

withService.fixme('two parts of three leave one, and past the cutoff even that is not asked for', waits, async ({ page, wire, service }) => {
  const TWO_OF_THREE = 'Replies and the team are sorted'
  service.when(TWO_OF_THREE, { morning: ['replies', 'team'] })
  await seed(page, wire, { ...workingMorning(), meta: service.switchedOn })
  await cover(page, TWO_OF_THREE)
  const { heading, now } = await sceneReady(page)
  await expect(heading).toContainText('One real piece of work')
  await expect(heading).not.toContainText('Replies that matter')
  await wakeAt(page, sgt(TODAY, '12:01'))
  await expect(heading).toContainText('Open until 18:30')
  for (const part of MORNING_PARTS) await expect(now.getByText(part.label)).toHaveCount(0)
  await launch(page, '/#view=direction')
  await expect((await directionReady(page)).section('Work morning').getByRole('button', { name: 'The whole morning' })).toHaveCount(0)
})
