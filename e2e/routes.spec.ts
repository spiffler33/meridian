/**
 * Addresses, keys, and the way back.
 *
 * Proves: a plain launch is Now, every address that worked before still opens
 * what it named on the day it named, the one navigation goes to five places and
 * is on every page, the shortcuts work and stay out of a text field, and Back
 * and Forward retrace the visit and then let go of it.
 * Does not prove: the swipe-back gesture, or the installed app's lack of any
 * Back button at all. Both need the phone.
 */

import type { Page } from '@playwright/test'

import { sgt } from './support/instants'
import { appReady, launch, startClock } from './support/seed'
import { expect, test } from './support/test'

const AT = sgt('2027-01-12', '14:15')
const TODAY = '2027-01-12'

type View = 'now' | 'direction' | 'tower' | 'pulse' | 'habits' | 'year' | 'read' | 'settings'

/** What each page calls itself, and which of the five destinations it is, if any. */
const PAGES: Record<View, { name: string; here?: string }> = {
  now: { name: 'Now' },
  direction: { name: 'Direction', here: 'Direction' },
  read: { name: 'Read', here: 'Read' },
  year: { name: 'Year', here: 'Year' },
  settings: { name: 'Settings' },
  pulse: { name: 'Pulse history' },
  tower: { name: 'Older records / Tower' },
  habits: { name: 'Older records / Habits' },
}

const destinations = (page: Page) => page.getByRole('navigation', { name: 'Meridian' })

/**
 * Which view is showing, by what a screen reader would be told: the name of the
 * page, and the one destination marked as here. This asked the old six-item rail
 * which of its tabs was current. There is no rail, and on a page none of the
 * five leads to, none of them may claim to be it.
 */
async function expectView(page: Page, view: View): Promise<void> {
  const { name, here } = PAGES[view]
  await expect(page.getByRole('main', { name, exact: true })).toBeVisible()
  // The lake draws its own frame, and at rest offers no navigation.
  if (view === 'now') return
  await expect(destinations(page).getByRole('button')).toHaveText(['Now', 'Direction', '', 'Read', 'Year'])
  await expect(destinations(page).locator('[aria-current="page"]')).toHaveText(here === undefined ? [] : [here])
}

test.beforeEach(async ({ page }) => {
  await startClock(page, AT)
})

test('a plain launch lands on Now, at a clean address', async ({ page, baseURL }) => {
  await launch(page)
  await expectView(page, 'now')
  await expect(page).toHaveURL(`${baseURL}/`)
})

for (const view of ['tower', 'pulse', 'habits', 'year', 'settings', 'direction', 'now'] as const) {
  test(`#view=${view} opens ${view}`, async ({ page }) => {
    await launch(page, `/#view=${view}`)
    await expectView(page, view)
  })
}

test('an address nobody recognises opens Now', async ({ page }) => {
  await launch(page, '/#view=attic')
  await expectView(page, 'now')
})

test('a dated address keeps its date', async ({ page }) => {
  await launch(page, '/#view=habits&date=2027-01-05&year=2027')
  await expectView(page, 'habits')
  await expect(page.getByText('5 January 2027')).toBeVisible()
})

test('addresses from before the app was rearranged open the same day', async ({ page }) => {
  await launch(page, '/#view=today&date=2026-12-24&year=2026')
  await expectView(page, 'habits')
  await expect(page.getByText('24 December 2026')).toBeVisible()
  await launch(page, '/#view=week&date=2026-12-24&year=2026')
  await expectView(page, 'year')
})

test('the five destinations, and the page that hangs off one of them', async ({ page }) => {
  await launch(page, '/#view=settings')
  const go = (name: string) => destinations(page).getByRole('button', { name, exact: true }).click()
  await go('Year')
  await expectView(page, 'year')
  await go('Read')
  await expectView(page, 'read')
  await go('Direction')
  await expectView(page, 'direction')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expectView(page, 'settings')
  await page.getByRole('button', { name: 'Back to Direction' }).click()
  await expectView(page, 'direction')

  // Pulse is a sheet over the page and not a page. Its history is a link in it.
  await go('Pulse, capture a note')
  const sheet = page.getByRole('dialog')
  await expect(sheet).toBeVisible()
  await page.goBack()
  await expect(sheet).toHaveCount(0)
  await expectView(page, 'direction')
  await go('Pulse, capture a note')
  await sheet.getByRole('button', { name: 'Pulse history' }).click()
  await expectView(page, 'pulse')

  await go('Now')
  await expectView(page, 'now')
})

