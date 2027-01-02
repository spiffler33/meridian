/** Production layout and real navigation, with throwaway local device state only. */
import { fresh } from '../fixtures/scenarios'
import { SWIM, backedUp, morningAndPlan } from '../fixtures/compass'
import { openLight } from '../support/habits'
import { appReady, launch, seed } from '../support/seed'
import { expect, test } from '../support/test'
import { OPENAI_HOST } from '../support/wire'

test('Settings fits a phone, keeps setup behind four choices, and supports Back and keyboard', async ({ page, wire }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await seed(page, wire, fresh(), '/#view=settings')
  const main = page.getByRole('main')
  const row = (name: string) => main.getByRole('button', { name, exact: true })
  await expect(row('Pulse')).toHaveAccessibleDescription('No key saved')
  await expect(row('Sync & backup')).toHaveAccessibleDescription('On this device only')
  await expect(main.getByRole('textbox')).toHaveCount(0)
  for (const [width, height] of [[393, 852], [430, 932], [320, 568]]) {
    await page.setViewportSize({ width, height })
    await expect(row('Advanced')).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.addStyleTag({ content: 'html { font-size: 125% !important; }' })
  for (const name of ['My day', 'Pulse', 'Sync & backup', 'Advanced']) {
    await row(name).click()
    const panel = page.getByRole('dialog', { name, exact: true })
    await expect(panel).toBeVisible()
    expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    if (name === 'Pulse') await page.goBack()
    else await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(row(name)).toBeVisible()
  }
  expect(wire.calls(OPENAI_HOST)).toEqual([])
})

test('Settings reads an existing key and work window after a reload with no paid traffic', async ({ page, wire }) => {
  await seed(page, wire, { ...morningAndPlan(), meta: { openaiApiKey: 'fixture-key', 'pulse:transcription': 'browser-speech' } }, '/#view=settings')
  const pulse = page.getByRole('button', { name: 'Pulse', exact: true })
  await expect(page.getByRole('button', { name: 'My day' })).toHaveAccessibleDescription(/Weekdays .* Work until 14:00/)
  await expect(pulse).toHaveAccessibleDescription('OpenAI · Voice and notes')
  await pulse.click()
  await page.reload()
  await appReady(page)
  const panel = page.getByRole('dialog', { name: 'Pulse' })
  await expect(panel.getByText('OpenAI · Voice and notes', { exact: true })).toBeVisible()
  await expect(panel.getByRole('textbox')).toHaveCount(0)
  await expect(panel).not.toContainText('fixture-key')
  await page.goBack()
  await expect(pulse).toBeVisible()
  expect(wire.calls(OPENAI_HOST)).toEqual([])
})

test('Sync distinguishes a key from a backup, surfaces a failed change, and retries once', async ({ page, wire }) => {
  await seed(page, wire, backedUp(), '/#view=settings')
  const sync = page.getByRole('button', { name: 'Sync & backup' })
  await expect(sync).toHaveAccessibleDescription('No confirmed backup yet')
  const prior = wire.github.events().filter(row => row.entity === 'observation').length
  await launch(page)
  wire.setDown(true)
  const health = await openLight(page, 'Health')
  await health.check(SWIM.name)
  await health.close()
  await page.clock.runFor(6000)
  await expect(page.getByRole('button', { name: 'Not everything is backed up' })).toBeVisible()
  await launch(page, '/#view=settings')
  await expect(sync).toHaveAccessibleDescription(/Backup needs attention .*1 change waiting/)
  await sync.click()
  const panel = page.getByRole('dialog', { name: 'Sync & backup' })
  await expect(panel).toContainText('no connection')
  wire.setDown(false)
  await panel.getByRole('button', { name: 'retry', exact: true }).click()
  await expect(panel.getByText(/^Last backup/)).toBeVisible()
  await expect(panel).not.toContainText('change waiting')
  await panel.getByRole('button', { name: 'Sync now' }).click()
  await expect(panel.getByText('Journal checked. No changes waiting.')).toBeVisible()
  await page.goBack()
  await expect(sync).toHaveAccessibleDescription(/^Last backup/)
  expect(wire.github.events().filter(row => row.entity === 'observation')).toHaveLength(prior + 1)
})
