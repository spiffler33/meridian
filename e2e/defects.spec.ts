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

import { fresh, walkthroughB } from './fixtures/scenarios'
import { workerInControl } from './support/assets'
import { sgt } from './support/instants'
import { FakeDevice } from './support/journal'
import { sceneReady } from './support/scene'
import { appReady, launch, readStore, seed, startWallClock } from './support/seed'
import { expect, test } from './support/test'

const AFTERNOON = sgt('2027-01-12', '14:15')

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

test('Q8: typing in a drop-down chooses an option and does not change view', async ({ page }) => {
  test.fail(true, 'the shortcut handler exempts inputs and text areas, not selects')
  await launch(page, '/#view=settings')
  await page.getByText('Smoke-free').hover()
  await page.getByRole('button', { name: 'edit' }).first().click({ force: true })
  await page.getByRole('combobox').first().focus()
  await page.keyboard.press('w')
  await expect(page.getByRole('heading', { name: 'settings' })).toBeVisible({ timeout: 2_000 })
})

test('Q10: a licence can be read at its address once the app is installed', async ({ page, origin }) => {
  test.fail(true, 'the worker answers every navigation it does not know with the app')
  await page.goto(`${origin.url}/`)
  await appReady(page)
  await workerInControl(page)
  await page.goto(`${origin.url}/licenses/DMSans-OFL.txt`)
  await expect(page.getByText('SIL OPEN FONT LICENSE').first()).toBeVisible({ timeout: 2_000 })
})

test('Q17: Forward does not open the microphone', async ({ page, wire, browserName }) => {
  test.fail(browserName === 'chromium', 'whether it was a tap is asked a frame later, when the history move has been forgotten and the last tap is still fresh')
  // Counted, not granted, so that both engines can be asked.
  await page.addInitScript(() => {
    const scope = window as unknown as Record<string, unknown> & { e2eAsked: number }
    scope.e2eAsked = 0
    const refuse = () => {
      scope.e2eAsked += 1
      return Promise.reject(new DOMException('no', 'NotAllowedError'))
    }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: refuse } })
    scope.MediaRecorder ??= Object.assign(class {}, { isTypeSupported: () => true })
  })
  await seed(page, wire, walkthroughB(), '/', startWallClock)
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await expect(sheet).toBeVisible()
  await page.goBack()
  await expect(sheet).toHaveCount(0)
  await page.goForward()
  await expect(sheet).toBeVisible()
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => (window as unknown as { e2eAsked: number }).e2eAsked)).toBe(1)
})

test('Q18: a note given an area moves its light at once', async ({ page, wire }) => {
  test.fail(true, 'what is now is read at the last minute tick, so a note made since is taken for something still ahead')
  await seed(page, wire, fresh())
  const { pulse, sheet, light } = await sceneReady(page)
  // Any moment but the first instant of a minute.
  await page.clock.runFor(3_000)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('Back on the water')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await sheet.getByRole('button', { name: 'Self', exact: true }).click()
  await expect(sheet.getByRole('button', { name: 'Undo Self' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(light('Self')).toHaveAccessibleName('Self, some evidence this week', { timeout: 3_000 })
})
