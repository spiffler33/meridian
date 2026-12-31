/**
 * Known defects, each as the behaviour that is missing.
 *
 * Every test here states what should happen and is marked `test.fail`, so it
 * passes while the defect is there and turns red the day it is fixed, with
 * "Expected to fail, but passed". That red is good news: delete the
 * `test.fail()` line and the test becomes the regression check.
 *
 * The numbers are the entries in docs/meridian-2027/review/QA.md, where the
 * open ones are listed. A gap in them is a finding that has been
 * fixed, that lives beside the feature it is about, or that cannot be
 * reproduced on every run.
 */

import { sgt } from './support/instants'
import { FakeDevice } from './support/journal'
import { launch, readStore, seed } from './support/seed'
import { expect, test } from './support/test'

const AFTERNOON = sgt('2027-01-12', '14:15')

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
