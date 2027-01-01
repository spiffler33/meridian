/**
 * Row 10. Everything that goes wrong between two devices, a network and a
 * service that answers when it likes.
 *
 * GitHub here is the in-memory one in `support/github.ts`, which refuses a
 * write without the file's real sha. The service that reads a note is scripted,
 * and every request it gets is counted, because every one would be charged for.
 *
 * Proves: nothing is counted twice, nothing is orphaned, a failed backup is
 * said out loud, no request is repeated by itself, and nothing is lost.
 * Does not prove: what iOS does to an app it has put away, or a real charge.
 */

import { NOW, SWIM, TODAY, YESTERDAY, aQuietTuesday, backedUp, meanwhileOnTheLaptop } from '../fixtures/compass'
import { CompassDevice } from '../support/compass'
import { openLight, rippling } from '../support/habits'
import { sgt } from '../support/instants'
import type { Answer } from '../support/interpreter'
import { journalFiles } from '../support/journal'
import { done, putRight, receiptOf, say, standing, standingOn, understood } from '../support/notes'
import { REFUSED, replyTo } from '../support/protocol'
import { withService } from '../support/reading'
import { sceneReady } from '../support/scene'
import { appReady, launch, queuedEvents, readStore, seed } from '../support/seed'
import type { QueuedEvent } from '../support/seed'
import { expect, test } from '../support/test'
import { SLOW_MS, holdNextBuild, putAway, slowDown } from '../support/updating'
import { foreground } from '../support/waking'
import type { Wire } from '../support/wire'

const PAST_THE_DEBOUNCE = 6_000
const waits = { annotation: { type: 'waits for', description: 'engine, lights and pulse together' } }

/** What the backed-up journal says still stands, across every device that wrote to it. */
const standingInTheCloud = (wire: Wire) =>
  standing(wire.github.events().map((event, seq) => ({ seq, ...event }) as QueuedEvent))

test('a check made with no network is there after a restart, goes up once, and is one day', waits, async ({ page, wire }) => {
  await seed(page, wire, backedUp())
  wire.setDown(true)
  const health = await openLight(page, 'Health')
  await health.check(SWIM.name)
  await health.close()
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  const { now } = await sceneReady(page)
  await expect(now.getByRole('button', { name: 'Not everything is backed up' })).toBeVisible()
  await page.reload()
  await appReady(page)
  await expect(now.getByRole('button', { name: 'Not everything is backed up' }), 'and still says so').toBeVisible()
  await expect((await openLight(page, 'Health')).row(SWIM.name).circle).toBeChecked()
  await page.keyboard.press('Escape')

  wire.setDown(false)
  // GitHub takes it and the answer is lost on the way back: the app cannot know, so it sends it again.
  wire.github.failNextWrites('lost-answer')
  await foreground(page)
  await foreground(page)
  await expect.poll(async () => (await queuedEvents(page)).length).toBe(0)
  const stands = standingInTheCloud(wire).filter(fact => fact.goalId === SWIM.id && fact.day === TODAY)
  expect(stands).toHaveLength(1)
  const month = await (await openLight(page, 'Health')).month(SWIM.name)
  expect((await month.days(['2027-01-05', '2027-01-07', TODAY])).confirmed).toHaveLength(3)
})

test('what has just been backed up is still here when the app is next opened, with no network', waits, async ({ page, wire }) => {
  // S1: a push used to empty the outbox and keep no copy, so the device forgot what it had just sent.
  const SAID = 'The ferry was early'
  await seed(page, wire, backedUp())
  const health = await openLight(page, 'Health')
  await health.check(SWIM.name)
  await health.close()
  await say(page, SAID)
  await done(page)
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  await expect.poll(async () => (await queuedEvents(page)).length, { message: 'backed up' }).toBe(0)
  wire.setDown(true)
  await page.reload()
  await appReady(page)
  await expect((await openLight(page, 'Health')).row(SWIM.name).circle).toBeChecked({ timeout: 4_000 })
  await launch(page, '/#view=pulse')
  await expect(page.getByText(SAID)).toBeVisible({ timeout: 4_000 })
})

