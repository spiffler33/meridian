/**
 * Row 1. No context, then three that overlap, under names nobody would list.
 *
 * Asked of docs/meridian-2027/NEXT.md, "Tests that decide whether this can
 * ship": no mode, no season picker and no setup wall; a real decision can come
 * through protected time and then be gone; ending or editing one context leaves
 * the others exactly as they were.
 *
 * Proves: what is offered on the lake, in the journal and in Direction, and
 * what each step writes, in the production build.
 * Does not prove: that every possible pair of scopes was thought of. The rules
 * for which context speaks first are tested by the hundred in src/direction.
 */

import type { Locator, Page } from '@playwright/test'

import { ARBITRARY, RELEASE, noContext } from '../fixtures/compass'
import { directionReady } from '../support/direction'
import { sgt } from '../support/instants'
import { sceneReady, settled } from '../support/scene'
import { appReady, queuedEvents, seed } from '../support/seed'
import type { QueuedEvent } from '../support/seed'
import { expect, test } from '../support/test'
import { wakeAt } from '../support/waking'

const [LANTERNS, VARNISH, TIDES] = ARBITRARY

/** The words of a mode picker. None of them has any business on these three screens. */
const MODE_WORDS = /\b(seasons?|modes?|holiday mode|work-heavy|ordinary week|normal week|deep work|vacation)\b/i

/** Every control that offers one of a fixed set: the shape a mode switch would take. */
const pickers = (within: Locator) =>
  within.locator('select, datalist, [role="combobox"], [role="listbox"], [role="radiogroup"], [role="switch"], [role="tablist"], input[type="radio"]')

/** What is in force or coming up, by name, as the page lists them. */
async function listed(page: Page): Promise<string[]> {
  const contexts = (await directionReady(page)).section('Contexts')
  const ends = await contexts.getByRole('button', { name: /^End / }).all()
  return Promise.all(ends.map(async end => (await end.getAttribute('aria-label') ?? '').slice('End '.length)))
}

/** The last thing the journal holds about one context, by the name it was given. */
function lastOf(events: QueuedEvent[], name: string): { id: string; writes: number } {
  const made = events.find(event => event.entity === 'context' && event.fields?.label === name)
  if (made === undefined) throw new Error(`${name} was never written`)
  return { id: made.entityId, writes: events.filter(event => event.entityId === made.entityId).length }
}

