/**
 * What was eaten, beside the owner's own number for it.
 *
 * Kept on the Pulse page on purpose: it is the owner's measure in its own unit,
 * where they go to look at it, and a fact rather than a grade.
 *
 * Proves: what the line says for a stated, an estimated, an unsized and an empty
 * day, and that it is on that page and not on the lake.
 * Does not prove: how a real coder sizes a meal. The codings are written here.
 */

import type { Page } from '@playwright/test'

import { NOW, TODAY } from '../fixtures/compass'
import { REPROACH } from '../support/habits'
import { sgt } from '../support/instants'
import { FakeDevice } from '../support/journal'
import { launch, seed } from '../support/seed'
import type { Scenario } from '../support/seed'
import { sceneReady } from '../support/scene'
import { expect, test } from '../support/test'

type Meal = { kcal: number | null; kcalSource: 'stated' | 'estimated' }

function oneMeal(name: string, meal?: Meal): Scenario {
  const device = new FakeDevice().profile(sgt('2027-01-02', '09:00'), { kcal_target: 2100 }).pulse(sgt(TODAY, '13:20'), 'pulse-gate', 'fixed the squeaky gate')
  if (meal !== undefined) {
    device.codedPulse(sgt(TODAY, '12:40'), 'pulse-meal', 'some of the stew', { signal: 'event', domain: 'household', activity: 'eating', nutrition: meal })
  }
  return { name, at: NOW, events: device.events }
}

/** The Pulse page's words, once its notes are on it. */
async function pulsePage(page: Page): Promise<string> {
  await launch(page, '/#view=pulse')
  await expect(page.getByText('fixed the squeaky gate')).toBeVisible()
  return page.locator('body').innerText()
}

test('a number the owner gave stands beside the target, without comment, and not on the lake', async ({ page, wire }) => {
  await seed(page, wire, oneMeal('stated', { kcal: 310, kcalSource: 'stated' }))
  const { now } = await sceneReady(page)
  expect(await now.innerText()).not.toMatch(/kcal/i)
  const said = await pulsePage(page)
  expect(said).toMatch(/\b310 kcal\b/)
  expect(said).not.toMatch(REPROACH)
})

test('a day with no food on it says nothing about food', async ({ page, wire }) => {
  await seed(page, wire, oneMeal('nothing'))
  expect(await pulsePage(page)).not.toMatch(/kcal/i)
})

// The owner asked for one number here (August 2026), and this build leaves the
// line as it is. These two hold it still; whether a guess should be marked is
// the owner's to decide (COMPASS-QA.md, "For the owner, later").
test('it is one number, whoever sized the meal', async ({ page, wire }) => {
  await seed(page, wire, oneMeal('guessed', { kcal: 640, kcalSource: 'estimated' }))
  expect(await pulsePage(page)).toMatch(/(^|\n)640 kcal · of 2,100/)
})

test('food that has no number is said with a plus', async ({ page, wire }) => {
  await seed(page, wire, oneMeal('unsized', { kcal: null, kcalSource: 'estimated' }))
  expect(await pulsePage(page)).toMatch(/(^|\n)0\+ kcal · of 2,100/)
})
