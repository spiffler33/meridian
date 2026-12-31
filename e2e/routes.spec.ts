/**
 * Addresses, keys, and the way back.
 *
 * Proves: a plain launch is Now, every address that worked before still opens
 * what it named, the shortcuts work and stay out of a text field, and Back and
 * Forward retrace the visit and then let go of it.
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

/**
 * Which view is showing, by what the owner could see: the rail marks the older
 * ones as current, Settings is marked on its own button, and the two Lakeside
 * surfaces have no rail and are known by what only they have.
 */
async function expectView(page: Page, view: View): Promise<void> {
  if (view === 'now') {
    await expect(page.getByRole('button', { name: 'Meridian direction' })).toBeVisible()
  } else if (view === 'direction') {
    await expect(page.getByRole('heading', { name: 'This week', level: 1 })).toBeVisible()
  } else {
    const name = view === 'settings' ? 'Settings' : view
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page')
  }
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

test('every shortcut goes where it always went', async ({ page }) => {
  await launch(page)
  const walk: [string, View][] = [
    ['t', 'tower'],
    ['h', 'habits'],
    ['y', 'year'],
    ['r', 'read'],
    ['s', 'settings'],
    ['d', 'direction'],
    ['n', 'now'],
    ['p', 'pulse'],
  ]
  for (const [key, view] of walk) {
    await page.keyboard.press(key)
    await expectView(page, view)
  }

  // Pulse opens with the cursor in its box. Escape gives the keys back.
  await page.keyboard.press('Escape')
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
  await page.keyboard.press('h')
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
  await page.keyboard.press('Control+h')
  await expectView(page, 'tower')
  await page.keyboard.press('h')
  await expectView(page, 'habits')
})

test('Back and Forward retrace the visit, then leave the app', async ({ page, baseURL }) => {
  // The page before the app, so that leaving it is something that can be seen.
  await page.goto('/boot.js')
  await page.goto('/')
  await appReady(page)
  await expectView(page, 'now')
  const start = await page.evaluate(() => history.length)

  const visit: [string, View][] = [
    ['t', 'tower'],
    ['h', 'habits'],
    ['n', 'now'],
    ['y', 'year'],
  ]
  for (const [key, view] of visit) {
    await page.keyboard.press(key)
    await expectView(page, view)
  }
  expect(await page.evaluate(() => history.length), 'one entry for each step').toBe(start + visit.length)

  for (const view of ['now', 'habits', 'tower', 'now'] as const) {
    await page.goBack()
    await expectView(page, view)
  }
  for (const view of ['tower', 'habits', 'now', 'year'] as const) {
    await page.goForward()
    await expectView(page, view)
  }
  expect(await page.evaluate(() => history.length), 'walking adds nothing').toBe(start + visit.length)

  for (const view of ['now', 'habits', 'tower', 'now'] as const) {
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
