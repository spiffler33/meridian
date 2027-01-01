/**
 * A personalised Meridian, photographed.
 *
 * The profile is docs/meridian-2027/examples/settings-complete.example.json,
 * brought in through the screen it is brought in by. The weeks behind it are
 * invented (`fixtures/personal`), and what the note meant is scripted.
 */

import { TODAY } from '../fixtures/compass'
import { COMPLETE, HABITS, LIGHTS, aLifeWithHabits } from '../fixtures/personal'
import { directionReady } from '../support/direction'
import { openLight } from '../support/habits'
import { say, understood } from '../support/notes'
import { withService } from '../support/reading'
import { sceneReady, settled } from '../support/scene'
import type { AreaLabel } from '../support/scene'
import { launch, seed } from '../support/seed'
import { applyIt, previewOf } from '../support/settings'
import { expect } from '../support/test'
import { camera } from './camera'

const id = (name: string) => HABITS.find(habit => habit.name === name)!.id
const NOTE = 'Swam before work, three good hours at the bench and supper at the long table'

withService('a profile of one’s own, on every screen', async ({ page, wire, service, browserName }) => {
  withService.setTimeout(240_000)
  const shoot = camera('personal', browserName)
  service.when(NOTE, {
    stated: [
      { goalId: id('Swim'), days: [TODAY], wording: 'Swam before work' },
      { goalId: id('Bench'), days: [TODAY], amount: { value: 3, unit: 'hours', quality: 'stated', total: true }, wording: 'three good hours at the bench' },
      { goalId: id('Supper together'), days: [TODAY], wording: 'supper at the long table' },
    ],
  })
  await seed(page, wire, { ...aLifeWithHabits(), meta: service.switchedOn })
  const sheet = await previewOf(page, COMPLETE)
  await expect(sheet.getByText('17 goals in this file')).toBeVisible()
  await shoot(page, '01a-import-counted-and-where')
  await sheet.getByRole('radio', { name: 'This device only' }).check()
  await sheet.getByRole('heading', { name: 'Already in your journal' }).scrollIntoViewIfNeeded()
  await shoot(page, '01b-import-what-would-stay')
  await sheet.getByRole('radio', { name: 'My journal, on all my devices' }).check()
  await expect(sheet.getByRole('heading', { name: 'What would change' })).toBeVisible()
  await sheet.getByText('called Late suppers').scrollIntoViewIfNeeded()
  await shoot(page, '01-import-preview')
  await applyIt(page, sheet, 'My journal, on all my devices')
  await page.getByText(/^Imported, /).scrollIntoViewIfNeeded()
  await shoot(page, '01c-import-receipt')

  await launch(page)
  const { pill } = await sceneReady(page)
  await shoot(page, '02-lake')
  for (const [index, label] of Object.values(LIGHTS).entries()) {
    const opened = await openLight(page, label as AreaLabel)
    await shoot(page, `${String(index + 3).padStart(2, '0')}-light-${Object.keys(LIGHTS)[index]}`)
    await opened.sheet.getByRole('button', { name: 'Close', exact: true }).first().tap()
    await expect(opened.sheet).toHaveCount(0)
  }
  await pill.click()
  const { journal } = await sceneReady(page)
  await settled(page, 'open')
  await journal.getByRole('button', { name: /today.s habits/i }).click()
  await page.waitForTimeout(600)
  await shoot(page, '08-field-journal')

  await launch(page, '/#view=year')
  const intentions = page.getByRole('region', { name: 'Intentions' })
  await expect(intentions.getByRole('button', { name: /habits, Health$/ })).toBeVisible()
  await shoot(page, '09-year')
  await intentions.getByRole('button', { name: /habits, Health$/ }).click()
  await shoot(page, '10-year-one-area-open')
  await intentions.getByRole('button', { name: 'Stretch', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Stretch', exact: true }).getByRole('grid')).toBeVisible()
  await shoot(page, '11-one-habit-its-month')

  await launch(page, '/#view=direction')
  const { open } = await directionReady(page)
  const health = await open('Health')
  await shoot(page, '12-direction')
  await health.getByRole('button', { name: 'Edit Late suppers', exact: true }).click()
  const editor = page.getByRole('form', { name: /Late suppers/ })
  await expect(editor).toBeVisible()
  await editor.scrollIntoViewIfNeeded()
  await shoot(page, '13-editing-a-habit')

  await launch(page)
  await understood(await say(page, NOTE))
  await shoot(page, '14-pulse-receipt')
})
