/**
 * What leaves, what is asked for, and what a file handed out contains.
 *
 * "Nothing left" is not read off the page. Every browser here has the wire as
 * its only way out (e2e/support/wire.ts), below the page and below the service
 * worker, so an empty log is an answer about all of them.
 *
 * Proves: with no token, using Now, Direction, capture and every older view
 * makes no request to any other origin, and nothing starts a speech recogniser.
 * Does not prove: what a browser does by itself, or what its own recogniser
 * would do once the owner has switched it on.
 */

import type { BrowserContext, Page } from '@playwright/test'

import { SIGN_OFF, walkthroughB } from '../fixtures/scenarios'
import { directionReady, inSettings } from '../support/direction'
import { sgt } from '../support/instants'
import { AREA_LABELS, sceneReady, settled } from '../support/scene'
import { FAKE_TOKEN, jumpTo, launch, queuedEvents, seed } from '../support/seed'
import type { Scenario } from '../support/seed'
import { expect, test } from '../support/test'

/** The walkthrough's Tuesday on a device that was never given a token. */
function noToken(): Scenario {
  return { ...walkthroughB(), tokens: undefined }
}

/** Requests to anywhere but this origin, as the browser itself reports them. */
function watchForeign(context: BrowserContext, origin: string): string[] {
  const foreign: string[] = []
  context.on('request', request => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http') && url.origin !== new URL(origin).origin) foreign.push(request.url())
  })
  return foreign
}

/** Everything the app does when the owner comes and goes, and a day of its timers. */
async function comeAndGo(page: Page): Promise<void> {
  for (const event of ['focus', 'online', 'pageshow']) {
    await page.evaluate(name => window.dispatchEvent(new Event(name)), event)
  }
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.clock.runFor(10_000)
}

