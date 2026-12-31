/**
 * The harness, tested before anything is tested with it.
 *
 * Proves: what a scenario puts into the journal cache and the content cache is
 * what the app's own readers show, at the right local time, and still show with
 * no network.
 * Does not prove: anything about a scenario's meaning. Whether the app draws
 * the right conclusion from this data is what the acceptance specs ask.
 */

import { fresh, populated, walkthroughA, walkthroughB, SIGN_OFF } from './fixtures/scenarios'
import { workerInControl } from './support/assets'
import { MINUTE, sgt, sgtDay, sgtTime } from './support/instants'
import { FakeDevice, journalFiles } from './support/journal'
import { appReady, jumpTo, launch, readStore, seed, startClock, writeStores } from './support/seed'
import { expect, test } from './support/test'

test('a seeded commitment is in Tower', async ({ page, wire }) => {
  await seed(page, wire, walkthroughB(), '/#view=tower')
  await expect(page.getByText('Project sign-off')).toBeVisible()
  await expect(page.getByText('nothing needs attention right now')).toHaveCount(0)
})

test('a seeded pulse is on the Pulse page at its local time', async ({ page, wire }) => {
  const at = sgt('2027-01-12', '14:15')
  const device = new FakeDevice()
    // 23:50Z the day before: the UTC date and the local one disagree on purpose.
    .pulse(sgt('2027-01-12', '07:50'), 'pulse-early', 'watered the lemon tree')
    .codedPulse(sgt('2027-01-12', '13:05'), 'pulse-noon', 'noodles by the canal', { signal: 'event' })
    // Yesterday, locally, though it is the same UTC day as the first one.
    .pulse(sgt('2027-01-11', '23:55'), 'pulse-yesterday', 'late train home')
  await seed(page, wire, { name: 'pulses', at, events: device.events }, '/#view=pulse')

  const lines = page.getByRole('listitem')
  await expect(lines).toHaveCount(2)
  await expect(lines.nth(0)).toContainText('07:50')
  await expect(lines.nth(0)).toContainText('watered the lemon tree')
  await expect(lines.nth(1)).toContainText('13:05')
  await expect(lines.nth(1)).toContainText('noodles by the canal')
  await expect(page.getByText('late train home')).toHaveCount(0)
})

test('a seeded mirror is the shape of the day', async ({ page, wire }) => {
  await seed(page, wire, walkthroughB(), '/#view=tower')
  const shape = page.locator('section', { has: page.getByRole('heading', { name: 'Day shape' }) })
  await expect(shape.getByText('16:00–17:00')).toBeVisible()
  await expect(shape.getByText('Gym')).toBeVisible()
  await expect(shape.getByText('17:30–18:00')).toBeVisible()
  await expect(shape.getByText('Team call')).toBeVisible()
  await expect(shape.getByText('19:00–20:00')).toBeVisible()
  await expect(shape.getByText('Home')).toBeVisible()
  await expect(shape.getByText('mirror stale since')).toHaveCount(0)
  // The device is connected, so the app did ask whether the mirror had moved —
  // and the only GitHub it can reach is the one in this process.
  await expect.poll(() => wire.calls().map(call => call.path)).toContainEqual(
    expect.stringMatching(/calendar-data\/branches\/main$/)
  )
})

test('a seeded profile survives an offline reload', async ({ page, wire, origin }) => {
  const at = sgt('2027-01-12', '14:15')
  const device = new FakeDevice().profile(sgt('2027-01-02', '10:00'), { display_name: 'Test Owner', kcal_target: 2100 })
  await startClock(page, at)
  await page.goto(`${origin.url}/`)
  await appReady(page)
  await workerInControl(page)
  await page.goto(`${origin.url}/boot.js`)
  await writeStores(
    page,
    journalFiles(device.events).map(({ path, text }) => ({
      store: 'journalCache',
      value: { path, text, sha: 'seeded', fetchedAt: at },
    }))
  )

  await page.goto(`${origin.url}/#view=settings`)
  const name = page.locator('input[value="Test Owner"]')
  await expect(name).toBeVisible()

  await origin.stop()
  await page.reload()
  await expect(name).toBeVisible()
  expect(wire.calls(), 'requests to anywhere else').toEqual([])
})

test('a blank profile opens every view, empty and without an error', async ({ page, wire }) => {
  await seed(page, wire, fresh())
  for (const view of ['now', 'direction', 'tower', 'pulse', 'habits', 'year', 'read', 'settings']) {
    await launch(page, `/#view=${view}`)
    await expect(page.getByText('something went wrong')).toHaveCount(0)
  }
  await launch(page, '/#view=tower')
  await expect(page.getByText('nothing needs attention right now')).toBeVisible()
  await expect(page.getByText('no events mirrored today')).toBeVisible()
  // Opening every view is reading, and reading writes nothing.
  expect(await readStore(page, 'outbox')).toEqual([])
})

test('the clock is the scenario’s, keeps ticking, and jumps', async ({ page, wire }) => {
  await seed(page, wire, walkthroughA())
  const read = () => page.evaluate(() => Date.now())
  const first = await read()
  expect(sgtDay(first)).toBe('2027-01-01')
  expect(sgtTime(first)).toBe('08:15')
  await expect.poll(read).toBeGreaterThan(first)

  await jumpTo(page, sgt('2027-01-01', '09:00'))
  const later = await read()
  expect(sgtTime(later)).toBe('09:00')
  // A reload does not put the clock back.
  await page.reload()
  await appReady(page)
  expect((await read()) - later).toBeLessThan(MINUTE)
  expect(await read()).toBeGreaterThanOrEqual(later)
})

test('three weeks of history folds without a warning', async ({ page, wire }) => {
  const scenario = populated()
  await seed(page, wire, scenario, '/#view=year')
  // Everything the fixture wrote is a file the app's own reader accepts whole.
  const files = await readStore<{ text: string }>(page, 'journalCache')
  const lines = files.flatMap(file => file.value.text.split('\n').filter(line => line.length > 0))
  expect(lines).toHaveLength(scenario.events.length)
  expect(new Set(lines.map(line => (JSON.parse(line) as { id: string }).id)).size).toBe(lines.length)
  await expect(page.getByText('Fewer, better kites')).toBeVisible()
  await launch(page, '/#view=pulse')
  await expect(page.getByText('fixed the squeaky gate')).toHaveCount(0)
})

test('seeding refuses a store the app does not have', async ({ page }) => {
  await page.goto('/')
  await appReady(page)
  await page.goto('/boot.js')
  await expect(writeStores(page, [{ store: 'noSuchStore', key: 'x', value: 1 }])).rejects.toThrow(
    'no store named noSuchStore'
  )
})

test('each test starts on a device that has never been used', async ({ page }) => {
  await page.goto('/')
  await appReady(page)
  expect(await readStore(page, 'journalCache')).toEqual([])
  expect(await readStore(page, 'outbox')).toEqual([])
  // Named here because a leaked fixture would show up as this item first.
  await launch(page, '/#view=tower')
  await expect(page.getByText(SIGN_OFF)).toHaveCount(0)
})
