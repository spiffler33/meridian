/**
 * Row 2. Arriving: new, emptied on purpose, after two months, and after ten days.
 *
 * A device that has never been used has nothing on it and says so once. One
 * whose owner put everything away stays empty: the old app filled any empty list
 * with ten habits of its own, and that is a thing nobody asked for. One with
 * months of the old app in it keeps every record and lets none of them move a
 * light they were never given to. And ten silent days are ten silent days.
 *
 * Proves: what each arrival shows and that arriving writes nothing.
 * Does not prove: an upgrade on a phone, where the old app's worker is the one
 * that lets the new build in. That is offline.spec.ts and reload.spec.ts.
 */

import type { Page } from '@playwright/test'

import {
  A_LONG_TIME_AGO,
  LAST_SEEN,
  STRETCH,
  TODAY,
  emptiedOnPurpose,
  fictionalOwner,
  oldJournal,
  tenSilentDays,
} from '../fixtures/compass'
import { fresh } from '../fixtures/scenarios'
import { REPROACH, openLight } from '../support/habits'
import { addDays } from '../support/instants'
import { AREA_LABELS, sceneReady } from '../support/scene'
import { appReady, launch, queuedEvents, seed } from '../support/seed'
import { expect, test } from '../support/test'
import { foreground } from '../support/waking'

/** The list the old app made for anybody who had none. Its "Read" is left out: that is a place, too. */
const THE_TEN = ['Smoke-free', 'No salt', 'No bread', 'No sugar', 'Protein', 'Greens', 'Slept 7+', 'Strength', 'Shipped']

const ROUTES = ['/', '/#view=direction', '/#view=pulse', '/#view=year', '/#view=settings', '/#view=habits', '/#view=tower'] as const

/** None of the ten, in words or in the journal, on any screen there is an address for. */
/** `ticked` when some of them really were, once: the old records then name those, as a record, and nothing else does. */
async function expectNoDefaults(page: Page, where: string, ticked = false): Promise<void> {
  for (const route of ROUTES.filter(one => !ticked || one !== '/#view=habits')) {
    await launch(page, route)
    const said = await page.locator('body').innerText()
    for (const label of THE_TEN) expect.soft(said, `${where}, ${route}`).not.toContain(label)
  }
  expect((await queuedEvents(page)).filter(event => event.entity === 'habit' || event.entity === 'goal')).toEqual([])
}

/** All five open, say something in words, and close again. */
async function allFiveUsable(page: Page): Promise<void> {
  const { light, sheet } = await sceneReady(page)
  for (const label of AREA_LABELS) {
    await light(label).click()
    await expect(sheet, label).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Close' })).toBeVisible()
    expect((await sheet.innerText()).trim().length, `${label} is not blank`).toBeGreaterThan(20)
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
  }
}

const shellWaits = { annotation: { type: 'waits for', description: 'the shell worker: AppContext without DEFAULT_HABITS' } }

test.describe('a device nobody has used', () => {
  test('opens on the lake with nothing to fill in, and all five lights answer', async ({ page, wire }) => {
    await seed(page, wire, fresh())
    const { light } = await sceneReady(page)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('textbox')).toHaveCount(0)
    for (const label of AREA_LABELS) await expect(light(label)).toHaveAccessibleName(`${label}, nothing recorded yet`)
    await allFiveUsable(page)
    expect(await queuedEvents(page), 'looking writes nothing').toEqual([])
  })

  test('has no habits, and is given none: not on any screen, not after a restart', shellWaits, async ({ page, wire }) => {
    await seed(page, wire, fresh())
    await expectNoDefaults(page, 'new')
    await page.reload()
    await appReady(page)
    await expectNoDefaults(page, 'new, reopened')
  })
})

test.describe('a list emptied on purpose', () => {
  test('stays empty through a restart and a sync that brings nothing', shellWaits, async ({ page, wire }) => {
    await seed(page, wire, { ...emptiedOnPurpose(), tokens: { journal: true, mirror: true } })
    await expectNoDefaults(page, 'emptied')
    await foreground(page)
    await page.reload()
    await appReady(page)
    await expectNoDefaults(page, 'emptied, synced and reopened')
    await launch(page)
    await allFiveUsable(page)
  })

  test('and what was put away is still on record', shellWaits, async ({ page, wire }) => {
    await seed(page, wire, emptiedOnPurpose(), '/#view=year&date=2026-12-02&year=2026')
    await page.getByRole('button', { name: /\b2 December\b/ }).click()
    await expect(page.getByRole('dialog')).toContainText('Stretch')
  })
})