test.describe('with no token', () => {
  test('Now, its sheets, the journal and a completion stay on the device', async ({ context, page, wire, baseURL }) => {
    const foreign = watchForeign(context, baseURL!)
    await seed(page, wire, noToken())
    const { heading, light, pill, markDone, undo, sheet, mark } = await sceneReady(page)

    await heading.getByRole('button').click()
    await expect(sheet).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    for (const label of AREA_LABELS) {
      await light(label).click()
      await expect(sheet).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)
    }
    await pill.click()
    await settled(page, 'open')
    await markDone('Project sign-off').click()
    await expect(heading).toHaveText('Open until 16:00')
    // For a moment after a completion the same spot is deaf, so that a double
    // tap is one tap. Nobody changes their mind that fast.
    await page.waitForTimeout(900)
    await undo.click()
    await expect(heading).toHaveText('Project sign-off')
    await expect(mark).toBeVisible()
    // It is a real write, waiting for a backup nobody has set up.
    expect(await queuedEvents(page)).toHaveLength(2)

    await comeAndGo(page)
    await jumpTo(page, sgt('2027-01-12', '22:00'))
    await comeAndGo(page)
    expect(wire.log).toEqual([])
    expect(foreign).toEqual([])
  })

  test('everything Direction can change stays on the device', async ({ context, page, wire, baseURL }) => {
    const foreign = watchForeign(context, baseURL!)
    await seed(page, wire, noToken(), '/#view=direction')
    const { open, area, addContext, section } = await directionReady(page)

    const health = await open('Health')
    await health.getByRole('button', { name: 'Rename Health' }).click()
    await health.getByRole('textbox', { name: 'Name', exact: true }).fill('Body')
    await health.getByRole('button', { name: 'Save' }).click()
    await expect(area('Body')).toBeVisible()
    await health.getByRole('button', { name: 'Add to Body' }).click()
    await health.getByLabel('Name', { exact: true }).fill('Swim when the lido is open')
    await health.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(health.getByRole('paragraph').filter({ hasText: 'Swim when the lido is open' })).toBeVisible()
    await health.getByRole('button', { name: 'Enough for now' }).click()
    await expect(health.getByText('Noted: enough for now.')).toBeVisible()

    await addContext({ name: 'Kite festival week', from: '2027-01-11', through: '2027-01-17', areas: ['Family'] })
    await expect(section('Contexts').getByText('Kite festival week')).toBeVisible()
    // The work morning and the settings file are in Settings now.
    const morning = await inSettings(page, 'Work morning')
    await morning.getByRole('button', { name: 'Set one up' }).click()
    await morning.getByRole('button', { name: 'Turn on' }).click()
    await expect(morning.getByRole('button', { name: 'Turn off' })).toBeVisible()

    const file = await inSettings(page, 'Settings file')
    const handed = page.waitForEvent('download')
    await file.getByRole('button', { name: 'Export settings' }).click()
    await handed
    expect((await queuedEvents(page)).length).toBeGreaterThan(3)

    await comeAndGo(page)
    expect(wire.log).toEqual([])
    expect(foreign).toEqual([])
  })

  test('a captured note, its chips and its history stay on the device', async ({ context, page, wire, baseURL }) => {
    const foreign = watchForeign(context, baseURL!)
    await seed(page, wire, noToken())
    const { pulse, sheet } = await sceneReady(page)
    await pulse.click()
    await sheet.getByRole('textbox', { name: 'The note' }).fill('Lantern paper is ordered')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Build', exact: true }).click()
    await expect(sheet.getByRole('button', { name: 'Undo Build' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Pulse history' }).click()
    await expect(page.getByText('Lantern paper is ordered')).toBeVisible()

    // The coder looks for work on a timer and on coming back. It has no key.
    await comeAndGo(page)
    await jumpTo(page, sgt('2027-01-13', '09:00'))
    await comeAndGo(page)
    expect(wire.log).toEqual([])
    expect(foreign).toEqual([])
  })

  test('and so does looking round every older view', async ({ context, page, wire, baseURL }) => {
    const foreign = watchForeign(context, baseURL!)
    await seed(page, wire, noToken())
    for (const route of ['tower', 'pulse', 'habits', 'year', 'read', 'settings', 'direction', 'now']) {
      await launch(page, `/#view=${route}`)
      await comeAndGo(page)
    }
    expect(wire.log).toEqual([])
    expect(foreign).toEqual([])
  })
})

test('nothing is recognised, and no recogniser is even made, unless it was switched on', async ({ page, wire }) => {
  // Chromium ships a recogniser and this WebKit does not, so both are given the
  // same one, which only counts.
  await page.addInitScript(() => {
    const scope = window as unknown as Record<string, unknown> & { e2eRecognisers: number }
    scope.e2eRecognisers = 0
    class Counted {
      constructor() {
        scope.e2eRecognisers += 1
      }
      start(): void {}
      stop(): void {}
      abort(): void {}
    }
    scope.SpeechRecognition = Counted
    scope.webkitSpeechRecognition = Counted
  })
  await seed(page, wire, noToken())
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('One')
  const again = sheet.getByRole('button', { name: 'Record' })
  if ((await again.count()) > 0) await again.click()
  await expect(sheet.getByRole('textbox', { name: 'The note' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { e2eRecognisers: number }).e2eRecognisers)).toBe(0)

  // And the owner is told where the words would go before it can be switched on.
  await launch(page, '/#view=settings')
  await page.getByRole('button', { name: 'Pulse', exact: true }).click()
  await expect(page.getByText(/Only OpenAI receives audio/)).toBeVisible()
})

test('a settings file holds what it says and no secret', async ({ page, wire }) => {
  const key = 'synthetic-language-key'
  await seed(
    page,
    wire,
    { ...walkthroughB(), tokens: { journal: true, mirror: true }, meta: { claudeApiKey: key } },
    '/#view=direction'
  )
  // A key is present, so the coder may be asked. Its host answers nothing.
  await directionReady(page)
  const file = await inSettings(page, 'Settings file')
  const handed = page.waitForEvent('download')
  await file.getByRole('button', { name: 'Export settings' }).click()
  const download = await handed
  expect(download.suggestedFilename()).toBe('meridian-settings-2027-01-12.json')
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk as Buffer)
  const text = Buffer.concat(chunks).toString('utf8')
  expect(() => JSON.parse(text)).not.toThrow()
  expect(text).not.toContain(FAKE_TOKEN)
  expect(text).not.toContain(key)
  // Nor anything the owner did not ask to hand out: no notes, no items, no days.
  expect(text).not.toContain('Project sign-off')
  expect(text).not.toContain(SIGN_OFF)
  expect(text).not.toContain('Gym')
})

test('a host that repeats the token back does not get it onto the page', async ({ page, wire }) => {
  await seed(page, wire, { ...walkthroughB(), tokens: { journal: true, mirror: true } })
  wire.on('api.github.com', request => ({
    status: 500,
    body: { message: `refused ${String(request.headers.authorization)}` },
  }))
  const { pill, markDone, now, sheet } = await sceneReady(page)
  await pill.click()
  await settled(page, 'open')
  await markDone('Project sign-off').click()
  await page.clock.runFor(6_000)
  await now.getByRole('button', { name: 'Not everything is backed up' }).click()
  await expect(sheet).toContainText('backup failed')
  expect(await page.locator('body').innerText()).not.toContain(FAKE_TOKEN)
  await launch(page, '/#view=settings')
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  expect(await page.locator('body').innerText()).not.toContain(FAKE_TOKEN)
  expect(page.url()).not.toContain(FAKE_TOKEN)
})
