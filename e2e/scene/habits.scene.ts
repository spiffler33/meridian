/**
 * Habits, in real engines, against the harness's in-memory port.
 *
 * The unit tests say what is shown and what is asked for. What only a browser
 * can say is here: that there is a thumb's width to press on every screen, that
 * a keyboard goes in and out of two sheets and comes back to where it was, that
 * nothing reads as done while a write is waiting, and that one ring goes out on
 * the water when the lake can be seen again.
 */

import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { CLEAN, audit } from '../support/audit'
import { changedShare, decodePng } from '../support/pixels'
import { openHarness, openLayers, settledAt } from './scene'

const SCREENS: [string, number, number][] = [
  ['the measuring frame', 393, 852],
  ['installed, 393pt phone', 393, 793],
  ['large phone', 430, 932],
  ['narrow phone', 360, 800],
  ['SE, whole screen', 375, 667],
  ['sideways', 852, 393],
  ['laptop', 1280, 800],
]

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const light = (page: Page, name: string) =>
  page.getByRole('group', { name: 'The five lights' }).getByRole('button', { name: new RegExp(`^${name},`) })
const circle = (within: Locator, title: string) => within.getByRole('checkbox', { name: new RegExp(`^${title}, `) })
const row = (within: Locator, title: string) => within.getByRole('button', { name: new RegExp(`^${title}.*Open its month$`) })
const writes = (page: Page) => page.evaluate(() => window.nowHarness?.habits?.calls ?? [])

/** The sheet is up, and has finished rising. */
async function risen(sheet: Locator): Promise<void> {
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('xpath=ancestor::*[contains(@class, "lk-mask")]')).toHaveAttribute('data-shown', 'true')
  await sheet.evaluate(element => Promise.all(element.getAnimations({ subtree: true }).map(one => one.finished.catch(() => undefined))))
}

/** A page that was sent somewhere has got there. */
async function scrolledToRest(scroller: Locator): Promise<void> {
  let before = Number.NaN
  await expect
    .poll(async () => {
      const now = await scroller.evaluate(element => element.scrollTop)
      const still = now === before
      before = now
      return still
    }, { intervals: [80] })
    .toBe(true)
}

async function openLight(page: Page, name: string): Promise<Locator> {
  await light(page, name).click()
  const sheet = dialog(page, name)
  await risen(sheet)
  return sheet
}

const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return ''
    return (element.getAttribute('aria-label') ?? element.textContent ?? '').trim()
  })

for (const scale of [1, 1.3]) {
  test.describe(scale === 1 ? 'type as designed' : 'type at 1.3', () => {
    for (const [name, width, height] of SCREENS) {
      test(`${name}, ${width} × ${height}: every status, a month and a day`, async ({ page }, info) => {
        test.slow()
        await page.setViewportSize({ width, height })
        await openHarness(page, `scenario=habit-states&scale=${scale}`)
        const health = await openLight(page, 'Health')
        expect.soft(await audit(page, health), 'every status at once').toEqual(CLEAN)

        await openHarness(page, `scenario=habits&scale=${scale}`)
        const ordinary = await openLight(page, 'Health')
        expect.soft(await audit(page, ordinary), 'an ordinary light').toEqual(CLEAN)
        await row(ordinary, 'Harbour swim').click()
        const swim = dialog(page, 'Harbour swim')
        await risen(swim)
        // A day with a source, its words and its correction.
        await swim.getByRole('button', { name: /^Wednesday, 6 January/ }).click()
        await expect(swim).toContainText('swam before work and again at lunch')
        // Wherever the month left the edge of the screen, the day that was opened is on it.
        await expect(swim.getByRole('button', { name: /^Not right/ })).toBeInViewport({ ratio: 0.9 })
        await scrolledToRest(swim)
        expect.soft(await audit(page, swim), 'a month with a day open').toEqual(CLEAN)
        await info.attach(`${width}x${height}-${scale}`, { body: await page.screenshot(), contentType: 'image/png' })

        await swim.getByRole('button', { name: 'Change this habit' }).click()
        const editor = dialog(page, 'Change it')
        await risen(editor)
        await editor.getByRole('button', { name: /^Enough is/ }).click()
        await editor.getByRole('button', { name: /^Recorded by/ }).click()
        expect.soft(await audit(page, editor), 'the editor with two lines open').toEqual(CLEAN)
        await page.goBack()
        await expect(editor).toHaveCount(0)
        await page.goBack()
        await expect(swim).toHaveCount(0)
        await page.goBack()
        await expect(page.getByRole('dialog')).toHaveCount(0)

        await page.locator('.now-later').click()
        await settledAt(page, 1)
        await page.getByRole('button', { name: 'Today’s habits' }).click()
        const paper = page.getByRole('region', { name: 'Field Journal' })
        await expect(circle(paper, 'Walk after supper')).toBeInViewport({ ratio: 0.9 })
        await scrolledToRest(paper.locator('.now-page'))
        expect.soft(await audit(page, paper.locator('.now-habits')), 'today’s habits').toEqual(CLEAN)
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'sideways').toBe(0)
      })
    }
  })
}

