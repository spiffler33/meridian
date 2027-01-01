/**
 * Going back, and coming forward again, on one device.
 *
 * The same browser profile, the same address and the same journal are opened by
 * this build, then by the build that was live before it, then by this one
 * again. Nothing may be lost on the way, and the old app has to open on storage
 * the new one has written to. This is what "safe rollback" means in the report.
 *
 * Proves: in both engines, with the service worker doing the swapping as it
 * does in the field, that each build opens on what the other left.
 * Does not prove: an iPhone's own idea of when to check for an update.
 */

import type { Page } from '@playwright/test'

import { FINISH, SWIM, TODAY, fictionalOwner } from '../fixtures/compass'
import { workerInControl } from '../support/assets'
import { directionReady } from '../support/direction'
import { openLight } from '../support/habits'
import { standingOn } from '../support/notes'
import { REPO_ROOT } from '../support/origin'
import { previousBuild, scriptOf } from '../support/previous'
import { sceneReady } from '../support/scene'
import { appReady, launch, queuedEvents, seed } from '../support/seed'
import { expect, test as base } from '../support/test'

/** The same test on an address of its own, whose server can be given another build. */
const test = base.extend({
  baseURL: async ({ origin }, provide) => {
    await provide(origin.url)
  },
})

/** The page is running this build, once the worker has brought it in. */
async function takenOverBy(page: Page, build: string): Promise<void> {
  await expect
    .poll(
      async () => {
        await page.reload()
        await appReady(page)
        return page.evaluate(() => document.querySelector('script[type="module"]')?.getAttribute('src'))
      },
      { timeout: 30_000, intervals: [1_000, 2_000] }
    )
    .toBe(scriptOf(build))
}

test(
  'this build, the one before it, and this one again: every record survives both ways',
  { annotation: { type: 'waits for', description: 'a build that differs from the one before it' } },
  async ({ page, wire, origin }) => {
    test.setTimeout(180_000)
    const before = previousBuild()
    test.skip(before === null, 'this clone does not reach back to the previous build')
    await seed(page, wire, fictionalOwner())
    await workerInControl(page)
    const health = await openLight(page, 'Health')
    await health.check(SWIM.name)
    await health.close()
    const mine = await queuedEvents(page)
    expect(await standingOn(page)).toHaveLength(1)

    // Back. The old app opens, shows what it always showed, and takes an edit.
    await origin.deploy(before!)
    await takenOverBy(page, before!)
    await sceneReady(page)
    await launch(page, '/#view=habits')
    await expect(page.getByText('habits completed')).toBeVisible()
    await launch(page, '/#view=tower')
    await expect(page.getByText('Kite permit form')).toBeVisible()
    await page.getByPlaceholder('what needs doing?').fill('Typed in the old app')
    await page.getByPlaceholder('what needs doing?').press('Enter')
    await expect.poll(async () => (await queuedEvents(page)).length).toBe(mine.length + 1)

    // And forward. Both are there: the check made before, and the line typed between.
    await origin.deploy(`${REPO_ROOT}/dist`)
    await takenOverBy(page, `${REPO_ROOT}/dist`)
    await launch(page)
    expect((await queuedEvents(page)).slice(0, mine.length)).toEqual(mine)
    expect(await standingOn(page)).toEqual([{ id: `m:${SWIM.id}:${TODAY}`, goalId: SWIM.id, day: TODAY, state: 'done', source: 'manual' }])
    await expect((await openLight(page, 'Health')).row(SWIM.name).circle).toBeChecked()
    await page.keyboard.press('Escape')
    expect((await queuedEvents(page)).map(event => event.fields?.text)).toContain('Typed in the old app')
  }
)

test('a goal edited in the build before keeps everything that build cannot see', async ({ page, wire, origin }) => {
  test.setTimeout(180_000)
  const before = previousBuild()
  test.skip(before === null, 'this clone does not reach back to the previous build')
  await seed(page, wire, fictionalOwner())
  await origin.deploy(before!)
  await takenOverBy(page, before!)

  /** Change the number, and nothing else. */
  const setCount = async (area: string, sentence: string, count: string) => {
    // A build that has just taken over may reload itself once more, and that folds the area again.
    await expect(async () => {
      const opened = await (await directionReady(page)).open(area)
      await opened.getByRole('button', { name: `Edit ${sentence}` }).click({ timeout: 3_000 })
    }).toPass({ timeout: 30_000 })
    const panel = await (await directionReady(page)).open(area)
    const number = panel.getByRole('checkbox', { name: 'Put a number on it' })
    if (!(await number.isChecked())) await number.check({ force: true })
    await panel.getByLabel('At least, how many times').fill(count)
    await panel.getByRole('button', { name: 'Save' }).click()
    await expect(panel.getByRole('button', { name: 'Save' })).toHaveCount(0)
  }
  await launch(page, '/#view=direction')
  await setCount('Health', 'Swim at the lido, three times a week', '4')
  // Once a month shows there as no number at all. Somebody gives it one.
  await setCount('Build', 'One thing finished each month', '2')

  await origin.deploy(`${REPO_ROOT}/dist`)
  await takenOverBy(page, `${REPO_ROOT}/dist`)
  await launch(page)
  const health = await openLight(page, 'Health')
  // Its short name, its month and its run stand, and the owner's later word on how many is taken.
  await expect(health.row(SWIM.name).line).toContainText(/\bof 4 this week\b/, { useInnerText: true })
  await expect(health.row(SWIM.name).circle).toBeVisible()
  await health.close()
  const build = await openLight(page, 'Build')
  await expect(build.row(FINISH.name).line, 'still by the month').toContainText(/month/i, { useInnerText: true })
  await expect(build.row(FINISH.name).line).not.toContainText(/this week|a week/i, { useInnerText: true })
})
