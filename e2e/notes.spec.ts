/**
 * A day's note is never written over by a page that has not shown it.
 *
 * Proves: three ways a note was lost in the build before this one are closed.
 * Opening the day straight from its address, and touching nothing, saved a
 * blank over the note. Opening a day older than a fortnight showed it empty, and
 * one letter replaced what it said. Stepping to another day carried one day's
 * field to the next. What is asked each time is what reached the outbox.
 */

import type { Page } from '@playwright/test'

import { sgt } from './support/instants'
import { FakeDevice } from './support/journal'
import { queuedEvents, seed } from './support/seed'
import { expect, test } from './support/test'

const AT = sgt('2027-01-12', '14:15')

function notes() {
  const device = new FakeDevice()
    .dailyEntry(sgt('2026-12-03', '21:00'), '2026-12-03', { reflection: 'Forty days ago.' })
    .dailyEntry(sgt('2027-01-11', '21:00'), '2027-01-11', { reflection: 'The eleventh.' })
    .dailyEntry(sgt('2027-01-12', '09:00'), '2027-01-12', { reflection: 'The twelfth.' })
  return { name: 'notes', at: AT, events: device.events }
}

const field = (page: Page) => page.getByRole('textbox', { name: 'thoughts' })

async function written(page: Page): Promise<string[]> {
  return (await queuedEvents(page))
    .filter((event) => event.entity === 'dailyEntry')
    .map((event) => `${String(event.fields?.date)} ${String(event.fields?.reflection)}`)
}

/** Well past the pause a save waits for. */
const settle = (page: Page) => page.waitForTimeout(1_500)

test('opening a day and stepping to the next writes nothing', async ({ page, wire }) => {
  await seed(page, wire, notes(), '/#view=habits')
  await expect(field(page)).toHaveValue('The twelfth.')
  await settle(page)
  expect(await written(page), 'opened and not touched').toEqual([])

  await page.keyboard.press('ArrowLeft')
  await expect(field(page)).toHaveValue('The eleventh.')
  await settle(page)
  expect(await written(page), 'stepped a day back').toEqual([])
})

test('a day forty days back shows its note, and a letter is added to it', async ({ page, wire }) => {
  await seed(page, wire, notes(), '/#view=habits&date=2026-12-03')
  await expect(field(page)).toHaveValue('Forty days ago.')
  await field(page).press('End')
  await field(page).pressSequentially('x')
  await settle(page)
  expect(await written(page)).toEqual(['2026-12-03 Forty days ago.x'])
})