test('with none in force there is no mode, no picker and nothing to set up', async ({ page, wire }) => {
  await seed(page, wire, noContext())
  const { now, pill, journal } = await sceneReady(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(pickers(now)).toHaveCount(0)
  expect(await now.innerText()).not.toMatch(MODE_WORDS)

  await pill.click()
  await settled(page, 'open')
  await expect(pickers(journal)).toHaveCount(0)
  expect(await journal.innerText()).not.toMatch(MODE_WORDS)

  await page.goto('/#view=direction')
  const { main, section } = await directionReady(page)
  await expect(pickers(main)).toHaveCount(0)
  expect(await main.innerText()).not.toMatch(MODE_WORDS)

  // A context is named by typing, and no name is suggested.
  await section('Contexts').getByRole('button', { name: 'Add a context' }).click()
  const form = section('Contexts').getByRole('form', { name: 'Add a context' })
  const name = form.getByRole('textbox', { name: 'Name', exact: true })
  await expect(name).toHaveValue('')
  await expect(name).not.toHaveAttribute('list', /.*/)
  await expect(name).not.toHaveAttribute('placeholder', /\S/)
  await expect(form.locator('select, datalist, [role="listbox"]')).toHaveCount(0)
  expect(await queuedEvents(page), 'looking is not setting anything up').toEqual([])
})

test('three overlap under any names; a decision comes through and goes; ending or editing one leaves the rest', async ({ page, wire }) => {
  await seed(page, wire, noContext(), '/#view=direction')
  const { addContext, section } = await directionReady(page)
  for (const { name, from, through, areas, asks } of ARBITRARY) {
    await addContext({ name, from, through, areas: [...areas], asks })
  }
  // All three at once. Adding the third ended, paused or replaced nothing.
  expect((await listed(page)).sort()).toEqual(ARBITRARY.map(context => context.name).sort())
  const written = await queuedEvents(page)
  const before = Object.fromEntries(ARBITRARY.map(({ name }) => [name, lastOf(written, name)]))
  for (const { name } of ARBITRARY) expect(before[name].writes, `${name} was written once`).toBe(1)

  // The protected one holds the lake, except for the one real thing due in it.
  await page.keyboard.press('n')
  const { heading, pill, markDone, journal } = await sceneReady(page)
  await expect(heading).toContainText(RELEASE.title)
  await expect(heading).toContainText('Due by 15:00')
  await pill.click()
  await settled(page, 'open')
  await markDone(RELEASE.title).click()
  await expect(heading).toContainText(LANTERNS.name)
  await expect(journal).not.toContainText('Due by')
  await page.reload()
  await appReady(page)
  await sceneReady(page)
  await expect(heading, 'and it stays gone').toContainText(LANTERNS.name)

  // End one. The other two are untouched: not in the list, and not in the journal.
  await page.goto('/#view=direction')
  const contexts = section('Contexts')
  await contexts.getByRole('button', { name: `End ${VARNISH.name}` }).click()
  await expect(contexts.getByRole('button', { name: `Undo ending ${VARNISH.name}` })).toBeVisible()
  expect((await listed(page)).sort()).toEqual([LANTERNS.name, TIDES.name].sort())
  let events = await queuedEvents(page)
  expect(lastOf(events, VARNISH.name).writes).toBe(2)
  expect(lastOf(events, LANTERNS.name).writes).toBe(1)
  expect(lastOf(events, TIDES.name).writes).toBe(1)

  // Bring it back, and it is the one that was ended and not a new one.
  await contexts.getByRole('button', { name: `Undo ending ${VARNISH.name}` }).click()
  await expect(contexts.getByRole('button', { name: `End ${VARNISH.name}` })).toBeVisible()
  expect((await listed(page)).sort()).toEqual(ARBITRARY.map(context => context.name).sort())
  expect(lastOf(await queuedEvents(page), VARNISH.name).id).toBe(before[VARNISH.name].id)

  // Edit another: a new last day, and only that.
  await contexts.getByRole('button', { name: `Edit ${LANTERNS.name}` }).click()
  const form = contexts.getByRole('form', { name: `Edit ${LANTERNS.name}` })
  await form.getByLabel('Through', { exact: true }).fill('2027-01-12')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toHaveCount(0)
  events = await queuedEvents(page)
  expect(lastOf(events, TIDES.name).writes).toBe(1)
  const edited = events.filter(event => event.entityId === before[LANTERNS.name].id).at(-1)
  expect(edited?.fields).toMatchObject({ endDay: '2027-01-12' })

  // Its last day is today, so tomorrow it is over and the other two are not.
  await page.keyboard.press('n')
  await sceneReady(page)
  await expect(heading).toContainText(LANTERNS.name)
  await wakeAt(page, sgt('2027-01-13', '09:00'))
  await expect(heading).not.toContainText(LANTERNS.name)
  await page.goto('/#view=direction')
  expect((await listed(page)).sort()).toEqual([TIDES.name, VARNISH.name].sort())
  expect(events.filter(event => event.entity === 'context' && event.type === 'delete')).toEqual([])
})

test.fixme(
  'with none in force Direction says nothing about it',
  { annotation: { type: 'waits for', description: 'the shell worker: NEXT.md, "Omit repeated empty-state sentences"' } },
  async ({ page, wire }) => {
    await seed(page, wire, noContext(), '/#view=direction')
    const { main } = await directionReady(page)
    // Ordinary preferences apply silently. An absence is not a sentence, and never the same one twice.
    await expect(main.getByText('No context is in force.')).toHaveCount(0)
    await expect(main.getByText('None in force right now.')).toHaveCount(0)
    await expect(main.getByText(/^Nothing written here\.$/)).toHaveCount(0)
  }
)
