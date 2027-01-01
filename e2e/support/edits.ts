/**
 * The smallest edit there is: one line, typed into the app and sent.
 *
 * Backup, offline use and the reload onto a new build are all tested by making
 * an edit and following it. None of them cares which. It is a commitment, typed
 * on the page at Tower's old address. Which box the line goes into, and how
 * it is found again, is written here and nowhere else.
 */

import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { queuedEvents } from './seed'

/** The address the box is on. */
export const EDITING_AT = '/#view=tower'

/** A page with a box of its own and the backup line at its foot, for a test that reads that line. */
export const NOTING_AT = '/#view=pulse'

/** The box itself, on whichever of the two is open. Enter sends what is in it. */
export function editBox(page: Page): Locator {
  return page.getByLabel('Something to do').or(page.getByLabel('capture a pulse'))
}

/** Put the page down, as somebody does who has finished with it. The sheet the box is on goes too. */
export async function leaveTheBox(page: Page): Promise<void> {
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).first().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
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
  return page.getByRole('dialog', { name: 'Commitments' }).getByText(text)
}