test('a new device that writes before it has ever read still fetches everything older', async ({ page, wire }) => {
  // What it pushed is now kept here. That must not be taken for having read the journal, or the old months would never come.
  const LONG_AGO = 'Varnish the little boat'
  const old = new CompassDevice('fade0009').towerItem(sgt('2026-09-06', '09:00'), 'item-old', { text: LONG_AGO, status: 'someday' })
  await seed(page, wire, { name: 'new-device', at: NOW, events: [], tokens: { journal: true } })
  for (const { path, text } of journalFiles(old.events)) wire.github.files.set(path, text)
  wire.setDown(true)
  await launch(page)
  await say(page, 'First words on a new phone')
  await done(page)
  wire.setDown(false)
  await foreground(page)
  await expect.poll(async () => (await queuedEvents(page)).length).toBe(0)
  await foreground(page)
  await expect.poll(async () => JSON.stringify(await readStore(page, 'journalCache'))).toContain(LONG_AGO)
  await launch(page, '/#view=pulse')
  await expect(page.getByText('First words on a new phone')).toBeVisible()
})

for (const store of ['outbox', 'meta']) {
  test(`with a slow ${store}, a check says nothing new until it is on the device`, waits, async ({ context, page, wire, baseURL }) => {
    await seed(page, wire, aQuietTuesday())
    const health = await openLight(page, 'Health')
    const { line, circle } = health.row(SWIM.name)
    const before = { name: await circle.getAttribute('aria-label'), line: await line.innerText() }
    await slowDown(context, baseURL!, store)
    await circle.click()
    // Pressed, and in flight. Not the word, the count or the run while killing the app would still lose it.
    await page.waitForTimeout(SLOW_MS / 3)
    await expect(circle).not.toBeChecked()
    expect(await circle.getAttribute('aria-label')).toBe(before.name)
    expect(await line.innerText()).toBe(before.line)
    // And no ring on the water for something that has not happened yet.
    await page.keyboard.press('Escape')
    await expect(health.sheet).toHaveCount(0)
    expect(await rippling(page, 'Health')).toBe(false)

    await expect.poll(() => rippling(page, 'Health'), { timeout: 15_000, intervals: [50, 100, 200] }).toBe(true)
    expect(await standingOn(page)).toHaveLength(1)
    const landed = (await openLight(page, 'Health')).row(SWIM.name)
    await expect(landed.circle).toBeChecked()
    expect(await landed.line.innerText()).not.toBe(before.line)
  })

  test(`with a slow ${store}, an app killed in between comes back as it was, with nothing half written`, waits, async ({ context, page, wire, baseURL }) => {
    await seed(page, wire, aQuietTuesday())
    const health = await openLight(page, 'Health')
    await slowDown(context, baseURL!, store)
    await health.row(SWIM.name).circle.click()
    await page.waitForTimeout(SLOW_MS / 5)
    await page.close()

    const next = await context.newPage()
    await next.waitForTimeout(SLOW_MS)
    await launch(next)
    const again = await openLight(next, 'Health')
    await expect(again.row(SWIM.name).circle).not.toBeChecked()
    await expect(again.row(SWIM.name).line).toContainText(/\b2 days in January\b/i, { useInnerText: true })
    expect(await queuedEvents(next)).toEqual([])
    // And it can simply be done again.
    await again.check(SWIM.name)
    expect(await standingOn(next)).toHaveLength(1)
  })
}

test('a check the device refuses goes back to what it was and says so', waits, async ({ page, wire }) => {
  await seed(page, wire, aQuietTuesday())
  const health = await openLight(page, 'Health')
  const { line, circle } = health.row(SWIM.name)
  await page.evaluate(() => {
    const real = IDBObjectStore.prototype.put
    const scope = window as unknown as { e2eWell: () => void }
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof real>) {
      if (this.name === 'outbox') throw new DOMException('full', 'QuotaExceededError')
      return real.apply(this, args)
    }
    scope.e2eWell = () => (IDBObjectStore.prototype.put = real)
  })
  await circle.click()
  await expect(line.getByRole('alert')).toContainText(/not saved/i)
  await expect(circle).not.toBeChecked()
  expect(await queuedEvents(page)).toEqual([])
  await page.evaluate(() => (window as unknown as { e2eWell: () => void }).e2eWell())
  await health.check(SWIM.name)
  await expect(line.getByRole('alert')).toHaveText('')
  expect(await standingOn(page)).toHaveLength(1)
})

