/**
 * Known defects, each as the behaviour that is missing.
 *
 * Every test here states what should happen and is marked `test.fail`, so it
 * passes while the defect is there and turns red the day it is fixed, with
 * "Expected to fail, but passed". That red is good news: delete the
 * `test.fail()` line and the test becomes the regression check.
 *
 * The numbers are the entries in docs/meridian-2027/review/qa/README.md, where
 * severity and origin are recorded. A gap in them is a finding that has been
 * fixed, that lives beside the feature it is about, or that cannot be
 * reproduced on every run.
 */

import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { workerInControl } from './support/assets'
import { sgt } from './support/instants'
import { FakeDevice } from './support/journal'
import { REPO_ROOT } from './support/origin'
import { appReady, jumpTo, launch, queuedEvents, readStore, seed, startClock } from './support/seed'
import { expect, test } from './support/test'

const AFTERNOON = sgt('2027-01-12', '14:15')

for (const route of ['/#view=tower', '/#view=pulse', '/#view=direction', '/#/read']) {
  test(`Q1: Back leaves the app when it was opened at ${route}`, async ({ page, baseURL }) => {
    test.fail(true, 'the address is rewritten to its long form as a new entry, and Back lands on the short one again')
    await page.goto('/boot.js')
    await page.goto(route)
    await appReady(page)
    // Two, because a rewritten address costing one extra Back would be a flaw
    // and not a trap. The trap never lets go.
    await page.goBack()
    await page.goBack({ timeout: 3_000 }).catch(() => null)
    await expect(page).toHaveURL(`${baseURL}/boot.js`, { timeout: 2_000 })
  })
}

