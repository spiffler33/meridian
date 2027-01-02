/**
 * The owner's own upgrade, drilled.
 *
 * A device that has lived with the build that is live now: two months of old
 * records, a settings file imported there, notes, commitments, and a backup.
 * The new build takes over, the owner goes on with their day and brings in a
 * settings file of the new kind. Then the device goes back to the old build, as
 * it would if something were wrong, and then forward again.
 *
 * Proves: opening changes nothing; nothing disappears in either direction; no
 * light is lit that the owner's own mapping does not light; each build reads
 * and adds to what the other has backed up.
 * Does not prove: that this is the owner's device. Everybody in it is invented.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'

import { SWIM, fictionalOwner, oldJournal } from '../fixtures/compass'
import { workerInControl } from '../support/assets'
import { directionReady } from '../support/direction'
import { openLight } from '../support/habits'
import { FakeDevice } from '../support/journal'
import type { JournalEvent } from '../support/journal'
import { REPO_ROOT } from '../support/origin'
import { previousBuild, scriptOf } from '../support/previous'
import { sceneReady } from '../support/scene'
import { appReady, launch, queuedEvents, readStore, seed } from '../support/seed'
import { expect, test as base } from '../support/test'
import { foreground } from '../support/waking'
import type { Wire } from '../support/wire'

const test = base.extend({
  baseURL: async ({ origin }, provide) => {
    await provide(origin.url)
  },
})

const NEW_BUILD = path.join(REPO_ROOT, 'dist')
const VERSION_1 = readFileSync(path.join(REPO_ROOT, 'e2e/fixtures/settings.version-1.json'), 'utf8')
const OF_THE_NEW_KIND = readFileSync(path.join(REPO_ROOT, 'docs/meridian-2027/examples/settings-habits.example.json'), 'utf8')

async function takenOverBy(page: Page, build: string): Promise<void> {
  await expect
    .poll(
      async () => {
        await page.reload()
        await appReady(page)
        return page.evaluate(() => document.querySelector('script[type="module"]')?.getAttribute('src'))
      },
      { timeout: 40_000, intervals: [1_000, 2_000] }
    )
    .toBe(scriptOf(build))
}

/** Everything the old build would ever have written, as it stands: the twelve first kinds and the six after them. */
const OLD_KINDS = ['profile', 'habit', 'dailyEntry', 'habitCompletion', 'task', 'yearTheme', 'towerItem', 'pack', 'packSession', 'readItem', 'pulse', 'pulseVocab', 'directionPrefs', 'goal', 'context', 'areaLink', 'areaReport', 'exchange']

function everythingStands(events: readonly JournalEvent[]): Record<string, Record<string, unknown>> {
  const records: Record<string, Record<string, unknown>> = {}
  const inOrder = [...new Map(events.map(event => [event.id, event])).values()].sort(
    (a, b) => a.ts - b.ts || (a.device < b.device ? -1 : a.device > b.device ? 1 : 0) || a.seq - b.seq || (a.id < b.id ? -1 : 1)
  )
  for (const event of inOrder) {
    const key = `${event.entity}:${event.entityId}`
    if (event.type === 'delete') delete records[key]
    else records[key] = { ...records[key], ...event.fields }
  }
  return records
}

const backedUp = async (page: Page, wire: Wire) => {
  await foreground(page)
  await expect.poll(async () => (await queuedEvents(page)).length, { timeout: 20_000 }).toBe(0)
  await expect.poll(() => wire.github.repeatedEventIds()).toEqual([])
}

async function importFile(page: Page, text: string): Promise<void> {
  const { section, sheet } = await directionReady(page)
  await section('Settings file').getByRole('button', { name: 'Import settings' }).click()
  await sheet.getByLabel('Or paste its text').fill(text)
  await sheet.getByRole('button', { name: 'Preview' }).click()
  await sheet.getByRole('radio', { name: 'My journal, on all my devices' }).check()
  await sheet.getByRole('button', { name: 'Apply' }).click()
  await expect(sheet).toHaveCount(0)
}

