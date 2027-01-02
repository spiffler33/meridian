/**
 * Everything from before this build, opened in it.
 *
 * Three things an owner already has: the file the whole journal began with, in
 * the shape a database once exported it; two months of the old checklist; and a
 * settings file of version 1, imported in the app that is live today.
 *
 * Proves: on a restored device and on an upgraded one, nothing is missing,
 * nothing is rewritten, and no light is lit by anything the owner did not give
 * it.
 * Does not prove: that the owner's own files open. Theirs are private and were
 * never here. These are invented, in the same shapes.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'

import { NOW, TODAY, oldJournal } from '../fixtures/compass'
import { direction, directionReady } from '../support/direction'
import { openLight } from '../support/habits'
import { sgt, sgtIso } from '../support/instants'
import { FakeDevice, journalFiles } from '../support/journal'
import { REPO_ROOT } from '../support/origin'
import { previousBuild, scriptOf } from '../support/previous'
import { AREA_LABELS, sceneReady } from '../support/scene'
import { FAKE_TOKEN, appReady, launch, queuedEvents, readMeta, seed, startClock, writeStores } from '../support/seed'
import { expect, test as base } from '../support/test'

const test = base.extend({
  baseURL: async ({ origin }, provide) => {
    await provide(origin.url)
  },
})

const VERSION_1 = readFileSync(path.join(REPO_ROOT, 'e2e/fixtures/settings.version-1.json'), 'utf8')

const names = async (page: Page) => {
  const { lights } = await sceneReady(page)
  return lights.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label') ?? ''))
}

// ============================================================================
// The file it all began with
// ============================================================================

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** A year ago, as a database exported it: every row under an id of its own, and its real key only in its fields. */
function theFirstFile(): FakeDevice {
  const day = '2026-01-14'
  const at = (n: number) => sgt(day, '21:00') + n * 1_000
  return new FakeDevice('seed')
    .upsert(at(1), 'profile', uuid(1), { display_name: 'Test Owner', week_starts_on: 0, kcal_target: null, created_at: sgtIso(day), updated_at: sgtIso(day) })
    .upsert(at(2), 'habit', uuid(2), { label: 'Row at dawn', category: 'health', description: null, emoji: null, sort_order: 0, created_at: sgtIso(day), archived_at: null })
    .upsert(at(3), 'habitCompletion', uuid(3), { habit_id: uuid(2), date: day, created_at: sgtIso(day) })
    .upsert(at(4), 'dailyEntry', uuid(4), { date: day, reflection: 'First day on the water.', is_holiday: false, created_at: sgtIso(day), updated_at: sgtIso(day) })
    .upsert(at(5), 'yearTheme', uuid(5), { year: 2026, theme: 'A year of small boats', created_at: sgtIso(day), updated_at: sgtIso(day) })
    .upsert(at(6), 'towerItem', uuid(6), { text: 'Patch the dinghy', status: 'someday', waiting_on: null, expects_by: null, effort: null, is_event: false, last_touched: sgtIso(day), created_at: sgtIso(day), done_at: null })
}

test('a blank device restores the file the journal began with, whole, and lights nothing with it', async ({ page, wire }) => {
  const files = [...journalFiles(theFirstFile().events), ...journalFiles(oldJournal().events)]
  expect(files.map(file => file.path)).toContain('journal/2026-01.seed.jsonl')
  await startClock(page, NOW)
  await page.goto('/')
  await appReady(page)
  await page.goto('/boot.js')
  await writeStores(page, [{ store: 'meta', key: 'token', value: FAKE_TOKEN }])
  const github = wire.connectGitHub()
  for (const { path: at, text } of files) github.files.set(at, text)

  await launch(page, '/#view=habits&date=2026-01-14&year=2026')
  await expect(page.getByText('First day on the water.').first()).toBeVisible()
  await expect(page.getByText('Row at dawn').first()).toBeVisible()
  await launch(page, '/#view=tower')
  await page.getByRole('button', { name: 'Older records' }).click()
  await expect(page.getByText('Patch the dinghy')).toBeVisible()

  await launch(page)
  expect(await names(page)).toEqual(AREA_LABELS.map(label => `${label}, nothing recorded yet`))
  // Looking is all that has happened. Not a line went back.
  expect(await queuedEvents(page)).toEqual([])
  expect(github.writes).toEqual([])
  for (const { path: at, text } of files) expect(github.files.get(at)).toBe(text)
})