test('Q3: an app left open over New Year opens Habits on the new day', async ({ page }) => {
  test.fail(true, 'the selected date is read once, when the app opens')
  await startClock(page, sgt('2026-12-31', '23:59'))
  await launch(page)
  await jumpTo(page, sgt('2027-01-01', '00:01'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.keyboard.press('h')
  await expect(page.getByText('1 January 2027')).toBeVisible({ timeout: 2_000 })
})

test('Q3: and Year on the new year', async ({ page }) => {
  test.fail(true, 'the selected year is read once, when the app opens')
  await startClock(page, sgt('2026-12-31', '23:59'))
  await launch(page)
  await jumpTo(page, sgt('2027-01-01', '00:01'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.keyboard.press('y')
  await expect(page.getByText('2027', { exact: true })).toBeVisible({ timeout: 2_000 })
})

test('Q4: something expected today is due today at seven in the morning', async ({ page, wire }) => {
  test.fail(true, 'the label compares a local date with the UTC one, so until 08:00 in Singapore it says tomorrow')
  const device = new FakeDevice().towerItem(sgt('2027-01-10', '09:00'), 'item-permit', {
    text: 'Kite permit form',
    expects_by: '2027-01-12',
  })
  await seed(page, wire, { name: 'due-today', at: sgt('2027-01-12', '07:00'), events: device.events }, '/#view=tower')
  await expect(page.getByText('Kite permit form')).toBeVisible()
  await expect(page.getByText(/today · added/)).toBeVisible({ timeout: 2_000 })
})

test('Q6: two open tabs back an edit up once', async ({ context, page, wire }) => {
  test.fail(true, 'both read the outbox before either has the push lock, so both append the same line')
  const device = new FakeDevice().towerItem(sgt('2027-01-10', '09:00'), 'item-permit', { text: 'Kite permit form' })
  await seed(page, wire, { name: 'tabs', at: AFTERNOON, events: device.events, tokens: { journal: true } }, '/#view=tower')
  const other = await context.newPage()
  await launch(other, '/#view=tower')
  const box = page.getByPlaceholder('what needs doing?')
  await box.fill('Wind the clock')
  await box.press('Enter')
  await expect.poll(async () => (await readStore(page, 'outbox')).length).toBe(1)

  // The first tab is part way through its push when the second is looked at.
  let release: () => void = () => undefined
  const gate = new Promise<void>(resolve => (release = resolve))
  const answer = wire.github.handle.bind(wire.github)
  wire.on('api.github.com', async request => {
    if (request.path.includes('.jsonl')) await gate
    return answer(request)
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(() => wire.calls().filter(call => call.path.includes('.jsonl')).length).toBeGreaterThan(0)
  await other.evaluate(() => window.dispatchEvent(new Event('focus')))
  await other.waitForTimeout(500)
  release()

  await expect.poll(async () => (await readStore(page, 'outbox')).length).toBe(0)
  await expect.poll(() => wire.github.writes.length).toBeGreaterThan(0)
  await other.waitForTimeout(500)
  // Nothing is lost and the fold drops the repeat, so the owner sees one item.
  // The journal is never compacted, so the second line is there for good.
  expect(wire.github.repeatedEventIds()).toEqual([])
})

test('Q7: the arrow keys do nothing on the lake', async ({ page }) => {
  test.fail(true, 'they step a date that Now does not show, one history entry at a time')
  await startClock(page, AFTERNOON)
  await launch(page)
  const entries = await page.evaluate(() => history.length)
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('h')
  await expect(page.getByText('12 January 2027')).toBeVisible({ timeout: 2_000 })
  expect(await page.evaluate(() => history.length)).toBe(entries + 1)
})

test('Q8: typing in a drop-down chooses an option and does not change view', async ({ page }) => {
  test.fail(true, 'the shortcut handler exempts inputs and text areas, not selects')
  await launch(page, '/#view=settings')
  await page.getByText('Smoke-free').hover()
  await page.getByRole('button', { name: 'edit' }).first().click({ force: true })
  await page.getByRole('combobox').first().focus()
  await page.keyboard.press('w')
  await expect(page.getByRole('heading', { name: 'settings' })).toBeVisible({ timeout: 2_000 })
})

test('Q9: an update that lands while the owner is typing does not take the words', async ({ page, origin }) => {
  test.fail(true, 'the page reloads the moment the new worker is active, whatever is on it')
  await page.goto(`${origin.url}/#view=tower`)
  await appReady(page)
  await workerInControl(page)

  const next = path.join(REPO_ROOT, 'e2e/.artifacts/next-build')
  rmSync(next, { recursive: true, force: true })
  cpSync(path.join(REPO_ROOT, 'dist'), next, { recursive: true })
  const worker = path.join(next, 'sw.js')
  const source = readFileSync(worker, 'utf8')
  const marker = '{url:"index.html",revision:"'
  const at = source.indexOf(marker) + marker.length
  writeFileSync(worker, `${source.slice(0, at)}00000000${source.slice(at + 8)}`)
  await origin.deploy(next)

  // The new worker cannot finish installing until the owner has started.
  const finish = origin.hold('/index.html')
  await page.reload()
  await appReady(page)
  const box = page.getByPlaceholder('what needs doing?')
  await box.fill('half a sentence, not yet')
  await expect(box).toHaveValue('half a sentence, not yet')
  const reloaded = page.waitForEvent('domcontentloaded', { timeout: 10_000 }).catch(() => null)
  finish()
  await reloaded
  await appReady(page)
  await expect(box).toHaveValue('half a sentence, not yet', { timeout: 2_000 })
})

test('Q10: a licence can be read at its address once the app is installed', async ({ page, origin }) => {
  test.fail(true, 'the worker answers every navigation it does not know with the app')
  await page.goto(`${origin.url}/`)
  await appReady(page)
  await workerInControl(page)
  await page.goto(`${origin.url}/licenses/DMSans-OFL.txt`)
  await expect(page.getByText('SIL OPEN FONT LICENSE').first()).toBeVisible({ timeout: 2_000 })
})

test('Q11: Settings lists the keys for Now and Direction', async ({ page }) => {
  test.fail(true, 'the list was written before either existed')
  await launch(page, '/#view=settings')
  await expect(page.getByText(/^now\b/i)).toBeVisible({ timeout: 2_000 })
  await expect(page.getByText(/^direction\b/i)).toBeVisible({ timeout: 2_000 })
})

test('Q12: one thing added to Tower is one row', async ({ page }) => {
  test.fail(true, 'the re-read after a write already has it, and then the write appends it again')
  await launch(page, '/#view=tower')
  const box = page.getByPlaceholder('what needs doing?')
  await box.fill('Wind the clock')
  await box.press('Enter')
  await expect(page.getByText('Wind the clock').first()).toBeVisible()
  await page.waitForTimeout(500)
  // Only the screen is wrong: one event was written, and a reload shows one.
  expect(await queuedEvents(page)).toHaveLength(1)
  await expect(page.getByText('Wind the clock')).toHaveCount(1, { timeout: 2_000 })
})