test('the live build, this one, a day in it, back again, and forward: nothing is lost at any step', async ({ page, wire, origin }) => {
  test.setTimeout(300_000)
  const before = previousBuild()
  test.skip(before === null, 'this clone does not reach back to the live build')

  // ── As it is today ──────────────────────────────────────────────────────
  await origin.deploy(before!)
  const old = oldJournal()
  const more = new FakeDevice('fade000b')
  const at = old.at - 3 * 3_600_000
  more.pulse(at, 'pulse-old-build', 'The harbour was flat calm').towerItem(at + 1, 'item-old-build', { text: 'Kite permit form' })
  await seed(page, wire, { ...old, events: [...old.events, ...more.events], tokens: { journal: true, mirror: true } }, '/#view=direction')
  await workerInControl(page)
  await importFile(page, VERSION_1)
  await launch(page, '/#view=tower')
  await page.getByPlaceholder('what needs doing?').fill('Typed in the live build')
  await page.getByPlaceholder('what needs doing?').press('Enter')
  await expect.poll(async () => JSON.stringify(await queuedEvents(page))).toContain('Typed in the live build')
  await backedUp(page, wire)
  const first = wire.github.events() as JournalEvent[]
  const standing = everythingStands(first)
  expect(Object.keys(standing).length).toBeGreaterThan(100)

  // ── The new build takes over ────────────────────────────────────────────
  await origin.deploy(NEW_BUILD)
  await takenOverBy(page, NEW_BUILD)
  for (const route of ['/', '/#view=direction', '/#view=year', '/#view=pulse', '/#view=settings', '/#view=records', '/#view=tower', '/#view=habits&date=2026-11-24']) {
    await launch(page, route)
    await expect(page.getByText('something went wrong')).toHaveCount(0)
  }
  await launch(page)
  await foreground(page)
  await page.waitForTimeout(1_500)
  expect(await queuedEvents(page), 'looked at everywhere, and not one thing migrated').toEqual([])
  expect(wire.github.events()).toHaveLength(first.length)
  const { lights } = await sceneReady(page)
  const names = await lights.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label') ?? ''))
  expect(names[0], 'the one old habit that was given to an area').not.toMatch(/nothing recorded/)
  for (const name of names.slice(1)) expect(name).toMatch(/nothing recorded/)
  await launch(page, '/#view=pulse')
  await expect(page.getByText('The harbour was flat calm')).toBeVisible()
  await launch(page, '/#view=tower')
  for (const text of ['Kite permit form', 'Typed in the live build']) await expect(page.getByText(text)).toBeVisible()

  // ── A day in it ─────────────────────────────────────────────────────────
  await launch(page, '/#view=settings')
  await page.getByRole('button', { name: 'Sync & backup', exact: true }).click()
  await page.getByRole('button', { name: 'Import settings' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Or paste its text').fill(OF_THE_NEW_KIND)
  await sheet.getByRole('button', { name: 'Preview' }).click()
  await sheet.getByRole('radio', { name: 'My journal, on all my devices' }).check()
  await sheet.getByRole('button', { name: 'Apply' }).click()
  await expect(sheet).toHaveCount(0)
  await launch(page)
  for (const [area, habits] of [
    ['Self', ['Ferry', 'Open glue pots', 'Lamps left on']],
    ['Boatshed', ['Loom', 'Permit']],
    ['Family', ['Orchard']],
    ['Health', ['Whistle']],
  ] as const) {
    const light = await openLight(page, area as never)
    for (const habit of habits) await expect(light.row(habit).circle, habit).toBeVisible()
    await light.close()
  }
  const family = await openLight(page, 'Family')
  await family.check('Orchard')
  await family.close()
  await backedUp(page, wire)
  const second = wire.github.events() as JournalEvent[]
  expect(second.slice(0, first.length), 'what was there is there, line for line').toEqual(first)
  const after = everythingStands(second)
  // Every older record is where it was, and says what it said. An import adds beside them.
  for (const [key, fields] of Object.entries(standing)) expect(after[key], key).toMatchObject(key === 'directionPrefs:direction' ? { labels: fields.labels } : fields)
  expect(Object.keys(after).filter(key => key.startsWith('observation:'))).toEqual(['observation:m:example-habit-orchard:2027-01-12'])

  // ── Back to the live build ──────────────────────────────────────────────
  await origin.deploy(before!)
  await takenOverBy(page, before!)
  await launch(page, '/#view=pulse')
  await expect(page.getByText('The harbour was flat calm')).toBeVisible()
  await launch(page, '/#view=habits&date=2026-11-24&year=2026')
  await expect(page.locator('textarea').first()).toHaveValue('Quiet evening, clear head.')
  await launch(page, '/#view=direction')
  await expect(page.getByText('something went wrong')).toHaveCount(0)
  await expect(page.getByRole('main', { name: 'Direction' })).toContainText('Festival of Paper Boats')
  await launch(page, '/#view=tower')
  await page.getByPlaceholder('what needs doing?').fill('Typed after going back')
  await page.getByPlaceholder('what needs doing?').press('Enter')
  await expect.poll(async () => JSON.stringify(await queuedEvents(page))).toContain('Typed after going back')
  await backedUp(page, wire)
  const third = wire.github.events() as JournalEvent[]
  expect(third.slice(0, second.length)).toEqual(second)
  expect(third.slice(second.length).every(event => OLD_KINDS.includes(event.entity))).toBe(true)

  // ── And forward ─────────────────────────────────────────────────────────
  await origin.deploy(NEW_BUILD)
  await takenOverBy(page, NEW_BUILD)
  await launch(page)
  await expect((await openLight(page, 'Family')).row('Orchard').circle).toBeChecked()
  await launch(page, '/#view=tower')
  await expect(page.getByText('Typed after going back')).toBeVisible()
  expect((await readStore(page, 'outbox')).length).toBe(0)
})

test('a goal kept here, with its month, is untouched by the live build opening and backing up', async ({ page, wire, origin }) => {
  test.setTimeout(180_000)
  const before = previousBuild()
  test.skip(before === null, 'this clone does not reach back to the live build')
  const scenario = fictionalOwner()
  await seed(page, wire, { ...scenario, tokens: { journal: true, mirror: true } })
  const mine = everythingStands(wire.github.events() as JournalEvent[])
  await origin.deploy(before!)
  await takenOverBy(page, before!)
  for (const route of ['/', '/#view=direction', '/#view=tower', '/#view=year', '/#view=habits', '/#view=settings']) await launch(page, route)
  await backedUp(page, wire)
  expect(everythingStands(wire.github.events() as JournalEvent[])).toEqual(mine)
  await origin.deploy(NEW_BUILD)
  await takenOverBy(page, NEW_BUILD)
  await launch(page)
  await expect((await openLight(page, 'Health')).row(SWIM.name).circle).toBeVisible()
})
