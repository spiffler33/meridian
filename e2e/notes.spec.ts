/**
 * A day's note is never written over by a page that has not shown it.
 *
 * Proves: three ways a note was lost on the old Habits page are closed at the
 * same addresses, now that they open the day's own sheet. Opening the day
 * straight from its address and touching nothing saved a blank over the note.
 * Opening a day older than a fortnight showed it empty, and one letter replaced
 * what it said. Going to another day carried one day's field to the next. What
 * is asked each time is what reached the outbox.
 */

import type { Page } from '@playwright/test'

import { sgt } from './support/instants'
import { FakeDevice } from './support/journal'
import { launch, queuedEvents, seed } from './support/seed'
import { expect, test } from './support/test'

const AT = sgt('2027-01-12', '14:15')

function notes() {
  const device = new FakeDevice()
    .dailyEntry(sgt('2026-12-03', '21:00'), '2026-12-03', { reflection: 'Forty days ago.' })
    .dailyEntry(sgt('2027-01-11', '21:00'), '2027-01-11', { reflection: 'The eleventh.' })
    .dailyEntry(sgt('2027-01-12', '09:00'), '2027-01-12', { reflection: 'The twelfth.' })
  return { name: 'notes', at: AT, events: device.events }
}

async function written(page: Page): Promise<string[]> {
  return (await queuedEvents(page))
    .filter((event) => event.entity === 'dailyEntry')
    .map((event) => `${String(event.fields?.date)} ${String(event.fields?.reflection)}`)
}

/** Well past the pause a save waits for. */
const settle = (page: Page) => page.waitForTimeout(1_500)

test('opening a day, and then another, writes nothing', async ({ page, wire }) => {
  await seed(page, wire, notes(), '/#view=habits&date=2027-01-12')
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByText('The twelfth.')).toBeVisible()
  await settle(page)
  expect(await written(page), 'opened and not touched').toEqual([])

  await sheet.getByRole('button', { name: 'Edit the note' }).click()
  await page.goBack()
  await expect(sheet).toHaveCount(0)
  await page.getByRole('button', { name: /11 January/ }).click()
  await expect(sheet.getByText('The eleventh.')).toBeVisible()
  await settle(page)
  expect(await written(page), 'and the day before it').toEqual([])
})

test('a day forty days back shows its note, and a letter is added to it', async ({ page, wire }) => {
  await seed(page, wire, notes())
  await launch(page, '/#view=habits&date=2026-12-03')
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByText('Forty days ago.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Edit the note' }).click()
  await page.keyboard.type('x')
  await settle(page)
  expect(await written(page)).toEqual(['2026-12-03 Forty days ago.x'])
})