// On an address of its own, whose server can hand out another build.
withService('a check made as a new build arrives, and the app put away at once, is there afterwards, once', waits, async ({ context, page, wire, origin }) => {
  await seed(page, wire, aQuietTuesday())
  const update = await holdNextBuild(page, origin)
  const health = await openLight(page, 'Health')
  await update.arrive()
  await slowDown(context, origin.url, 'meta')
  await health.row(SWIM.name).circle.click()
  await page.keyboard.press('Escape')
  await putAway(page)
  await update.reloaded()
  expect(await standingOn(page)).toEqual([{ id: `m:${SWIM.id}:${TODAY}`, goalId: SWIM.id, day: TODAY, state: 'done', source: 'manual' }])
})

test('the same day checked on two devices is one day, and undone on one it is undone', waits, async ({ page, wire }) => {
  await seed(page, wire, backedUp())
  // The phone cannot hear of the laptop's check until it has made its own.
  wire.setDown(true)
  for (const { path, text } of journalFiles(meanwhileOnTheLaptop())) wire.github.files.set(path, text)
  const health = await openLight(page, 'Health')
  const month = await health.month(SWIM.name)
  await month.check(YESTERDAY)
  wire.setDown(false)
  await foreground(page)
  await expect.poll(async () => (await readStore(page, 'journalCache')).length).toBeGreaterThan(1)
  await expect.poll(async () => (await queuedEvents(page)).length).toBe(0)
  expect(standingInTheCloud(wire).filter(fact => fact.day === YESTERDAY)).toHaveLength(1)

  await month.undo(YESTERDAY)
  expect(await month.status(YESTERDAY)).toBe('unknown')
  await foreground(page)
  await expect.poll(async () => (await queuedEvents(page)).length).toBe(0)
  expect(standingInTheCloud(wire).filter(fact => fact.day === YESTERDAY), 'and the laptop’s older line does not bring it back').toEqual([])
})

test('a conflict on the way up loses neither device’s line', waits, async ({ page, wire }) => {
  await seed(page, wire, backedUp())
  const health = await openLight(page, 'Health')
  await health.check(SWIM.name)
  wire.github.failNextWrites('conflict')
  await page.clock.runFor(PAST_THE_DEBOUNCE)
  await expect.poll(() => wire.github.writes.map(write => write.status)).toEqual([409, 200])
  expect(wire.github.events().map(event => event.id)).toContain('other-device-1')
  expect(standingInTheCloud(wire).filter(fact => fact.day === TODAY && fact.goalId === SWIM.id)).toHaveLength(1)
  expect(wire.github.repeatedEventIds()).toEqual([])
})

// ============================================================================
// The service that reads a note
// ============================================================================

const SWAM = { said: 'Swam today', reading: { stated: [{ goalId: SWIM.id, days: [TODAY] }] } } as const

withService('two notes answered in the wrong order each keep to their own facts', waits, async ({ page, wire, service }) => {
  const EARLIER = 'Swam yesterday'
  service.when(EARLIER, { stated: [{ goalId: SWIM.id, days: [YESTERDAY] }] }).when(SWAM.said, SWAM.reading)
  service.hold()
  await seed(page, wire, { ...aQuietTuesday(), meta: service.switchedOn })
  for (const words of [EARLIER, SWAM.said]) {
    await say(page, words)
    await done(page)
  }
  await expect.poll(() => service.held).toBe(2)
  service.release(SWAM.said)
  await expect.poll(async () => (await standingOn(page)).map(fact => fact.day)).toEqual([TODAY])
  service.release(EARLIER)
  await expect.poll(async () => (await standingOn(page)).map(fact => fact.day).sort()).toEqual([YESTERDAY, TODAY])
  expect(service.timesAsked()).toBe(2)
})

withService('an answer about words that have since been changed does nothing', waits, async ({ page, wire, service }) => {
  const CHANGED = 'Nearly swam today'
  service.when(SWAM.said, SWAM.reading).when(CHANGED, {})
  service.hold()
  await seed(page, wire, { ...aQuietTuesday(), meta: service.switchedOn })
  await say(page, SWAM.said)
  await done(page)
  await expect.poll(() => service.held).toBe(1)
  // Without leaving the page: a reload would give the answer nobody to come back to.
  await page.evaluate(() => (location.hash = '#view=pulse'))
  await putRight(page, SWAM.said, CHANGED)
  service.release(SWAM.said)
  await page.waitForTimeout(1_500)
  expect(await standingOn(page), 'the late answer was about other words').toEqual([])
})

