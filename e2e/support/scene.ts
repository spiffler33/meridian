/**
 * Now, as somebody using it would name its parts.
 *
 * Everything is found by role and accessible name, so a spec that passes has
 * also shown that the control exists for a screen reader. Nothing here knows a
 * class name.
 *
 * One correction to Playwright, and it matters: its role queries do not know
 * about `inert`, and will find — even click through to — a control inside a
 * part of the page that is switched off. Now keeps both of its positions
 * mounted and switches one off, so every locator below is limited to what is
 * live. `offstage` is for asking about the other one.
 */

import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { facesSettled } from './assets'

export type AreaLabel = 'Health' | 'Work' | 'Family' | 'Build' | 'Self'
export const AREA_LABELS: readonly AreaLabel[] = ['Health', 'Work', 'Family', 'Build', 'Self']

/** Only what is not inside an inert part of the page. */
export function live(page: Page, locator: Locator): Locator {
  return locator.and(page.locator(':not([inert]):not([inert] *)'))
}

export interface Scene {
  now: Locator
  mark: Locator
  /** The direction, in whichever position is showing. */
  heading: Locator
  /** The tag over the truck. */
  today: Locator
  /** The tag over the cabin. */
  cabin: Locator
  /** The next anchor. */
  pill: Locator
  /** The microphone on the lake, or the one on the paper's dock. */
  pulse: Locator
  lights: Locator
  light: (label: AreaLabel) => Locator
  journal: Locator
  /** The header that folds the paper back down. */
  fold: Locator
  rows: Locator
  markDone: (title: string) => Locator
  undo: Locator
  dock: (label: 'Now' | 'Direction' | 'Read' | 'Year') => Locator
  sheet: Locator
}

export function scene(page: Page): Scene {
  const now = page.getByRole('main', { name: 'Now' })
  const journal = live(page, now.getByRole('region', { name: 'Field Journal' }))
  const button = (name: string | RegExp, within: Locator = now) =>
    live(page, within.getByRole('button', { name, exact: typeof name === 'string' }))
  const five = now.getByRole('group', { name: 'The five lights' })
  return {
    now,
    mark: button(/^meridian\b.*direction$/i),
    heading: live(page, now.getByRole('heading', { level: 1 })),
    today: button('Today, open Field Journal'),
    cabin: button('Read at the cabin'),
    pill: button(/Expand Field Journal$/),
    pulse: button(/^pulse\b/i),
    lights: live(page, five.getByRole('button')),
    light: label => button(new RegExp(`^${label}\\b`), five),
    journal,
    fold: button(/Collapse Field Journal/),
    rows: live(page, journal.getByRole('listitem')),
    markDone: title => button(`Mark ${title} done`, journal),
    undo: button(/^undo\b/i, journal),
    dock: label => button(label, journal.getByRole('navigation')),
    sheet: page.getByRole('dialog'),
  }
}

/** The lake is up, the first projection has landed, and its type has loaded. */
export async function sceneReady(page: Page): Promise<Scene> {
  const parts = scene(page)
  await expect(parts.now).toBeVisible()
  await expect(parts.heading).toBeVisible()
  await facesSettled(page)
  return parts
}

/** The scene has come to rest with the journal open, or folded. */
export async function settled(page: Page, position: 'open' | 'folded'): Promise<void> {
  const paper = page.getByRole('region', { name: 'Field Journal' })
  const height = page.viewportSize()?.height ?? 0
  await expect
    .poll(
      async () => {
        const box = await paper.boundingBox()
        if (box === null) return 'missing'
        const inert = await paper.evaluate(node => node.hasAttribute('inert'))
        if (inert) return box.y >= height ? 'folded' : 'moving'
        return box.y + box.height <= height + 1 ? 'open' : 'moving'
      },
      { message: `the journal is ${position}` }
    )
    .toBe(position)
}