test('a keyboard goes in, checks, opens the month, moves about in it, and comes all the way back', async ({ page }) => {
  await openHarness(page, 'scenario=habits')
  await light(page, 'Health').focus()
  await page.keyboard.press('Enter')
  const health = dialog(page, 'Health')
  await risen(health)
  await expect.poll(() => focused(page)).toBe('Close')

  await page.keyboard.press('Tab')
  expect(await focused(page)).toContain('Walk after supper')
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('Walk after supper, nothing recorded today')
  await page.keyboard.press('Space')
  await expect(circle(health, 'Walk after supper')).toBeChecked()
  // The circle is still the circle, and still has the focus.
  expect(await focused(page)).toBe('Walk after supper, done today')

  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  const walk = dialog(page, 'Walk after supper')
  await risen(walk)
  expect(await openLayers(page)).toEqual(['sheet:light:health', 'sheet:habit:walk'])
  await expect.poll(() => focused(page)).toBe('Close')

  // Close, back a month, on a month, one stop for the whole grid, the day's own controls.
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('Back to December')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('Tuesday, 12 January, done')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowLeft')
  expect(await focused(page)).toBe('Monday, 4 January, done')
  await page.keyboard.press('Enter')
  await expect(walk.getByRole('heading', { name: 'Monday, 4 January' })).toBeVisible()
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('Walk after supper, done on Monday, 4 January')
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('Change this habit')
  await page.keyboard.press('Tab')
  expect(await focused(page), 'and round again, inside the sheet').toBe('Close')

  await page.keyboard.press('Escape')
  await expect(walk).toHaveCount(0)
  expect(await openLayers(page)).toEqual(['sheet:light:health'])
  await expect.poll(() => focused(page)).toContain('Walk after supper')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => focused(page)).toBe('Health, some evidence this week')
  expect(await writes(page)).toEqual(['check walk 2027-01-12'])
})

test('a ceiling is ticked clear with its own mark, and that it happened is never lit', async ({ page }) => {
  await openHarness(page, 'scenario=habits')
  const work = await openLight(page, 'Work')
  const late = 'Late nights at the bench'
  await circle(work, late).click()
  await expect(circle(work, late)).toHaveAccessibleName(`${late}, clear today`)
  await expect(circle(work, late).locator('.hab-none')).toHaveCSS('opacity', '1')
  const lit = await circle(work, late).locator('.hab-ring').evaluate(ring => getComputedStyle(ring).backgroundColor)

  await row(work, late).click()
  const month = dialog(page, late)
  await risen(month)
  await month.getByRole('button', { name: 'It happened, Tuesday, 12 January' }).click()
  await expect(month.getByRole('checkbox')).toHaveAccessibleName(`${late}, it happened today`)
  await expect(month.locator('.hab-day .hab-point')).toBeVisible()
  await expect(month.locator('.hab-day .hab-none')).toHaveCSS('opacity', '0')
  await expect
    .poll(() => month.locator('.hab-day .hab-ring').evaluate(ring => getComputedStyle(ring).backgroundColor))
    .not.toBe(lit)
  expect(await writes(page)).toEqual(['miss late 2027-01-12', 'check late 2027-01-12'])
})

test('the five places hold together, each in its own hand', async ({ page }, info) => {
  test.slow()
  for (const [width, height] of [
    [393, 852],
    [375, 667],
  ]) {
    await page.setViewportSize({ width, height })
    await openHarness(page, 'scenario=habits&habits=morning')
    for (const name of ['Health', 'Work', 'Family', 'Build', 'Self']) {
      const sheet = await openLight(page, name)
      expect.soft(await audit(page, sheet), `${name} at ${width}`).toEqual(CLEAN)
      await info.attach(`${name}-${width}`, { body: await page.screenshot(), contentType: 'image/png' })
      await page.goBack()
      await expect(sheet).toHaveCount(0)
    }
  }
})

test('a light handed the focus shows it to a keyboard, on itself, and never to a finger', async ({ page }) => {
  await openHarness(page, 'scenario=habits')
  const drawn = () =>
    light(page, 'Health').evaluate(node => ({
      box: getComputedStyle(node).outlineStyle,
      head: getComputedStyle(node.querySelector('.now-beam')!, '::before').outlineStyle,
    }))
  await openLight(page, 'Health')
  await dialog(page, 'Health').getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(light(page, 'Health')).toBeFocused()
  expect(await drawn()).toEqual({ box: 'none', head: 'none' })

  await openLight(page, 'Health')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(light(page, 'Health')).toBeFocused()
  expect(await drawn()).toEqual({ box: 'none', head: 'solid' })
})