withService('a note deleted takes its own facts with it and nothing else', waits, async ({ page, wire, service }) => {
  service.when(SWAM.said, SWAM.reading)
  await seed(page, wire, { ...aQuietTuesday(), meta: service.switchedOn })
  const health = await openLight(page, 'Health')
  await health.check(SWIM.name)
  await health.close()
  await understood(await say(page, SWAM.said))
  await expect.poll(async () => (await standingOn(page)).length).toBe(2)
  await done(page)
  await launch(page, '/#view=pulse')
  await page.getByRole('button', { name: /^(actions|edit)\b.*14:15/i }).first().click()
  await page.getByRole('button', { name: /^delete/i }).first().click()
  await expect(page.getByText(SWAM.said)).toHaveCount(0)
  await expect.poll(async () => (await standingOn(page)).map(fact => fact.source)).toEqual(['manual'])
  await launch(page)
  await expect((await openLight(page, 'Health')).row(SWIM.name).circle).toBeChecked()
})

/** Every way of not being answered, and how the owner is told which it was. */
const TROUBLES: { what: string; answer: Answer; told: RegExp }[] = [
  { what: 'is busy', answer: REFUSED.busy, told: /turning requests away/i },
  { what: 'refuses the key', answer: REFUSED.key, told: /key was refused/i },
  { what: 'has no credit', answer: REFUSED.credit, told: /no credit/i },
  { what: 'falls over', answer: REFUSED.broken, told: /did not come back/i },
  { what: 'hangs up', answer: { status: 200, lose: true }, told: /no connection/i },
  { what: 'answers with something that is not a reading', answer: { status: 200, body: { nothing: 'of use' } }, told: /could not be used/i },
  { what: 'answers about another note', answer: note => replyTo(note, SWAM.reading, { noteId: 'somebody-elses' }), told: /could not be used/i },
  { what: 'answers about other words', answer: note => replyTo(note, SWAM.reading, { revision: 'r1-0000000000000000' }), told: /has changed/i },
]

for (const { what, answer, told } of TROUBLES) {
  withService(`when the service ${what} the note is kept, nothing is made up, and it is not asked again by itself`, waits, async ({ page, wire, service }) => {
    service.when(SWAM.said, answer)
    await seed(page, wire, { ...aQuietTuesday(), meta: service.switchedOn })
    const { region, status } = receiptOf(await say(page, SWAM.said))
    await expect(status).not.toHaveText(/^Reading the note/)
    await expect(status).toHaveText(told)
    await expect(region.getByRole('listitem')).toHaveCount(0)
    await done(page)
    await page.clock.runFor(10 * 60_000)
    await foreground(page)
    await page.reload()
    await appReady(page)
    await page.clock.runFor(60_000)
    expect(service.timesAsked(), 'one request, whatever happened to it').toBe(1)
    expect(await standingOn(page)).toEqual([])
    const notes = (await queuedEvents(page)).filter(event => event.entity === 'pulse')
    expect(notes.map(event => event.fields?.text)).toContain(SWAM.said)
    // The owner can still do by hand what the service did not.
    const health = await openLight(page, 'Health')
    await health.check(SWIM.name)
  })
}

withService('asked again only by the owner, once for each tap, and then it is as if it had worked at first', waits, async ({ page, wire, service }) => {
  service.when(SWAM.said, REFUSED.busy)
  await seed(page, wire, { ...aQuietTuesday(), meta: service.switchedOn })
  const sheet = await say(page, SWAM.said)
  const again = receiptOf(sheet).region.getByRole('button', { name: 'Try again' })
  await again.click()
  await expect.poll(() => service.timesAsked()).toBe(2)
  service.when(SWAM.said, SWAM.reading).hold()
  await again.dblclick()
  await expect.poll(() => service.held, 'two taps at once are one question').toBe(1)
  service.release(SWAM.said)
  const receipt = await understood(sheet)
  await expect(receipt.undo(SWIM.name)).toBeVisible()
  expect(service.timesAsked()).toBe(3)
  expect(await standingOn(page)).toHaveLength(1)
})

test('with no service switched on nothing is asked of anybody, and checking by hand is the whole of it', waits, async ({ page, wire }) => {
  await seed(page, wire, { ...aQuietTuesday(), tokens: undefined })
  await say(page, SWAM.said)
  await done(page)
  const health = await openLight(page, 'Health')
  await health.check(SWIM.name)
  await page.clock.runFor(60_000)
  expect(wire.log).toEqual([])
})
