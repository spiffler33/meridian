/**
 * Backup, when it goes wrong and when it goes right.
 *
 * The app is given an obviously fake token and the GitHub in
 * `support/github.ts`, which refuses a write that does not carry the file's
 * real sha. What is durable is read from the device's own outbox and from the
 * files that GitHub ended up holding, not from what the screen says.
 *
 * Proves, in both engines with the service worker in control: a failed push
 * says so, keeps saying so, and loses nothing; a conflict is retried over the
 * other device's line and not on top of it; a queued change survives the page
 * going away and is sent; a healthy push is sent once.
 * Does not prove: that GitHub behaves like this. The app's transport has unit
 * tests against recorded answers, and nothing here has ever spoken to it.
 */

import type { Page } from '@playwright/test'

import { sgt } from './support/instants'
import { FakeDevice, journalFiles } from './support/journal'
import { appReady, FAKE_TOKEN, launch, readMeta, readStore, seed, startClock, writeStores } from './support/seed'
import type { Scenario } from './support/seed'
import { expect, test } from './support/test'
import type { Wire } from './support/wire'

const AT = sgt('2027-01-12', '14:15')
const LADDER = 'Return the borrowed ladder'

/** Longer than the five seconds the app waits after the last edit. */
const PAST_THE_DEBOUNCE = 6_000

function connected(): Scenario {
  const device = new FakeDevice().towerItem(sgt('2027-01-11', '09:00'), 'item-lemon-tree', { text: 'Repot the lemon tree' })
  return { name: 'connected', at: AT, events: device.events, tokens: { journal: true } }
}

/** Type a commitment into Tower, and wait until it is durable rather than until it is drawn. */
async function addItem(page: Page, text: string): Promise<void> {
  const box = page.getByPlaceholder('what needs doing?')
  await box.fill(text)
  await box.press('Enter')
  await expect
    .poll(async () => (await outbox(page)).some(event => event.fields?.text === text), { message: `${text} is queued` })
    .toBe(true)
}

interface Queued {
  id: string
  fields?: { text?: string }
}

const outbox = async (page: Page) => (await readStore<Queued>(page, 'outbox')).map(row => row.value)

/** How many lines of the backed-up journal carry this text. */
const linesSaying = (wire: Wire, text: string) =>
  wire.github.events().filter(event => event.fields?.text === text).length

const status = (page: Page) => page.getByRole('contentinfo')
const retry = (page: Page) => status(page).getByRole('button', { name: 'retry' })

test('a push that fails says so, survives a reload, keeps the edit, and can be retried', async ({ page, wire }) => {
  await seed(page, wire, connected(), '/#view=tower')
  wire.github.standingTrouble = 'server-error'
  await addItem(page, LADDER)
  await page.clock.runFor(PAST_THE_DEBOUNCE)

  await expect(status(page)).toContainText('backup failed — something went wrong on the last push.')
  await expect(status(page)).toContainText('nothing backed up from this device yet.')
  await expect(retry(page)).toBeEnabled()
  expect((await outbox(page)).map(event => event.fields?.text)).toEqual([LADDER])
  expect(await readMeta(page, 'lastBackupAt')).toBeUndefined()

  // The failure is stored, not remembered: a new page still knows. Which of the
  // two failures it names is not asserted, because leaving a page can replace
  // the real reason with "no connection" (finding Q2 in the QA log).
  await launch(page, '/#view=year')
  await expect(status(page)).toContainText(/backup failed|not backed up — no connection/)
  await expect(retry(page)).toBeEnabled()
  await launch(page, '/#view=tower')
  await expect(retry(page)).toBeEnabled()
  await expect(page.getByText(LADDER)).toHaveCount(1)
  expect(await outbox(page)).toHaveLength(1)

  wire.github.standingTrouble = null
  await retry(page).click()
  await expect(status(page)).toContainText(/backed up (now|\d+ seconds? ago)/)
  await expect(retry(page)).toHaveCount(0)
  expect(await outbox(page)).toEqual([])
  expect(linesSaying(wire, LADDER)).toBe(1)
  expect(wire.github.repeatedEventIds()).toEqual([])
})

test('a conflict is retried over the other device’s line, and drains once', async ({ page, wire }) => {
  await seed(page, wire, connected(), '/#view=tower')
  await addItem(page, LADDER)
  wire.github.failNextWrites('conflict')
  await page.clock.runFor(PAST_THE_DEBOUNCE)

  await expect.poll(() => wire.github.writes.map(write => write.status)).toEqual([409, 200])
  await expect(status(page)).toContainText('backed up')
  await expect(retry(page)).toHaveCount(0)
  expect(await outbox(page)).toEqual([])
  expect(linesSaying(wire, LADDER)).toBe(1)
  // What the other device wrote in between is still there: this was an append, not an overwrite.
  expect(wire.github.events().map(event => event.id)).toContain('other-device-1')
  expect(wire.github.repeatedEventIds()).toEqual([])
})

test('once it has landed, nothing sends it again', async ({ page, wire }) => {
  await seed(page, wire, connected(), '/#view=tower')
  await addItem(page, LADDER)
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  await expect.poll(() => wire.github.writes.map(write => write.status)).toEqual([200])

  // Every trigger the app has: foreground, hidden and shown, and the debounce.
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pagehide'))
  })
  await page.clock.runFor(60_000)
  await page.reload()
  await appReady(page)
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  expect(wire.github.writes).toHaveLength(1)
  expect(linesSaying(wire, LADDER)).toBe(1)
})

