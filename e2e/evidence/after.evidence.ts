/**
 * The app after this build, beside `before.evidence.ts`.
 *
 * The same invented owner, the same clock (Tuesday 12 January 2027, 14:15) and
 * the same size of screen. A picture with a number that the earlier album has
 * shows the same place. What a note "meant" is scripted: nothing read it.
 */

import { STRETCH, SWIM, TODAY, WALK, YESTERDAY, fictionalOwner, swimmingAndWalking } from '../fixtures/compass'
import { openLight, rippling } from '../support/habits'
import { done, say, understood } from '../support/notes'
import { withService } from '../support/reading'
import { sceneReady, settled } from '../support/scene'
import { seed } from '../support/seed'
import { expect, test } from '../support/test'
import { camera } from './camera'

test('the lake, a light, a check, its month, and the same in the journal', async ({ page, wire, browserName }) => {
  const shoot = camera('after', browserName)
  await seed(page, wire, fictionalOwner())
  const { pill } = await sceneReady(page)
  await shoot(page, '01-lake-at-rest')

  let health = await openLight(page, 'Health')
  await shoot(page, '03-light-health')
  await health.check(SWIM.name)
  await shoot(page, '03a-light-health-swim-checked')
  const swim = await health.month(SWIM.name)
  await shoot(page, '03b-swim-its-month')
  await swim.back()
  const stretch = await health.month(STRETCH.name)
  await stretch.sheet.getByRole('button', { name: /^back to /i }).click()
  await shoot(page, '03c-stretch-december')
  await stretch.back()
  // Closed with a finger, as it would be, and caught while the ring is out.
  await health.sheet.getByRole('button', { name: /close/i }).tap()
  await expect.poll(() => rippling(page, 'Health'), { intervals: [20, 40, 80] }).toBe(true)
  await shoot(page, '01a-lake-answering')

  await pill.click()
  const { journal } = await sceneReady(page)
  await settled(page, 'open')
  await shoot(page, '02-field-journal')
  await journal.getByRole('button', { name: /today.s habits/i }).click()
  await page.waitForTimeout(600)
  await shoot(page, '02a-field-journal-todays-habits')
  await page.keyboard.press('Escape')
  await settled(page, 'folded')

  health = await openLight(page, 'Health')
  await health.undo(SWIM.name)
  await shoot(page, '03d-light-health-taken-back')
})

withService('a note, and what was understood in it', async ({ page, wire, service, browserName }) => {
  const shoot = camera('after', browserName)
  const WORDS = 'I swam yesterday, walked today and might swim tomorrow'
  service.when(WORDS, {
    stated: [
      { goalId: SWIM.id, days: [YESTERDAY], wording: 'swam yesterday' },
      { goalId: WALK.id, days: [TODAY], wording: 'walked today' },
    ],
    intended: [{ goalId: SWIM.id, day: '2027-01-13', wording: 'might swim tomorrow' }],
  })
  await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
  await understood(await say(page, WORDS))
  await shoot(page, '06-pulse-saved')
  await done(page)
  await openLight(page, 'Health')
  await shoot(page, '06a-light-health-from-a-note')
})