test('Read opens on the surface its address names', async ({ page }) => {
  await launch(page, '/#/read/tape')
  await expectView(page, 'read')
  await expect(page.getByRole('tab', { name: 'Tape' })).toHaveAttribute('aria-selected', 'true')
  await launch(page, '/#/read/essay')
  await expect(page.getByRole('tab', { name: 'Essays' })).toHaveAttribute('aria-selected', 'true')
})

test('a deep citation route opens where it points, and keeps its address', async ({ page, baseURL }) => {
  await launch(page, '/#/read/canon/a-made-up-memo/4')
  await expectView(page, 'read')
  await expect(page.getByRole('tab', { name: 'Canon' })).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(`${baseURL}/#/read/canon/a-made-up-memo/4`)

  // `raw` is the reader citations land on. It has no tab of its own.
  await launch(page, '/#/read/raw/2026-12-24-a-made-up-entry')
  await expectView(page, 'read')
  await expect(page).toHaveURL(`${baseURL}/#/read/raw/2026-12-24-a-made-up-entry`)
})

test('a letter for each destination, and none for the older records', async ({ page }) => {
  await launch(page)
  const walk: [string, View][] = [
    ['y', 'year'],
    ['r', 'read'],
    ['s', 'settings'],
    ['d', 'direction'],
    ['n', 'now'],
  ]
  for (const [key, view] of walk) {
    await page.keyboard.press(key)
    await expectView(page, view)
  }

  // They opened Tower and Habits, which are on no menu now.
  await page.keyboard.press('t')
  await page.keyboard.press('h')
  await expectView(page, 'now')

  // Capture, where the owner is, with the keyboard inside it and no p typed.
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog').locator(':focus')).toHaveCount(1)
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'The note' })).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('w')
  await expectView(page, 'year')
  await expect(page.getByRole('button', { name: /this week/i })).toHaveAttribute('aria-expanded', 'true')

  await page.keyboard.press('0')
  await expectView(page, 'now')
})

test('the arrows step a day, and 0 comes back to today', async ({ page }) => {
  await launch(page, '/#view=habits')
  await expect(page.getByText('12 January 2027')).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByText('11 January 2027')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByText('13 January 2027')).toBeVisible()
  await page.keyboard.press('0')
  await expectView(page, 'now')
  await page.evaluate(() => {
    location.hash = '#view=habits'
  })
  await expect(page.getByText('12 January 2027')).toBeVisible()
})

test('no shortcut fires from inside a text field', async ({ page }) => {
  await launch(page, '/#view=tower')
  const box = page.getByPlaceholder('what needs doing?')
  await box.click()
  await page.keyboard.type('nd typhrws 0')
  await expect(box).toHaveValue('nd typhrws 0')
  await expectView(page, 'tower')

  // And with a modifier held they belong to the browser.
  await box.blur()
  await page.keyboard.press('Control+y')
  await expectView(page, 'tower')
  await page.keyboard.press('y')
  await expectView(page, 'year')
})

test('Back and Forward retrace the visit, then leave the app', async ({ page, baseURL }) => {
  // The page before the app, so that leaving it is something that can be seen.
  await page.goto('/boot.js')
  await page.goto('/')
  await appReady(page)
  await expectView(page, 'now')
  const start = await page.evaluate(() => history.length)

  const visit: [string, View][] = [
    ['d', 'direction'],
    ['r', 'read'],
    ['n', 'now'],
    ['y', 'year'],
  ]
  for (const [key, view] of visit) {
    await page.keyboard.press(key)
    await expectView(page, view)
  }
  expect(await page.evaluate(() => history.length), 'one entry for each step').toBe(start + visit.length)

  for (const view of ['now', 'read', 'direction', 'now'] as const) {
    await page.goBack()
    await expectView(page, view)
  }
  for (const view of ['direction', 'read', 'now', 'year'] as const) {
    await page.goForward()
    await expectView(page, view)
  }
  expect(await page.evaluate(() => history.length), 'walking adds nothing').toBe(start + visit.length)

  for (const view of ['now', 'read', 'direction', 'now'] as const) {
    await page.goBack()
    await expectView(page, view)
  }
  await page.goBack()
  await expect(page).toHaveURL(`${baseURL}/boot.js`)
})

test('Back from an address the app was opened at leaves the app', async ({ page, baseURL }) => {
  await page.goto('/boot.js')
  await page.goto(`/#view=tower&date=${TODAY}&year=2027`)
  await appReady(page)
  await expectView(page, 'tower')
  await page.goBack()
  await expect(page).toHaveURL(`${baseURL}/boot.js`)
})