test(
  'a device that cannot read its own storage says so, and makes nothing up',
  { annotation: { type: 'waits for', description: 'the shell worker: loading, unreadable, uninitialised and empty told apart' } },
  async ({ page, wire }) => {
    await seed(page, wire, fictionalOwner())
    await page.addInitScript(() => {
      const real = IDBObjectStore.prototype.get
      IDBObjectStore.prototype.get = function (this: IDBObjectStore, key) {
        if (this.name === 'state' || this.name === 'journalCache') throw new DOMException('unreadable', 'UnknownError')
        return real.call(this, key)
      }
      const all = IDBObjectStore.prototype.getAll
      IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...args) {
        if (this.name === 'journalCache') throw new DOMException('unreadable', 'UnknownError')
        return all.apply(this, args)
      }
    })
    await expectNoDefaults(page, 'unreadable')
    await launch(page, '/#view=year')
    await expect(page.getByText(/could not be read/i).first()).toBeVisible()
  }
)

test.describe('two months of the old app', () => {
  test(
    'moves no light it was never given to, and every record is still reached',
    { annotation: { type: 'waits for', description: 'engine (unmapped legacy) and shell (a sheet for one day)' } },
    async ({ page, wire }) => {
      await seed(page, wire, oldJournal())
      const { light } = await sceneReady(page)
      // Nobody has said what any of these habits is for. A category chosen years ago is not an answer.
      for (const label of AREA_LABELS) await expect(light(label)).toHaveAccessibleName(`${label}, nothing recorded yet`)
      await allFiveUsable(page)
      await expectNoDefaults(page, 'long used', true)
      // What was ticked is there to be read, by name, and cannot be ticked again.
      await launch(page, '/#view=habits')
      await expect(page.getByText('Slept 7+')).toBeVisible()
      await expect(page.getByText('Smoke-free')).toHaveCount(0)
      await expect(page.getByRole('checkbox')).toHaveCount(0)

      await launch(page, `/#view=year&date=${A_LONG_TIME_AGO.day}&year=2026`)
      await page.getByRole('button', { name: /\b24 November\b/ }).click()
      const day = page.getByRole('dialog')
      await expect(day).toContainText(A_LONG_TIME_AGO.note)
      await expect(day).toContainText('Ten pages')
      expect(await queuedEvents(page)).toEqual([])
    }
  )
})

test.describe('ten silent days', () => {
  test('are not a debt: nothing owed on the lake, nothing written, all five lights answer', async ({ page, wire }) => {
    await seed(page, wire, tenSilentDays())
    const { now, light } = await sceneReady(page)
    await expect(now.getByText('Friday, 22 January').first()).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await now.innerText()).not.toMatch(REPROACH)
    for (const label of AREA_LABELS) await expect(light(label)).not.toHaveAccessibleName(/needs attention/)
    await allFiveUsable(page)
    expect(await queuedEvents(page)).toEqual([])
  })

  test(
    'leave the last run where it was, and today can be checked at once',
    { annotation: { type: 'waits for', description: 'engine (runs) and lights (the row)' } },
    async ({ page, wire }) => {
      await seed(page, wire, tenSilentDays())
      const health = await openLight(page, 'Health')
      await expect(health.row(STRETCH.name).line).toContainText(/\blast run 6 days\b/i, { useInnerText: true })
      expect(await health.sheet.innerText()).not.toMatch(REPROACH)
      await health.check(STRETCH.name)
      await expect(health.row(STRETCH.name).line, 'beginning again takes nothing away').toContainText(/\blast run 6 days\b/i, { useInnerText: true })
      const month = await health.month(STRETCH.name)
      const silent = await month.days(['2027-01-12', '2027-01-16', '2027-01-21'])
      expect(silent.unknown).toHaveLength(3)
      expect(silent.missed, 'ten days nobody spoke of are not ten misses').toEqual([])
      expect(await month.status(LAST_SEEN)).toBe('confirmed')
      expect(await month.status(addDays(TODAY, 10))).toBe('confirmed')
    }
  )
})