test('a habit is added from inside a light with two taps and a name', async ({ page }) => {
  await openHarness(page, 'scenario=habits')
  const self = await openLight(page, 'Self')
  await self.getByRole('button', { name: 'Add a habit to Self' }).click()
  const editor = dialog(page, 'A new habit')
  await risen(editor)
  await expect(editor.getByLabel('Name')).toBeFocused()
  await page.keyboard.type('Mend the nets')
  await editor.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expect(circle(self, 'Mend the nets')).toBeVisible()
})

test('while the write is waiting nothing reads as done; then everything does', async ({ page }) => {
  await openHarness(page, 'scenario=habits&slow=1500')
  const health = await openLight(page, 'Health')
  const walk = circle(health, 'Walk after supper')
  const facts = health.locator('.hab-row').first()
  await walk.click()
  await expect(walk.locator('.hab-ring')).toHaveAttribute('data-held', 'true')
  await page.waitForTimeout(500)
  await expect(walk).not.toBeChecked()
  await expect(walk).toHaveAccessibleName('Walk after supper, nothing recorded today')
  await expect(facts).toContainText('11 days in January · 11 days in a row')
  await expect(page.locator('.now-ripple')).toHaveCount(0)

  await expect(walk).toBeChecked()
  await expect(facts).toContainText('12 days in January · 12 days in a row')
  await expect(walk.locator('.hab-ring')).not.toHaveAttribute('data-held')
})

test('one ring goes out as the sheet goes, the light settles with it, and it does not come again', async ({ page }) => {
  await openHarness(page, 'scenario=habits')
  const tall = () => light(page, 'Health').evaluate(node => Number.parseFloat(node.style.getPropertyValue('--tall')))
  const before = await tall()
  const health = await openLight(page, 'Health')
  await circle(health, 'Walk after supper').click()
  await expect(circle(health, 'Walk after supper')).toBeChecked()
  await circle(health, 'Harbour swim').click()
  await expect(circle(health, 'Harbour swim')).toBeChecked()
  expect(await tall(), 'nothing happens behind the sheet').toBe(before)
  await expect(page.locator('.now-ripple')).toHaveCount(0)

  // Every ring there ever is, from here on.
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    new MutationObserver(changes => {
      for (const change of changes)
        for (const node of change.addedNodes)
          if (node instanceof Element && node.classList.contains('now-ripple'))
            seen.push(node.closest('button')?.textContent ?? '')
    }).observe(document.body, { childList: true, subtree: true })
  })
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await seen()).toEqual(['Health'])
  expect(await tall()).toBeGreaterThan(before)
  await expect(page.locator('.now-ripple')).toHaveCount(0)

  await openLight(page, 'Health')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.waitForTimeout(200)
  expect(await seen()).toEqual(['Health'])
})

test('a reload finds both sheets, and Back closes them one at a time', async ({ page }) => {
  await openHarness(page, 'scenario=habits')
  await page.locator('.now-later').click()
  await settledAt(page, 1)
  const health = await openLight(page, 'Health')
  await row(health, 'Stretch').click()
  await risen(dialog(page, 'Stretch'))
  await page.reload()
  await page.locator('.now-frame').waitFor()
  await risen(dialog(page, 'Stretch'))
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await page.goBack()
  await expect(dialog(page, 'Health')).toBeVisible()
  expect(await openLayers(page)).toEqual(['journal', 'sheet:light:health'])
  // Nothing on this page opened either of them; the keyboard is still in the sheet.
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null)).toBe(true)
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await openLayers(page)).toEqual(['journal'])
})

test('with reduced motion the circle says it and the water is still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openHarness(page, 'scenario=habits')
  const health = await openLight(page, 'Health')
  await circle(health, 'Walk after supper').click()
  await expect(circle(health, 'Walk after supper')).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.now-ripple')).toHaveCount(0)
})

test('a light at the middle of its range is the approved one', async ({ page }) => {
  // The same height for both, by hand: what is asked is how it is lit.
  const strip = async (query: string) => {
    await openHarness(page, query)
    await page.evaluate(() => {
      for (const one of document.querySelectorAll<HTMLElement>('.now-light')) one.style.setProperty('--tall', '63%')
    })
    await page.waitForTimeout(400)
    return decodePng(await page.screenshot({ clip: { x: 0, y: 480, width: 393, height: 180 } }))
  }
  const middle = await strip('scenario=reference&levels=0.65,0.65,0.65,0.65,0.65')
  const approved = await strip('scenario=reference')
  const full = await strip('scenario=reference&levels=1,1,1,1,1')
  // One level in 255 is a rounding. Nothing may differ by more than that.
  expect(changedShare(middle, approved, 1)).toBe(0)
  expect(changedShare(full, approved, 1)).toBeGreaterThan(0.01)
})
