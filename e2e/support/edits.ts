/**
 * The smallest edit there is: one line, typed into the app and sent.
 *
 * Backup, offline use and the reload onto a new build are all tested by making
 * an edit and following it. None of them cares which. They used to type into
 * Tower, each in its own words, so retiring Tower would have taken the tests of
 * the journal's guarantees down with it. Which box the line goes into, and how
 * it is found again, is written here and nowhere else.
 */

import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { queuedEvents } from './seed'

/** The address the box is on. */
export const EDITING_AT = '/#view=tower'

/** The box itself. Enter sends what is in it. */
export function editBox(page: Page): Locator {
  return page.getByPlaceholder('what needs doing?')
}

/** Type a line, send it, and wait until it is durable rather than until it is drawn. */
export async function makeAnEdit(page: Page, text: string): Promise<void> {
  await editBox(page).fill(text)
  await editBox(page).press('Enter')
  await expect
    .poll(async () => (await queuedEvents(page)).some(event => event.fields?.text === text), { message: `${text} is queued` })
    .toBe(true)
}

/** The line as the app shows it, on the screen it was typed on. */
export function editShown(page: Page, text: string): Locator {
  return page.getByText(text)
}
