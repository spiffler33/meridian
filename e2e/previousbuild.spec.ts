/**
 * What the build that is live today makes of a journal this build has written to.
 *
 * The old code is taken from this repository's own history and run as it was:
 * it parses and folds the very text this build pushed.
 *
 * Proves: Meridian 2027's new entities leave everything the previous build
 * knows about byte for byte as it was, and it does not complain of them.
 * Does not prove: that the previous build opens on a device this one has used.
 * That is a database and not a journal.
 */

import { execFileSync } from 'node:child_process'
import { transformWithEsbuild } from 'vite'

import { oarDeadline } from './fixtures/exchange'
import { populated } from './fixtures/scenarios'
import { CompassDevice } from './support/compass'
import { assistant, directionReady } from './support/direction'
import { DAY, sgtDay } from './support/instants'
import { REPO_ROOT } from './support/origin'
import { queuedEvents, seed } from './support/seed'
import { expect, test } from './support/test'

/** The commit that is live. */
const PREVIOUS = '3cd21c2'

const KNOWN = [
  'profile', 'habit', 'dailyEntry', 'habitCompletion', 'task', 'yearTheme',
  'towerItem', 'pack', 'packSession', 'readItem', 'pulse', 'pulseVocab',
]
const ADDED = ['directionPrefs', 'goal', 'context', 'areaLink', 'areaReport', 'exchange', 'observation']

interface PreviousJournal {
  parseJournalLines: (text: string) => { events: unknown[]; warnings: unknown[] }
  fold: (events: unknown[]) => { state: Record<string, unknown>; warnings: unknown[] }
}

function previousSource(): string | null {
  try {
    return execFileSync('git', ['show', `${PREVIOUS}:src/lib/journal.ts`], { cwd: REPO_ROOT, encoding: 'utf8', stdio: 'pipe' })
  } catch {
    return null
  }
}

test('the previous build reads the same state out of a journal this one has written to', async ({ page, wire }) => {
  const source = previousSource()
  test.skip(source === null, 'this clone does not reach back to the previous build')
  const { code } = await transformWithEsbuild(source!, 'journal.ts')
  const previous = (await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)) as PreviousJournal

  const scenario = populated()
  // What was said about a goal on a day, as the lights record it, with the fields a goal has gained. The build before knows neither.
  const since = new CompassDevice('fade0008')
    .countable(scenario.at - 2 * DAY, 'goal-sit-outside', { area: 'self', name: 'Sit outside', text: 'Sit outside a while', cadence: { count: 2, per: 'month', unit: 'days' } })
    .tap('goal-sit-outside', sgtDay(scenario.at - DAY), scenario.at - DAY)
  await seed(page, wire, { ...scenario, events: [...scenario.events, ...since.events], tokens: { journal: true, mirror: true } }, '/#view=direction')
  const readBack = () => {
    const events: unknown[] = []
    const warnings: unknown[] = []
    for (const [, text] of [...wire.github.files].filter(([path]) => path.startsWith('journal/')).sort()) {
      const parsed = previous.parseJournalLines(text)
      events.push(...parsed.events)
      warnings.push(...parsed.warnings)
    }
    const folded = previous.fold(events)
    return {
      twelve: JSON.stringify(KNOWN.map(entity => [entity, folded.state[entity]])),
      warnings: [...warnings, ...folded.warnings],
    }
  }
  const before = readBack()
  const old = wire.github.events().length

  // One of each new kind, by the owner's hand.
  const { open, addContext, sheet } = await directionReady(page)
  const health = await open('Health')
  await health.getByRole('button', { name: 'Rename Health' }).click()
  await health.getByRole('textbox', { name: 'Name', exact: true }).fill('Body')
  await health.getByRole('button', { name: 'Save' }).click()
  await health.getByRole('button', { name: 'Add to Body' }).click()
  await health.getByLabel('Name', { exact: true }).fill('Swim when the lido is open')
  await health.getByRole('button', { name: 'Add', exact: true }).click()
  await health.getByRole('button', { name: 'Enough for now' }).click()
  await addContext({ name: 'Kite festival week', from: '2027-01-11', through: '2027-01-17', areas: ['Family'] })
  await (await assistant(page)).getByRole('button', { name: 'Bring something in' }).click()
  await sheet.getByLabel('Paste what the assistant gave you').fill(JSON.stringify([oarDeadline()]))
  await sheet.getByRole('button', { name: 'Preview' }).click()
  await sheet.getByRole('checkbox').first().check()
  await sheet.getByRole('button', { name: 'Apply' }).click()
  await expect(sheet).toHaveCount(0)

  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(async () => (await queuedEvents(page)).length).toBe(0)
  const after = readBack()
  expect(after.warnings).toEqual(before.warnings)
  expect(after.twelve === before.twelve, 'the twelve it knows are byte for byte the same').toBe(true)
  // The new kinds really were written, or the comparison above would mean nothing.
  const written = new Set(wire.github.events().slice(old).map(event => event.entity))
  const seeded = new Set(wire.github.events().map(event => event.entity))
  expect([...written].filter(entity => KNOWN.includes(entity))).toEqual([])
  for (const entity of ADDED) expect(seeded).toContain(entity)
})
