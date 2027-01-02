/**
 * Year, as somebody with a whole profile of their own has it: five intentions
 * and twelve made-up habits, brought in through Settings the way the owner
 * brings his in, and then looked at on a phone.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Page } from '@playwright/test'

import { openLight } from './support/habits'
import { sgt } from './support/instants'
import { REPO_ROOT } from './support/origin'
import { appReady, launch, startClock } from './support/seed'
import { expect, test } from './support/test'

const PROFILE = readFileSync(join(REPO_ROOT, 'docs/meridian-2027/examples/settings-complete.example.json'), 'utf8')

async function bringIn(page: Page): Promise<void> {
  await startClock(page, sgt('2027-03-10', '10:00'))
  await launch(page, '/#view=settings')
  await page.getByRole('button', { name: 'Sync & backup', exact: true }).click()
  await page.getByRole('region', { name: 'Settings file', exact: true }).getByRole('button', { name: 'Import settings' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Or paste its text').fill(PROFILE)
  await sheet.getByRole('button', { name: 'Preview' }).click()
  await sheet.getByRole('button', { name: 'Apply' }).click()
  await expect(sheet).toHaveCount(0)
}

const AREAS = [
  ['4 habits, Health', 'Strong enough for the long coast walk in spring'],
  ['3 habits, Kite loft', 'Fewer, better kites'],
  ['3 habits, Family', 'Be at the table, not just near it'],
  ['2 habits, Boatshed', 'Get the boatshed catalogue in front of people'],
] as const

test('each area has its intention and its habits folded under it, and twelve months fit one line of a phone', async ({ page }) => {
  await bringIn(page)
  await launch(page)
  const health = await openLight(page, 'Health')
  await health.check('Swim')
  await health.close()
  await launch(page, '/#view=year')

  const intentions = page.getByRole('region', { name: 'Intentions' })
  for (const [habits, intention] of AREAS) {
    await expect(intentions.getByText(intention)).toBeVisible()
    await expect(intentions.getByRole('button', { name: habits })).toHaveAttribute('aria-expanded', 'false')
  }
  await expect(intentions.getByText('Keep a corner of each week for wandering')).toBeVisible()
  await expect(intentions.getByRole('button', { name: /habits?, / })).toHaveCount(AREAS.length)
  for (const [habits] of AREAS) await intentions.getByRole('button', { name: habits }).click()
  const twelves = intentions.getByRole('list', { name: / 2027 month by month$/ })
  await expect(twelves).toHaveCount(12)

  const sizes = [[393, 852], [375, 667], [430, 932], [852, 393], [1280, 800]]
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    const laid = await twelves.evaluateAll(lists =>
      lists.map(list => {
        const months = [...list.children].map(month => month.getBoundingClientRect())
        return {
          oneLine: months.every(month => Math.abs(month.top - months[0].top) < 1),
          tall: Math.min(...months.map(month => month.height)),
          inside: months[0].left >= 0 && months[11].right <= document.documentElement.clientWidth,
          // Nothing is wider than the month it stands in.
          fits: [...list.querySelectorAll('li > *')].every(month => month.scrollWidth <= month.clientWidth + 1),
        }
      })
    )
    for (const row of laid) {
      expect(row, `${width}x${height}`).toMatchObject({ oneLine: true, inside: true, fits: true })
      expect(row.tall).toBeGreaterThanOrEqual(44)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  }
})

test('a habit opens from its name and from a month, and Back is the year as it was', async ({ page }) => {
  await bringIn(page)
  await launch(page, '/#view=year')
  const control = page.getByRole('button', { name: '4 habits, Health' })
  await control.click()
  await page.getByRole('button', { name: 'Swim', exact: true }).click()
  const swim = page.getByRole('dialog', { name: 'Swim' })
  await expect(swim.getByRole('grid', { name: /March 2027/ })).toBeVisible()
  await page.goBack()
  await expect(swim).toHaveCount(0)
  await expect(control).toHaveAttribute('aria-expanded', 'true')

  const months = page.getByRole('list', { name: 'Swim, 2027 month by month' })
  await expect(months.getByRole('button')).toHaveCount(3)
  await months.getByRole('button', { name: 'January, nothing recorded' }).click()
  const january = swim.getByRole('grid', { name: /January 2027/ })
  await expect(january).toBeVisible()
  await page.reload()
  await appReady(page)
  await expect(january).toBeVisible()
  await page.goBack()
  await expect(swim).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '2027', exact: true })).toBeVisible()
})