test('a burst of edits is one push', async ({ page, wire }) => {
  await seed(page, wire, connected(), '/#view=tower')
  for (const text of ['Wind the clock', 'Post the seed order', LADDER]) await addItem(page, text)
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  await expect.poll(() => wire.github.writes.length).toBe(1)
  expect(await outbox(page)).toEqual([])
  expect(wire.github.repeatedEventIds()).toEqual([])
})

test('a rate limit is not the token’s fault, and says when to try again', async ({ page, wire }) => {
  await seed(page, wire, connected(), '/#view=tower')
  await addItem(page, LADDER)
  wire.github.failNextWrites('rate-limit')
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  await expect(status(page)).toContainText("github's rate limit. the token is fine; try again in 2 minutes.")
  expect(await outbox(page)).toHaveLength(1)
})

test('a refused token is the one failure that points at the token', async ({ page, wire }) => {
  await seed(page, wire, connected(), '/#view=tower')
  await addItem(page, LADDER)
  wire.github.failNextWrites('refused-token')
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  await expect(status(page)).toContainText('github rejected the token')
  // Not even then is it shown, or sent anywhere but GitHub.
  await expect(page.getByText(FAKE_TOKEN)).toHaveCount(0)
  expect(await outbox(page)).toHaveLength(1)
})

test('no connection reads as ordinary, and catches up by itself', async ({ page, wire }) => {
  await seed(page, wire, connected(), '/#view=tower')
  wire.setDown(true)
  await addItem(page, LADDER)
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  await expect(status(page)).toContainText('not backed up — no connection. it will catch up.')
  expect(await outbox(page)).toHaveLength(1)

  wire.setDown(false)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(async () => (await outbox(page)).length).toBe(0)
  expect(linesSaying(wire, LADDER)).toBe(1)
  // The line under the view re-reads the store every thirty seconds.
  await page.clock.runFor(31_000)
  await expect(status(page)).toContainText('backed up')
  await expect(status(page)).not.toContainText('no connection')
})

test('a change made just before the page closes is sent by the next one', async ({ context, page, wire }) => {
  await seed(page, wire, connected(), '/#view=tower')
  // Closed while GitHub is unreachable, so nothing can have slipped out on the way.
  wire.setDown(true)
  await addItem(page, LADDER)
  await page.close()
  wire.setDown(false)

  const next = await context.newPage()
  await launch(next, '/#view=tower')
  await expect(next.getByText(LADDER)).toHaveCount(1)
  await next.clock.runFor(PAST_THE_DEBOUNCE)
  await expect.poll(async () => (await outbox(next)).length).toBe(0)
  expect(linesSaying(wire, LADDER)).toBe(1)
  expect(wire.github.repeatedEventIds()).toEqual([])
})

test('an answer lost on the way back does not become a second item', async ({ page, wire }) => {
  await seed(page, wire, connected(), '/#view=tower')
  await addItem(page, LADDER)
  // GitHub has it. The app cannot know that, so it must keep it and send it again.
  wire.github.failNextWrites('lost-answer')
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  await expect(status(page)).toContainText('no connection')
  expect(await outbox(page)).toHaveLength(1)
  await retry(page).click()
  await expect.poll(async () => (await outbox(page)).length).toBe(0)

  // The same line twice in the file is the documented price of never losing
  // one; the fold drops the repeat by id. One item, here and after a restore.
  await launch(page, '/#view=tower')
  await expect(page.getByText(LADDER)).toHaveCount(1)
})

test('a blank device with a token restores every month there is', async ({ page, wire }) => {
  const phone = new FakeDevice('fade0002')
    .towerItem(sgt('2026-10-06', '09:00'), 'item-old', { text: 'Varnish the little boat', status: 'someday' })
    .yearTheme(sgt('2026-11-15', '09:00'), 2027, 'Fewer, better kites')
    .towerItem(sgt('2027-01-10', '09:00'), 'item-new', { text: 'Hang the paper lantern' })
  const files = journalFiles(phone.events)
  expect(files.map(file => file.path)).toHaveLength(3)

  await startClock(page, AT)
  await page.goto('/')
  await appReady(page)
  await page.goto('/boot.js')
  await writeStores(page, [{ store: 'meta', key: 'token', value: FAKE_TOKEN }])
  const github = wire.connectGitHub()
  for (const { path, text } of files) github.files.set(path, text)

  await page.goto('/#view=tower')
  await expect(page.getByText('Hang the paper lantern')).toBeVisible()
  await page.getByRole('button', { name: 'Someday (1)' }).click()
  await expect(page.getByText('Varnish the little boat')).toBeVisible()
  await page.keyboard.press('y')
  await expect(page.getByText('Fewer, better kites')).toBeVisible()
  expect(github.writes, 'a restore writes nothing back').toEqual([])
})

test('something deleted does not come back when an old line is delivered again', async ({ page, wire }) => {
  const laptop = new FakeDevice('fade0003').towerItem(sgt('2027-01-04', '09:00'), 'item-gone', { text: 'Sell the spare oars' })
  const phone = new FakeDevice('fade0004').remove(sgt('2027-01-06', '09:00'), 'towerItem', 'item-gone')
  await seed(
    page,
    wire,
    { name: 'deleted', at: AT, events: phone.events, tokens: { journal: true } },
    '/#view=tower'
  )
  await expect(page.getByText('Sell the spare oars')).toHaveCount(0)

  // The laptop's backlog arrives late: the line is older than the delete.
  for (const { path, text } of journalFiles(laptop.events)) wire.github.files.set(path, text)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(async () => (await readStore(page, 'journalCache')).length).toBe(2)
  await launch(page, '/#view=tower')
  await expect(page.getByText('nothing needs attention right now')).toBeVisible()
  await expect(page.getByText('Sell the spare oars')).toHaveCount(0)
})
