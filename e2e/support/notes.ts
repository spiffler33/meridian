/**
 * Notes, the way the owner makes them: said or typed into the one capture
 * sheet, and put right later in the history.
 *
 * What is SAID here is typed, or comes from a recogniser that the test wrote.
 * Nobody has spoken, and a spec that matters says so.
 */

import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { literally } from './habits'
import { sceneReady } from './scene'
import type { JournalEvent } from './journal'
import { queuedEvents } from './seed'
import type { QueuedEvent } from './seed'
import type { Wire } from './wire'

/** Open the capture sheet from the lake, put these words in it, and save. Resolves once the note is on the device. */
export async function say(page: Page, words: string): Promise<Locator> {
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill(words)
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
  return sheet
}

/**
 * What the sheet says it understood, under the note it has just saved.
 *
 * What each control is called is decided here and nowhere else, like the circles
 * in `support/habits`.
 */
export interface Receipt {
  region: Locator
  /** The one sentence about how the reading went. */
  status: Locator
  /** One line that did something or could, by what it is about. Not the remarks under them. */
  line: (about: string) => Locator
  /** Takes back what one line did. */
  undo: (about: string) => Locator
  /** Does what one line only offers. */
  offer: (about: string) => Locator
  /** Everything that would do something if it were pressed. */
  offers: Locator
  /** What it could not tell, with the answers there are: which habit, or which of the things still open. */
  question: Locator
  /** What the sheet used to show whatever had been said. */
  byHand: Locator
}

const OFFERS = 'Check off|Record|Mark covered|Add'

export function receiptOf(sheet: Locator): Receipt {
  const region = sheet.getByRole('region', { name: 'What was understood' })
  const called = (control: string, about: string) => ({ name: new RegExp(`^(${control}) ${literally(about)}, `) })
  return {
    region,
    status: region.getByRole('status'),
    line: about => region.getByRole('listitem').filter({ has: sheet.page().getByRole('button', called(`Undo|${OFFERS}`, about)) }),
    undo: about => region.getByRole('button', called('Undo', about)),
    offer: about => region.getByRole('button', called(OFFERS, about)),
    offers: region.getByRole('button', { name: new RegExp(`^(${OFFERS}) `) }),
    question: region.getByRole('group'),
    byHand: sheet.getByRole('button', { name: 'Choose by hand' }),
  }
}

/** Wait for the note to have been read, whatever was made of it. */
export async function understood(sheet: Locator): Promise<Receipt> {
  const receipt = receiptOf(sheet)
  await expect(receipt.status).toHaveText(/^Read by your own service\. /)
  return receipt
}

/** Put the sheet away. */
export async function done(page: Page): Promise<void> {
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(sheet).toHaveCount(0)
}

/** In the history, give one note other words. */
export async function putRight(page: Page, from: string, to: string): Promise<void> {
  const line = page.getByRole('listitem').filter({ hasText: from })
  await line.getByRole('button', { name: /^(actions|edit|correct)\b/i }).first().click()
  const correct = line.getByRole('button', { name: 'correct' })
  if ((await correct.count()) > 0) await correct.click()
  const editor = page.getByRole('textbox', { name: /^correct\b/i })
  await editor.fill(to)
  await editor.press('Enter')
  await expect(page.getByText(to, { exact: true })).toBeVisible()
  await expect(page.getByText(from, { exact: true })).toHaveCount(0)
}

// ============================================================================
// What is stored about goals, whoever said it
// ============================================================================

/** One goal on one day, as the device will back it up: the last thing written under each identity that still stands. */
export interface StandingFact {
  id: string
  goalId: string
  day: string
  state: string
  source: string
}

/**
 * Fold what is queued the way the journal is folded, far enough to say which
 * assertions still stand.
 *
 * Two things are kept beside them and are not assertions: that a note has been
 * read, which names no goal, and one the owner has said is wrong, which stays
 * on file marked as withdrawn so that hearing it again does not bring it back.
 */
export function standing(events: readonly QueuedEvent[]): StandingFact[] {
  const facts = new Map<string, Record<string, unknown>>()
  for (const event of events) {
    if (event.entity !== 'observation') continue
    if (event.type === 'delete') facts.delete(event.entityId)
    else facts.set(event.entityId, { ...facts.get(event.entityId), ...event.fields })
  }
  return [...facts]
    .filter(([, fields]) => typeof fields.goalId === 'string' && fields.withdrawn !== true)
    .map(([id, fields]) => ({
      id,
      goalId: String(fields.goalId),
      day: String(fields.day),
      state: String(fields.state),
      source: String(fields.source),
    }))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
}

/** The same, asked of the device. */
export async function standingOn(page: Page): Promise<StandingFact[]> {
  return standing(await queuedEvents(page))
}

/**
 * The same where a backup is running: what has gone up, and what has not yet.
 * Folded together in the journal's own order, each event once.
 */
export async function standingAnywhere(page: Page, wire: Wire): Promise<StandingFact[]> {
  const queued = await queuedEvents(page)
  const all = new Map([...wire.github.events(), ...queued].map(event => [event.id, event as JournalEvent]))
  const inOrder = [...all.values()].sort(
    (a, b) => a.ts - b.ts || (a.device < b.device ? -1 : a.device > b.device ? 1 : 0) || a.seq - b.seq || (a.id < b.id ? -1 : 1)
  )
  return standing(inOrder as readonly QueuedEvent[])
}
