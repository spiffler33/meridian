/**
 * Direction, as somebody using it would name its parts.
 *
 * Found by role and accessible name, like `scene.ts`, and for the same reason.
 * The actions here are the ones several specs need; each does what an owner
 * would do and nothing they could not.
 */

import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { facesSettled } from './assets'
import type { AreaLabel } from './scene'
import { launch } from './seed'

export interface ContextFields {
  name: string
  from?: string
  through?: string
  areas?: AreaLabel[]
  asks?: 'Protect this time' | 'Lean toward it' | 'Go easy on it'
}

export interface Direction {
  main: Locator
  /** The one headline: what the lake would say. */
  headline: Locator
  section: (title: string) => Locator
  /** The row that opens an area in place. Its name ends in the state of its light, in words. */
  area: (label: string) => Locator
  /** What an open area holds. One at a time, or name the one you mean by its label. */
  open: (label: string) => Promise<Locator>
  sheet: Locator
  addContext: (fields: ContextFields) => Promise<void>
}

export function direction(page: Page): Direction {
  const main = page.getByRole('main', { name: 'Direction' })
  const section = (title: string) => main.getByRole('region', { name: title, exact: true })
  const areas = section('Areas')
  const area = (label: string) => areas.getByRole('heading', { level: 3 }).getByRole('button', { name: new RegExp(`^${label}`) })
  return {
    main,
    headline: main.getByRole('heading', { level: 1 }),
    section,
    area,
    open: async label => {
      const row = area(label)
      if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
      const panel = await row.getAttribute('aria-controls')
      // React's ids carry colons and guillemets, so they are matched as text.
      return page.locator(`[id="${panel}"]`)
    },
    sheet: page.getByRole('dialog'),
    addContext: async fields => {
      const contexts = section('Contexts')
      await contexts.getByRole('button', { name: 'Add a context' }).click()
      const form = contexts.getByRole('form', { name: 'Add a context' })
      await form.getByRole('textbox', { name: 'Name', exact: true }).fill(fields.name)
      if (fields.from !== undefined) await form.getByLabel('From', { exact: true }).fill(fields.from)
      if (fields.through !== undefined) await form.getByLabel('Through', { exact: true }).fill(fields.through)
      for (const label of fields.areas ?? []) await form.getByRole('checkbox', { name: label }).check({ force: true })
      if (fields.asks !== undefined) await form.getByRole('radio', { name: fields.asks }).check({ force: true })
      await form.getByRole('button', { name: 'Save' }).click()
      await expect(form).toHaveCount(0)
    },
  }
}

/**
 * A section that was on Direction and is in Settings now (the work morning, the
 * settings file, the assistant): this goes there from wherever the page is,
 * and hands the section over.
 */
export async function inSettings(page: Page, title: string): Promise<Locator> {
  const settings = page.getByRole('main', { name: 'Settings' })
  if ((await settings.count()) === 0) await launch(page, '/#view=settings')
  const panel = title === 'Work morning' ? 'My day' : title === 'Settings file' ? 'Sync & backup' : 'Advanced'
  const sheet = page.getByRole('dialog', { name: panel, exact: true })
  if (!(await sheet.isVisible())) {
    const current = page.getByRole('dialog')
    if (await current.count()) {
      await current.getByRole('button', { name: 'Close', exact: true }).first().click()
      await expect(current).toHaveCount(0)
    }
    await settings.getByRole('button', { name: panel }).click()
  }
  const region = sheet.getByRole('region', { name: title, exact: true })
  await expect(region).toBeVisible()
  return region
}

/** The assistant's section, under Advanced. */
export const assistant = (page: Page): Promise<Locator> => inSettings(page, 'Assistant')

/** Direction is up, its first read has landed, and its type has loaded. */
export async function directionReady(page: Page): Promise<Direction> {
  const parts = direction(page)
  await expect(parts.headline).toBeVisible()
  await facesSettled(page)
  return parts
}
