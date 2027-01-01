/**
 * The app as it was when the compass build began, screen by screen.
 *
 * Taken from the production build of commit 9cc68cd, which is the live app plus
 * a file of types. It can only be taken again there: most of what it opens is
 * what this build removes. One invented owner (`fictionalOwner`), a clock that
 * says Tuesday 12 January 2027, 14:15, and no network.
 */

import { A_LONG_TIME_AGO, fictionalOwner } from '../fixtures/compass'
import { fresh } from '../fixtures/scenarios'
import { directionReady } from '../support/direction'
import { sceneReady, settled } from '../support/scene'
import { launch, seed } from '../support/seed'
import { expect, test } from '../support/test'
import { camera } from './camera'

test('the lake, the journal, a light and why now', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  await seed(page, wire, fictionalOwner())
  const { pill, light, heading, sheet, pulse } = await sceneReady(page)
  await shoot(page, '01-lake-at-rest')

  await light('Health').click()
  await expect(sheet).toBeVisible()
  await shoot(page, '03-light-health')
  await sheet.getByRole('button', { name: '28 days' }).click()
  await sheet.getByRole('button', { name: 'Open Year' }).scrollIntoViewIfNeeded()
  await shoot(page, '04-light-health-28-days')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)

  await heading.getByRole('button').click()
  await shoot(page, '05-why-now')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)

  await pill.click()
  await settled(page, 'open')
  await shoot(page, '02-field-journal')
  await page.keyboard.press('Escape')
  await settled(page, 'folded')

  // Whatever is said, the same chips are offered: they were decided before it was.
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('I swam yesterday, walked today and might swim tomorrow')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
  await shoot(page, '06-pulse-saved')
})

test('Tower, under the old rail', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  await seed(page, wire, fictionalOwner(), '/#view=tower')
  await expect(page.getByText('Project sign-off')).toBeVisible()
  await shoot(page, '07-tower')
  await page.getByRole('button', { name: '[2 min]' }).click()
  await expect(page.getByText('just 2 min')).toBeVisible()
  await shoot(page, '08-tower-timer')
})

test('the Habits checklist', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  await seed(page, wire, fictionalOwner(), '/#view=habits')
  await expect(page.getByText('habits completed')).toBeVisible()
  await shoot(page, '09-habits')
  await page.getByRole('button', { name: 'Stretch', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Stats for Stretch' })).toBeVisible()
  await shoot(page, '11-habit-statistics')

  // Three ticks and a note are on record for this day. None of them is shown.
  await launch(page, `/#view=habits&date=${A_LONG_TIME_AGO.day}&year=2026`)
  await expect(page.getByText('24 November 2026')).toBeVisible()
  await shoot(page, '10-habits-a-day-seven-weeks-ago')
})

test('the Habits checklist on a device nobody has set up', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  await seed(page, wire, fresh(), '/#view=habits')
  await expect(page.getByText('habits completed')).toBeVisible()
  await shoot(page, '12-habits-on-a-fresh-install')
})

test('Year, and the week inside it', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  await seed(page, wire, fictionalOwner(), '/#view=year')
  await expect(page.getByText('perfect days')).toBeVisible()
  await shoot(page, '13-year')
  await shoot(page, '14-year-whole-page', { whole: true })
  await page.getByText('perfect days').scrollIntoViewIfNeeded()
  await shoot(page, '15-year-consistency')

  await page.keyboard.press('w')
  await expect(page.getByText('days with notes')).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))
  await shoot(page, '16-week')
  await shoot(page, '17-week-whole-page', { whole: true })
})

test('the insight panel and what it asks', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  const scenario = fictionalOwner()
  // A key on the device is what brings the panel out, and no stored context is what makes it ask for one.
  const events = scenario.events.filter(event => event.entity !== 'profile')
  await seed(page, wire, { ...scenario, events, meta: { claudeApiKey: 'synthetic-language-key' } }, '/#view=year')
  await page.keyboard.press('w')
  await page.getByRole('button', { name: 'generate' }).click()
  await expect(page.getByText('Want better insights?')).toBeVisible()
  await page.getByText('Want better insights?').scrollIntoViewIfNeeded()
  await shoot(page, '18-week-insight-prompt')
  expect(wire.calls('api.anthropic.com'), 'nothing was asked of anybody for a picture').toEqual([])
})

test('Direction and its More menu', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  await seed(page, wire, fictionalOwner(), '/#view=direction')
  const { section, open } = await directionReady(page)
  await shoot(page, '19-direction')
  await shoot(page, '20-direction-whole-page', { whole: true })
  await section('More').scrollIntoViewIfNeeded()
  await shoot(page, '21-direction-more')
  await page.evaluate(() => window.scrollTo(0, 0))
  const health = await open('Health')
  await health.scrollIntoViewIfNeeded()
  await shoot(page, '22-direction-health-open')
})

test('Direction on a device nobody has set up', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  await seed(page, wire, fresh(), '/#view=direction')
  await directionReady(page)
  await shoot(page, '23-direction-on-a-fresh-install', { whole: true })
})

test('Settings', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  await seed(page, wire, fictionalOwner(), '/#view=settings')
  await expect(page.getByRole('heading', { name: 'settings' })).toBeVisible()
  await shoot(page, '24-settings')
  await shoot(page, '25-settings-whole-page', { whole: true })
  await page.getByText('minimal, focused on leverage').scrollIntoViewIfNeeded()
  await shoot(page, '26-settings-tone')
})

test('Pulse history and Read', async ({ page, wire, browserName }) => {
  const shoot = camera('before', browserName)
  await seed(page, wire, fictionalOwner(), '/#view=pulse')
  await expect(page.getByText('fixed the squeaky gate')).toBeVisible()
  await shoot(page, '27-pulse-history')
  await launch(page, '/#/read/tape')
  await expect(page.getByRole('tab', { name: 'Tape' })).toBeVisible()
  await shoot(page, '28-read')
})
