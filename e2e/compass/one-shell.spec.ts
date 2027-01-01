/**
 * Row 9. Every way through the app, on one set of paper.
 *
 * Five places and nothing else: Now, Direction, Pulse, Read, Year. From each of
 * them the same dock, in the same order, is the way to the others. A date in
 * Year opens that day. A light opens its month. Pulse opens the same sheet as
 * the lake's microphone, and its history from there. Settings is found and is
 * not in the way. An old address goes to what it named, and Back undoes one
 * step, putting focus where it was.
 *
 * Proves: what is on each screen, by role and name; that old records are still
 * reached by the new ways; that no screen of the old app is.
 * Does not prove: the swipe that goes Back on a phone, or how any of it feels.
 */

import type { Page } from '@playwright/test'

import { A_LONG_TIME_AGO, SWIM, fictionalOwner } from '../fixtures/compass'
import { openLight } from '../support/habits'
import { scene, sceneReady, settled } from '../support/scene'
import { launch, queuedEvents, seed } from '../support/seed'
import { expect, test } from '../support/test'

const waits = { annotation: { type: 'waits for', description: 'shell, phase 2: the screens themselves, now that the dock is under all of them' } }

const PLACES = ['Now', 'Direction', 'Pulse', 'Read', 'Year'] as const

/** What the old app said about itself, on any screen. None of it has a place on any of these. */
export const GHOSTS: readonly { what: string; words: RegExp }[] = [
  { what: 'a grade for the year', words: /\bconsistency\b/i },
  { what: 'perfect days', words: /\bperfect days?\b/i },
  { what: 'a streak for the whole app', words: /\b(current|longest) streak\b/i },
  { what: 'every day that has gone by as a denominator', words: /\bactive days\b/i },
  { what: 'a count out of every habit', words: /\b\d+\/\d+ habits?\b|\bhabits completed\b/i },
  { what: 'nought out of nought', words: /\b0\/0\b/ },
  { what: 'notes out of seven', words: /\bnotes \d\/7\b|\bdays with notes\b/i },
  { what: 'a countdown', words: /\bdays left this year\b/i },
  { what: 'a quotation', words: /— Naval\b/ },
  { what: 'an offer of insight', words: /\bai insight\b|\bwant better insights\b/i },
  { what: 'a personality to choose', words: /\b(stoic|supportive coach|thoughtful friend)\b/i },
  { what: 'the built-in ten', words: /\b(Smoke-free|No salt|No bread|No sugar|Slept 7\+|Shipped)\b/ },
  { what: 'a two-minute timer', words: /\[2 min\]|\bjust 2 min\b/i },
  { what: 'a prompt to reflect', words: /what's on your mind/i },
]

async function noGhosts(page: Page, where: string): Promise<void> {
  const said = await page.evaluate(() =>
    [document.body.innerText, ...[...document.querySelectorAll<HTMLInputElement>('[placeholder]')].map(box => box.placeholder)].join('\n')
  )
  for (const { what, words } of GHOSTS) expect.soft(said, `${where}: ${what}`).not.toMatch(words)
}

/** The one way around, on whatever screen is showing. */
const dock = (page: Page) => page.getByRole('navigation', { name: 'Meridian' })

async function onOneShell(page: Page, where: string): Promise<void> {
  const names = await dock(page).getByRole('button').evaluateAll(buttons =>
    buttons.map(button => (button.getAttribute('aria-label') ?? (button as HTMLElement).innerText).trim())
  )
  expect(names.map(name => name.split(/[, ]/)[0]), `${where} has the five, in order`).toEqual([...PLACES])
  await expect(page.getByRole('navigation'), `${where} has one way around, not two`).toHaveCount(1)
  for (const old of ['tower', 'habits']) await expect(page.getByRole('button', { name: old, exact: true }), `${where} has no ${old}`).toHaveCount(0)
}

/** Every screen there is, by its address. */
const SCREENS = [
  ['/#view=direction', 'Direction'],
  ['/#view=pulse', 'Pulse history'],
  ['/#/read/tape', 'Read'],
  ['/#view=year', 'Year'],
  ['/#view=settings', 'Settings'],
  ['/#view=habits', 'Older records'],
] as const

test('one dock, the same five, under every screen', async ({ page, wire }) => {
  await seed(page, wire, fictionalOwner())
  for (const [route, where] of SCREENS) {
    await launch(page, route)
    await onOneShell(page, where)
  }
})

test('the same dock is under every screen, and the old rail is under none', waits, async ({ page, wire }) => {
  await seed(page, wire, fictionalOwner())
  await sceneReady(page)
  for (const [route, where] of SCREENS) {
    await launch(page, route)
    await onOneShell(page, where)
    await noGhosts(page, where)
  }
  await launch(page)
  const { pill } = await sceneReady(page)
  await noGhosts(page, 'the lake')
  await pill.click()
  await settled(page, 'open')
  await onOneShell(page, 'the journal')
  await noGhosts(page, 'the journal')
})

test(
  'Year, a date, that day, and back to the same date',
  { annotation: { type: 'waits for', description: 'the shell worker: Year as intentions and months, and a sheet for one day' } },
  async ({ page, wire }) => {
    await seed(page, wire, fictionalOwner(), '/#view=year&date=2026-11-24&year=2026')
    const cell = page.getByRole('button', { name: /\b24 November\b/ })
    await cell.click()
    const day = page.getByRole('dialog', { name: /24 Nov/ })
    await expect(day).toBeVisible()
    // Seven weeks old, and everything that was written down that day is there, called what it was called.
    await expect(day).toContainText(A_LONG_TIME_AGO.note)
    await expect(day).toContainText('Ten pages')
    await expect(day, 'a tick whose habit was never stored still has its name').toContainText('Read')
    // Neutral: no list to tick, and nothing said about what is not there.
    await expect(day.getByRole('checkbox')).toHaveCount(0)
    await noGhosts(page, 'one day of the year')
    await page.goBack()
    await expect(day).toHaveCount(0)
    await expect(cell).toBeFocused()
    expect(await queuedEvents(page), 'looking back writes nothing').toEqual([])
  }
)

test(
  'a light, its month, and back, one step at a time',
  { annotation: { type: 'waits for', description: 'the lights worker: a habit’s month as a layer over its light' } },
  async ({ page, wire, baseURL }) => {
    await seed(page, wire, fictionalOwner())
    const { light, sheet } = await sceneReady(page)
    const steps = await page.evaluate(() => history.length)
    const health = await openLight(page, 'Health')
    const month = await health.month(SWIM.name)
    expect((await page.evaluate(() => history.length)) - steps, 'one step each').toBe(2)
    await expect(page).toHaveURL(`${baseURL}/`)
    await page.goBack()
    await expect(month.sheet).toHaveCount(0)
    await expect(health.sheet).toBeVisible()
    await expect(health.row(SWIM.name).name).toBeFocused()
    await page.goBack()
    await expect(sheet).toHaveCount(0)
    await expect(light('Health')).toBeFocused()
  }
)

test(
  'Pulse from the dock is the lake’s own sheet, and its history is one tap further',
  { annotation: { type: 'waits for', description: 'shell and pulse: one capture sheet, and the history on matching paper' } },
  async ({ page, wire }) => {
    await seed(page, wire, fictionalOwner(), '/#view=year')
    await dock(page).getByRole('button', { name: /^pulse/i }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('textbox', { name: 'The note' })).toBeVisible()
    await sheet.getByRole('button', { name: /history/i }).click()
    await expect(page.getByText('fixed the squeaky gate')).toBeVisible()
    await onOneShell(page, 'Pulse history')
    // Another day, chosen and not stepped to one at a time.
    await page.getByLabel('select date').fill('2027-01-09')
    await expect(page.getByText('varnished the second kite spar')).toBeVisible()
    await expect(page.getByText('fixed the squeaky gate')).toHaveCount(0)
  }
)

test(
  'an old address goes to what it named, with its date, and a citation is never sent anywhere else',
  waits,
  async ({ page, wire, baseURL }) => {
    await seed(page, wire, fictionalOwner())
    // Read is exactly where it was, to the letter.
    for (const route of ['/#/read/canon/a-made-up-memo/4', '/#/read/raw/2026-12-24-a-made-up-entry']) {
      await launch(page, route)
      await expect(page).toHaveURL(`${baseURL}${route}`)
      await onOneShell(page, route)
    }
    // The checklist's dated address is that date, as a day and not as a checklist.
    await launch(page, '/#view=habits&date=2026-11-24&year=2026')
    const day = page.getByRole('dialog', { name: /24 November/ })
    await expect(day).toContainText(A_LONG_TIME_AGO.note)
    await noGhosts(page, 'an old address, Habits with a date')
    // What was in Tower is reached, and can be finished, without Tower.
    await launch(page, '/#view=tower')
    await expect(page.getByText('Kite permit form')).toBeVisible()
    await expect(page.getByText('Harbour map')).toBeVisible()
    await page.getByRole('button', { name: 'Older records' }).click()
    await expect(page.getByText('Varnish the little boat')).toBeVisible()
    await noGhosts(page, 'an old address, Tower')
  }
)

test('Settings holds the configuration, a failed backup is never hidden there, and there is a way back', waits, async ({ page, wire }) => {
  await seed(page, wire, { ...fictionalOwner(), tokens: { journal: true, mirror: true }, meta: { lastBackupError: 'http', lastBackupErrorKind: 'http' } })
  const { mark, now } = scene(page)
  await expect(now.getByRole('button', { name: 'Not everything is backed up' })).toBeVisible()
  await expect(mark).toBeVisible()
  for (const view of ['direction', 'year', 'pulse', 'settings']) {
    await launch(page, `/#view=${view}`)
    await expect(page.getByText(/backup failed|not everything is backed up/i).first(), `${view} says so too`).toBeVisible()
    await expect(page.getByRole('button', { name: /^retry$/i }).first(), `and ${view} can try again`).toBeVisible()
  }
  await noGhosts(page, 'Settings')
})
