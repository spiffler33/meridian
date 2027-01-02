/**
 * A settings file, brought in and handed out the way the owner does it: through
 * the sheet in Settings, read before it is applied.
 */

import { readFileSync } from 'node:fs'

import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { launch } from './seed'

export type Keep = 'This device only' | 'My journal, on all my devices'

/** Open the sheet, give it the file, and look at what it says it would do. */
export async function previewOf(page: Page, text: string, by: 'paste' | 'file' = 'paste'): Promise<Locator> {
  await launch(page, '/#view=settings')
  await page.getByRole('button', { name: 'Sync & backup', exact: true }).click()
  await page.getByRole('button', { name: 'Import settings' }).click()
  const sheet = page.getByRole('dialog', { name: 'Import settings' })
  if (by === 'file') {
    await sheet.locator('input[type="file"]').setInputFiles({ name: 'settings.json', mimeType: 'application/json', buffer: Buffer.from(text) })
  } else {
    await sheet.getByLabel('Or paste its text').fill(text)
    await sheet.getByRole('button', { name: 'Preview' }).click()
  }
  return sheet
}

/** Apply what is on the sheet. */
export async function applyIt(page: Page, sheet: Locator, keep: Keep): Promise<void> {
  await sheet.getByRole('radio', { name: keep }).check()
  await sheet.getByRole('button', { name: 'Apply' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText(/^Imported, /)).toBeVisible()
}

export async function bringIn(page: Page, text: string, keep: Keep, by: 'paste' | 'file' = 'paste'): Promise<void> {
  const sheet = await previewOf(page, text, by)
  await expect(sheet.getByRole('button', { name: 'Apply' })).toBeVisible()
  await applyIt(page, sheet, keep)
}

/** What Export hands the browser, read back. */
export async function exported(page: Page): Promise<Record<string, unknown> & { goals: Record<string, unknown>[] }> {
  await launch(page, '/#view=settings')
  await page.getByRole('button', { name: 'Sync & backup', exact: true }).click()
  const handed = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export settings' }).click()
  return JSON.parse(readFileSync(await (await handed).path(), 'utf8'))
}
