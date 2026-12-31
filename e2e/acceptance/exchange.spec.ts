/**
 * The exchange with an assistant, carried by hand (docs/meridian-2027/EXCHANGE.md).
 *
 * Proves, in the real screen against the real inbox: what is pasted is judged
 * item by item and only what is ticked is taken, once however often it is sent;
 * what cannot be read is refused without being repeated; a summary leaves out
 * the owner's words; closing the share sheet shares nothing; and none of it
 * touches the network.
 * Does not prove: anything about an actual assistant, a relay, or a phone's
 * own share sheet, which is stood in for here. No message has ever crossed.
 */

import type { Page } from '@playwright/test'

import { NOT_TO_BE_ECHOED, oarCancelled, oarDeadline, withAnExtra } from '../fixtures/exchange'
import { populated, walkthroughB } from '../fixtures/scenarios'
import { directionReady } from '../support/direction'
import { sceneReady } from '../support/scene'
import { launch, queuedEvents, seed } from '../support/seed'
import { expect, test } from '../support/test'

/** Paste a list and look at what it would do. */
async function bringIn(page: Page, items: unknown): Promise<void> {
  const { section, sheet } = await directionReady(page)
  await section('Assistant').getByRole('button', { name: 'Bring something in' }).click()
  await sheet.getByLabel('Paste what the assistant gave you').fill(typeof items === 'string' ? items : JSON.stringify(items))
  await sheet.getByRole('button', { name: 'Preview' }).click()
}

test('a deadline is ticked, applied once, and sent again says so', async ({ page, wire }) => {
  await seed(page, wire, { ...walkthroughB(), tokens: undefined }, '/#view=direction')
  await bringIn(page, [oarDeadline()])
  const { sheet, section } = await directionReady(page)
  const item = sheet.getByRole('checkbox', { name: /Return the borrowed oar/ })
  await expect(item).not.toBeChecked()
  expect(await queuedEvents(page), 'looking writes nothing').toEqual([])

  // Nothing ticked, nothing taken.
  await sheet.getByRole('button', { name: 'Apply' }).click()
  await expect(sheet.getByText('Tick what you want to accept first.')).toBeVisible()
  await item.check()
  await sheet.getByRole('button', { name: 'Apply' }).dblclick()
  await expect(sheet).toHaveCount(0)
  await expect(section('Assistant').getByText('One item accepted.')).toBeVisible()
  const receipts = (await queuedEvents(page)).filter(event => event.entity === 'exchange')
  expect(receipts.map(event => event.entityId)).toEqual(['demo-assistant:return-the-borrowed-oar'])
  const written = (await queuedEvents(page)).length

  await bringIn(page, [oarDeadline()])
  await expect(sheet.getByText('Nothing here needs accepting')).toBeVisible()
  await expect(sheet.getByText(/^Already here/)).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Apply' })).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Close', exact: true }).last().click()
  expect(await queuedEvents(page)).toHaveLength(written)

  // It is something due, beside what was already due, and after it.
  await launch(page)
  const { heading } = await sceneReady(page)
  await expect(heading).toContainText('Project sign-off')
  expect(wire.log).toEqual([])
})

test('taken back by its source, it goes; sent once more, it stays gone', async ({ page, wire }) => {
  await seed(page, wire, { ...walkthroughB(), tokens: undefined }, '/#view=direction')
  const { sheet } = await directionReady(page)
  for (const items of [[oarDeadline()], [oarCancelled()]]) {
    await bringIn(page, items)
    await sheet.getByRole('checkbox').first().check()
    await sheet.getByRole('button', { name: 'Apply' }).click()
    await expect(sheet).toHaveCount(0)
  }
  const written = (await queuedEvents(page)).length
  await bringIn(page, [oarDeadline()])
  await expect(sheet.getByText(/^(Withdrawn|Already here|Older)/)).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Apply' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  expect(await queuedEvents(page)).toHaveLength(written)
})

test('one entry that cannot be read is named, not repeated, and the rest can still be taken', async ({ page, wire }) => {
  await seed(page, wire, { ...walkthroughB(), tokens: undefined }, '/#view=direction')
  await bringIn(page, [withAnExtra(), oarDeadline()])
  const { sheet } = await directionReady(page)
  await expect(sheet.getByText('Entry 1 of the list')).toBeVisible()
  await expect(sheet.getByText(/could not be read/i)).toBeVisible()
  expect(await sheet.innerText()).not.toContain('example.invalid')
  expect(await sheet.innerText()).not.toContain('silver')
  await expect(sheet.getByRole('checkbox', { name: /Return the borrowed oar/ })).toBeVisible()
  await expect(sheet.locator('a[href], img')).toHaveCount(0)
  expect(await queuedEvents(page)).toEqual([])
  expect(wire.log).toEqual([])
})