// ============================================================================
// A settings file of version 1
// ============================================================================

/** The file's own section. It was on Direction in the build that is live, and is in Settings now. */
async function openImport(page: Page, where: 'direction' | 'settings'): Promise<void> {
  if (where === 'direction') await directionReady(page)
  else await launch(page, '/#view=settings')
  await page.getByRole('button', { name: 'Sync & backup', exact: true }).click()
  await page.getByRole('region', { name: 'Settings file', exact: true }).getByRole('button', { name: 'Import settings' }).click()
}

async function importVersion1(page: Page, keep: string, where: 'direction' | 'settings' = 'settings'): Promise<void> {
  const { sheet } = direction(page)
  await openImport(page, where)
  await sheet.getByLabel('Or paste its text').fill(VERSION_1)
  await sheet.getByRole('button', { name: 'Preview' }).click()
  await sheet.getByRole('radio', { name: keep }).check()
  await sheet.getByRole('button', { name: 'Apply' }).click()
  await expect(sheet).toHaveCount(0)
}

/** What the file says, on this build's own screens. */
async function everythingFromTheFile(page: Page): Promise<void> {
  await launch(page)
  const lit = await names(page)
  expect(lit.map(name => name.split(', ')[0])).toEqual(['Health', 'Lantern studio', 'Family', 'Boatshed', 'Self'])
  // The old Stretch was given to Health, in the file. Nobody gave the other ticks to anything.
  expect(lit[0]).not.toMatch(/nothing recorded/)
  for (const name of lit.slice(1)) expect(name, 'nothing was mapped here').toMatch(/nothing recorded/)
  const health = await openLight(page, 'Health')
  const swim = 'In the harbour a few times a week'
  await health.check(swim)
  const month = await health.month(swim)
  expect(await month.status(TODAY)).toBe('confirmed')
  await month.back()
  await health.undo(swim)
  await health.close()
  await launch(page, '/#view=direction')
  for (const words of ['Festival of Paper Boats', 'Evening knot practice']) await expect(page.getByText(words).first()).toBeAttached()
}

test('read by this build, it means what it meant, and read again it changes nothing', async ({ page, wire }) => {
  await seed(page, wire, oldJournal(), '/#view=direction')
  await importVersion1(page, 'This device only')
  expect(await queuedEvents(page), 'this device only').toEqual([])
  await everythingFromTheFile(page)

  const { sheet } = direction(page)
  await openImport(page, 'settings')
  await sheet.getByLabel('Or paste its text').fill(VERSION_1)
  await sheet.getByRole('button', { name: 'Preview' }).click()
  await expect(sheet.getByRole('button', { name: 'Close', exact: true }).last()).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Apply' })).toHaveCount(0)
})

for (const keep of ['This device only', 'My journal, on all my devices']) {
  test(`imported in the app that is live today (${keep}), it is all there after the upgrade`, async ({ page, wire, origin }) => {
    test.setTimeout(180_000)
    const before = previousBuild()
    test.skip(before === null, 'this clone does not reach back to the previous build')
    await origin.deploy(before!)
    await seed(page, wire, oldJournal(), '/#view=direction')
    await importVersion1(page, keep, 'direction')
    const written = (await queuedEvents(page)).length
    const onDevice = await readMeta(page, 'direction:profile')
    expect(written > 0).toBe(keep !== 'This device only')

    await origin.deploy(`${REPO_ROOT}/dist`)
    await expect
      .poll(
        async () => {
          await page.reload()
          await appReady(page)
          return page.evaluate(() => document.querySelector('script[type="module"]')?.getAttribute('src'))
        },
        { timeout: 30_000, intervals: [1_000, 2_000] }
      )
      .toBe(scriptOf(`${REPO_ROOT}/dist`))
    await launch(page)
    await sceneReady(page)
    expect((await queuedEvents(page)).length, 'opening it migrates nothing').toBe(written)
    expect(await readMeta(page, 'direction:profile')).toEqual(onDevice)
    await everythingFromTheFile(page)
  })
}