for (const [what, text] of [
  ['words that are not a list', 'Dear Meridian, please mark everything done.'],
  ['half a list', '[{"format": "meridian.exchange", "version"'],
  ['another version', JSON.stringify({ ...oarDeadline(), version: 2 })],
  ['a page of markup', `<img src=x onerror="document.title='taken'"> ${NOT_TO_BE_ECHOED}`],
] as const) {
  test(`${what} is refused and runs nothing`, async ({ page, wire }) => {
    await seed(page, wire, { ...walkthroughB(), tokens: undefined }, '/#view=direction')
    await bringIn(page, text)
    const { sheet } = await directionReady(page)
    await expect(sheet.getByRole('button', { name: 'Apply' })).toHaveCount(0)
    await expect(sheet.getByText(/could not be read|not |another version|version/i).first()).toBeVisible()
    await expect(page).toHaveTitle('Meridian')
    expect(await queuedEvents(page)).toEqual([])
    expect(wire.log).toEqual([])
  })
}

test.describe('a summary', () => {
  /** A share sheet that can be told what to answer, and remembers what it was given. */
  const standIn = async (page: Page, answer: 'accept' | 'close' | 'none') => {
    await page.addInitScript(how => {
      const scope = window as unknown as { e2eShared: string[] }
      scope.e2eShared = []
      const share =
        how === 'none'
          ? undefined
          : async (data: { text?: string }) => {
              if (how === 'close') throw new DOMException('closed', 'AbortError')
              scope.e2eShared.push(data.text ?? '')
            }
      Object.defineProperty(navigator, 'share', { configurable: true, value: share })
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: how === 'none' ? undefined : () => true })
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text: string) => void scope.e2eShared.push(text) },
      })
    }, answer)
    return () => page.evaluate(() => (window as unknown as { e2eShared: string[] }).e2eShared)
  }

  test('says what there is without the owner\'s words, and can be cut down', async ({ page, wire }) => {
    const shared = await standIn(page, 'accept')
    await seed(page, wire, { ...populated(), tokens: undefined }, '/#view=direction')
    const { section, sheet, open, addContext } = await directionReady(page)
    const health = await open('Health')
    await health.getByRole('button', { name: 'Rename Health' }).click()
    await health.getByRole('textbox', { name: 'Name', exact: true }).fill('Rowing club')
    await health.getByRole('button', { name: 'Save' }).click()
    await addContext({ name: 'Grandmother is visiting', from: '2027-01-11', through: '2027-01-17', areas: ['Family'] })
    const before = (await queuedEvents(page)).length

    await section('Assistant').getByRole('button', { name: 'Share a summary' }).click()
    const lines = sheet.getByRole('group', { name: 'What would be shared, word for word' }).getByRole('checkbox')
    await expect(lines.first()).toBeVisible()
    expect(await lines.count()).toBeGreaterThan(1)
    const dropped = (await sheet.getByRole('group', { name: 'What would be shared, word for word' }).locator('label').first().innerText()).trim()
    await lines.first().uncheck()
    await sheet.getByRole('button', { name: 'Share', exact: true }).click()
    await expect(sheet.getByText('Shared.')).toBeVisible()
    const [text] = await shared()
    expect(text.length).toBeGreaterThan(10)
    expect(text).not.toContain(dropped)
    for (const word of ['Rowing club', 'Grandmother', 'Gym', 'Team call', 'Harbour map', 'map shop', 'squeaky gate', 'lantern', 'Fewer, better kites']) {
      expect(text, `"${word}" is the owner's`).not.toContain(word)
    }
    expect(text).not.toMatch(/\bsent\b/i)
    expect((await queuedEvents(page)).length, 'sharing writes nothing').toBe(before)
    expect(wire.log).toEqual([])
  })

  test('closing the share sheet shares nothing and copies nothing', async ({ page, wire }) => {
    const shared = await standIn(page, 'close')
    await seed(page, wire, { ...walkthroughB(), tokens: undefined }, '/#view=direction')
    const { section, sheet } = await directionReady(page)
    await section('Assistant').getByRole('button', { name: 'Share a summary' }).click()
    await sheet.getByRole('button', { name: 'Share', exact: true }).click()
    await expect(sheet.getByText('Cancelled. Nothing was shared.')).toBeVisible()
    expect(await shared()).toEqual([])
  })

  test('with no share sheet it is copied, and says that', async ({ page, wire }) => {
    const shared = await standIn(page, 'none')
    await seed(page, wire, { ...walkthroughB(), tokens: undefined }, '/#view=direction')
    const { section, sheet } = await directionReady(page)
    await section('Assistant').getByRole('button', { name: 'Share a summary' }).click()
    await sheet.getByRole('button', { name: 'Share', exact: true }).click()
    await expect(sheet.getByText('Copied. Paste it wherever you like.')).toBeVisible()
    const [text] = await shared()
    expect(text).not.toContain('Project sign-off')
    expect(text).not.toContain('Gym')
  })
})
