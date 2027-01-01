/**
 * Somebody's own settings, all the way through.
 *
 * Five intentions and twelve habits across four areas, with the fifth area
 * holding an intention and nothing to check, brought in through the real import
 * screen onto a device that already has a life on it. Then every place they are
 * meant to show: the lights, the journal, a month, Year, Direction, Pulse, and
 * the file handed out again.
 *
 * The profile is docs/meridian-2027/examples/settings-complete.example.json,
 * read from there. Everybody in it is invented. What a note means is scripted.
 *
 * Proves: what is in the file is what is on the screens, once each, offline too,
 * and that nothing that was there before is disturbed.
 * Does not prove: that the owner's own file does the same. It is private.
 */

import type { Page } from '@playwright/test'

import { A_LONG_TIME_AGO, TODAY, YESTERDAY } from '../fixtures/compass'
import { BEFORE, COMPLETE, HABITS, INTENTIONS, LIGHTS, OWN, PROFILE, aLifeBefore, aLifeWithHabits } from '../fixtures/personal'
import { fresh } from '../fixtures/scenarios'
import { directionReady } from '../support/direction'
import { PERCENT, REPROACH, drawn, openLight } from '../support/habits'
import type { JournalEvent } from '../support/journal'
import { done, say, standingOn, understood } from '../support/notes'
import { withService } from '../support/reading'
import { sceneReady, settled } from '../support/scene'
import type { AreaLabel } from '../support/scene'
import { appReady, launch, queuedEvents, seed } from '../support/seed'
import { bringIn, exported, previewOf } from '../support/settings'
import { expect } from '../support/test'

const JOURNAL = 'My journal, on all my devices'
const habit = (name: string) => HABITS.find(one => one.name === name)!
const light = (area: keyof typeof LIGHTS) => LIGHTS[area] as AreaLabel

/** What one old day says, with what is in its box. */
async function dayOf(page: Page, day: string): Promise<string> {
  await launch(page, `/#view=habits&date=${day}`)
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('heading', { name: 'Note', exact: true })).toBeVisible()
  // The box comes once the day has been read, and not at all on a day without a note until it is asked for.
  await page.waitForTimeout(600)
  const box = sheet.getByRole('textbox')
  const written = (await box.count()) > 0 ? await box.inputValue() : ''
  return `${await sheet.innerText()}\nIN THE BOX: ${written}`
}

withService.describe('the import screen', () => {
  withService('says what would change, in words, and that nothing was left unread', async ({ page, wire, service }) => {
    await seed(page, wire, { ...aLifeBefore(), meta: service.switchedOn })
    const sheet = await previewOf(page, COMPLETE, 'file')
    await expect(sheet.getByRole('heading', { name: 'What would change' })).toBeVisible()
    const said = await sheet.innerText()
    for (const goal of PROFILE.goals) expect(said).toContain(goal.text)
    for (const { name } of HABITS) expect(said).toContain(`called ${name}`)
    // A limit in days is a limit in days, and its cap is said.
    expect(said).toMatch(/at most 3 per week[\s\S]*at most 2 days per week[^\n]*0\.7/)
    await expect(sheet.getByText('Not read')).toHaveCount(0)
    expect(await queuedEvents(page), 'looking changes nothing').toEqual([])
  })

  withService('names a field it does not know by its path, and refuses a bad value by its own', async ({ page, wire }) => {
    await seed(page, wire, aLifeBefore())
    const odd = JSON.parse(COMPLETE)
    odd.goals[6].colour = 'green'
    let sheet = await previewOf(page, JSON.stringify(odd))
    await expect(sheet.getByText('Not read')).toBeVisible()
    await expect(sheet.getByText('goals[6].colour')).toBeVisible()

    const bad = JSON.parse(COMPLETE)
    bad.goals[8].limit.max = -2
    sheet = await previewOf(page, JSON.stringify(bad))
    await expect(sheet.getByText(/goals\[8\]\.limit\.max/)).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Apply' })).toHaveCount(0)
    expect(await queuedEvents(page)).toEqual([])
    await launch(page)
    await expect((await openLight(page, 'Health')).sheet).not.toContainText('Stretch before the day starts')
  })
})

/** Three of the twelve were here before, as version 1 knew them, and in the journal. */
const ALREADY = ['Swim now and then', 'Not too many late suppers', 'Supper together'] as const

async function onTheLights(page: Page, habits: readonly { name: string; area: string }[], left: Partial<Record<string, string>> = {}): Promise<void> {
  await launch(page)
  for (const [area, label] of Object.entries(LIGHTS)) {
    const sheet = await openLight(page, label as AreaLabel)
    const names = [...habits.filter(one => one.area === area).map(one => left[one.name] ?? one.name), ...(area === 'build' ? [OWN.name] : [])]
    for (const name of names) await expect(sheet.row(name).circle.or(sheet.sheet.getByRole('img', { name: new RegExp(`^${name}, `) })), name).toHaveCount(1)
    await expect(sheet.sheet.getByText('Open its month'), `${label}: as many rows as there are habits, and no more`).toHaveCount(names.length)
    await expect(sheet.sheet.getByText(INTENTIONS.find(one => one.area === area)!.text)).toHaveCount(1)
    await sheet.close()
  }
}

withService('as the screen offers it: twelve habits and five intentions, once each, and a second time changes nothing', async ({ page, wire }) => {
  await seed(page, wire, aLifeBefore())
  const sheet = await previewOf(page, COMPLETE, 'file')
  await expect(sheet.getByText('17 goals in this file: 12 habits, 5 intentions. 17 will be added or changed here.')).toBeVisible()
  await expect(sheet.getByRole('radio', { name: JOURNAL }), 'some are in the journal, so that is where it opens').toBeChecked()
  await expect(sheet.getByText('Some of these are already in your journal, so changes to them have to go there.')).toBeVisible()
  await expect(sheet.getByText(OWN.name), 'what the file does not mention is named, and stays').toBeVisible()
  await sheet.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText(/^Imported, into your journal\./)).toBeVisible()
  await page.reload()
  await appReady(page)
  await onTheLights(page, HABITS)
  const again = await previewOf(page, COMPLETE)
  await expect(again.getByText('Nothing in this file would change anything.')).toBeVisible()
  await expect(again.getByRole('button', { name: 'Apply' })).toHaveCount(0)
})

withService('kept on this device instead: what it will leave alone is said before, done, and said after', async ({ page, wire }) => {
  await seed(page, wire, aLifeBefore())
  const sheet = await previewOf(page, COMPLETE)
  await sheet.getByRole('radio', { name: 'This device only' }).check()
  await expect(sheet.getByText('14 will be added or changed here; 3 stay as they are in your journal.', { exact: false })).toBeVisible()
  const said = await sheet.innerText()
  const [, leaves, changes] = /ALREADY IN YOUR JOURNAL([\s\S]*)WHAT WOULD CHANGE([\s\S]*)/i.exec(said) ?? []
  for (const text of ALREADY) {
    expect(leaves, text).toContain(text)
    expect(changes, 'and no change to it is promised').not.toContain(`Goal · ${text}`)
  }
  await sheet.getByRole('button', { name: 'Apply' }).click()
  const receipt = page.getByText(/^Imported, on this device only\./)
  await expect(receipt).toContainText('3 were left as they are, because they are already in your journal')
  for (const text of ALREADY) await expect(receipt).toContainText(text)
  expect(await queuedEvents(page)).toEqual([])
  await onTheLights(page, HABITS, { Swim: ALREADY[0], 'Late suppers': ALREADY[1], 'Supper together': ALREADY[2] })

  // The way to the rest of it is the same file again, into the journal. Nothing comes twice.
  const again = await previewOf(page, COMPLETE)
  await expect(again.getByRole('radio', { name: JOURNAL })).toBeChecked()
  await again.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText(/^Imported, into your journal\./)).toBeVisible()
  await onTheLights(page, HABITS)
})

withService('on a device with nothing on it, all seventeen are simply added', async ({ page, wire }) => {
  await seed(page, wire, fresh())
  const sheet = await previewOf(page, COMPLETE)
  await expect(sheet.getByText('17 goals in this file: 12 habits, 5 intentions. All 17 would be added.')).toBeVisible()
  await expect(sheet.getByRole('radio', { name: 'This device only' })).toBeChecked()
  await sheet.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText(/^Imported, on this device only\./)).toBeVisible()
  await launch(page)
  const health = await openLight(page, 'Health')
  await expect(health.sheet.getByText('Open its month')).toHaveCount(4)
})

withService('what was there before is there after, word for word', async ({ page, wire }) => {
  withService.setTimeout(120_000)
  const scenario = aLifeBefore()
  await seed(page, wire, scenario)
  const DAYS = [BEFORE.day, A_LONG_TIME_AGO.day, '2027-01-08']
  const before: string[] = []
  for (const day of DAYS) before.push(await dayOf(page, day))
  expect(before[0]).toContain(BEFORE.note)
  for (const words of [BEFORE.pulse, BEFORE.tick, OWN.name]) expect(before[0]).toContain(words)
  expect(before[1]).toContain(A_LONG_TIME_AGO.note)

  await bringIn(page, COMPLETE, JOURNAL)
  const after: string[] = []
  for (const day of DAYS) after.push(await dayOf(page, day))
  // The file also says where its owner's days are counted, so a clock on a note reads another hour. Nothing else moves.
  const timeless = (said: string) => said.replace(/\b\d\d:\d\d\b/g, '--:--')
  expect(after.map(timeless)).toEqual(before.map(timeless))
  await launch(page, '/#view=tower')
  for (const text of ['Oil the oarlocks', 'Order lantern paper']) await expect(page.getByRole('dialog').getByText(text)).toBeVisible()
  // An import writes goals and preferences. It touches nothing else, and takes nothing away.
  const written = (await queuedEvents(page)) as unknown as JournalEvent[]
  expect([...new Set(written.map(event => event.entity))].sort()).toEqual(['directionPrefs', 'goal'])
  expect(written.filter(event => event.type === 'delete')).toEqual([])
  expect(written.map(event => event.entityId)).not.toContain(OWN.id)
})

withService('each habit asks for what the file says, on the days it says', async ({ page, wire }) => {
  withService.setTimeout(150_000)
  await seed(page, wire, aLifeWithHabits())
  await bringIn(page, COMPLETE, JOURNAL)
  await launch(page)
  const says = { useInnerText: true }
  const health = await openLight(page, light('health'))
  // Soup at ten and toast after it: two notes, one evening, one day of two.
  await expect(health.row('Late suppers').line).toContainText(/it happened on 1 day this week/i, says)
  await expect(health.row('Late suppers').line).not.toContainText(/of 2|twice|2 days/i, says)
  await expect(health.row('Swim').line).toContainText(/3 days a week/i, says)
  await expect(health.row('Stretch').line).toContainText(/5 days in a row/i, says)
  await expect(health.sheet.getByRole('img', { name: /^Harbour walk, day off today$/ }), 'a weekend walk on a Tuesday').toBeVisible()
  const text = await health.sheet.innerText()
  expect(text).not.toMatch(PERCENT)
  expect(text).not.toMatch(REPROACH)
  await health.close()

  const work = await openLight(page, light('work'))
  await expect(work.row('Bench').line).toContainText(/10 hours a week/i, says)
  // No number was ever put on it, so none is shown, and it can be ticked all the same.
  await expect(work.row('Leave before dark').line).not.toContainText(/a week|a day|a month|\bof\b/i, says)
  await work.check('Leave before dark')
  const plan = await work.month('Plan the day')
  expect(await plan.status('2027-01-09'), 'a Saturday').toBe('excused')
  expect(await plan.status('2027-01-08'), 'the Friday before it').toBe('confirmed')
  await plan.back()
  await work.close()

  const build = await openLight(page, light('build'))
  const catalogue = await build.month('Catalogue')
  expect(await catalogue.status('2027-01-02'), 'before it was asked of anybody').toBe('excused')
  expect(await catalogue.status('2027-01-05'), 'and after: blank is blank').toBe('unknown')
  await catalogue.back()
  await build.close()

  const family = await openLight(page, light('family'))
  await expect(family.row('Supper together').line).toContainText(/1 of 4 days this week/i, says)
  await expect(family.row('Orchard').line).toContainText(/1 of 2 this month/i, says)
  await family.close()

  const self = await openLight(page, light('self'))
  await expect(self.sheet.getByText('Keep a corner of each week for wandering')).toBeVisible()
  await expect(self.sheet.getByRole('checkbox'), 'nothing is asked of it').toHaveCount(0)
})

withService('Year leads with the five intentions, and a habit is three taps deep: its area, its month, its day', async ({ page, wire }) => {
  withService.setTimeout(120_000)
  await seed(page, wire, aLifeWithHabits())
  await bringIn(page, COMPLETE, JOURNAL)
  await launch(page, '/#view=year')
  const intentions = page.getByRole('region', { name: 'Intentions' })
  const areas = intentions.getByRole('listitem').filter({ hasText: /./ })
  const said = await intentions.innerText()
  let at = -1
  for (const [area, label] of Object.entries(LIGHTS)) {
    const { text } = INTENTIONS.find(one => one.area === area)!
    await expect(areas.filter({ hasText: label }).filter({ hasText: text }).first()).toBeVisible()
    const here = said.indexOf(text, said.indexOf(label))
    expect(here, `${label}, in its place`).toBeGreaterThan(at)
    at = here
  }
  for (const { name } of HABITS) await expect(intentions.getByRole('button', { name, exact: true }), 'folded until asked for').toHaveCount(0)
  for (const area of ['health', 'work', 'family', 'build'] as const) {
    const names = [...HABITS.filter(one => one.area === area).map(one => one.name), ...(area === 'build' ? [OWN.name] : [])]
    const more = intentions.getByRole('button', { name: new RegExp(`^${names.length} habits, ${LIGHTS[area]}$`) })
    await more.click()
    for (const name of names) await expect(intentions.getByRole('button', { name, exact: true })).toHaveCount(1)
    await more.click()
  }
  await expect(intentions.getByRole('button', { name: /habits?, Self$/ }), 'an intention can stand alone').toHaveCount(0)
  for (const words of [PERCENT, REPROACH, /\b(consistency|perfect days?|active days|longest streak)\b/i]) expect(await page.getByRole('main').innerText()).not.toMatch(words)

  // Last year's December, from this habit's own row of months.
  await page.getByRole('button', { name: 'Back to 2026' }).click()
  await intentions.getByRole('button', { name: /habits, Health$/ }).click()
  await intentions.getByRole('list', { name: 'Swim, 2026 month by month' }).getByRole('button', { name: 'December, 5 days' }).click()
  const month = page.getByRole('dialog', { name: 'Swim', exact: true })
  await expect(month.getByRole('grid', { name: /December 2026/ })).toBeVisible()
  await expect(month).toContainText(/5 days\s*in December/)
  await page.goBack()
  await expect(month).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '2026' })).toBeVisible()
  expect((await queuedEvents(page)).filter(event => event.entity === 'observation'), 'looking back writes nothing').toEqual([])
})

withService('Direction lists each once, and saving one untouched loses none of it', async ({ page, wire }) => {
  withService.setTimeout(150_000)
  await seed(page, wire, aLifeBefore())
  await bringIn(page, COMPLETE, JOURNAL)
  await launch(page, '/#view=direction')
  const { open } = await directionReady(page)
  for (const [area, label] of Object.entries(LIGHTS)) {
    const panel = await open(label)
    for (const goal of PROFILE.goals.filter(one => one.area === area)) {
      await expect(panel.getByRole('button', { name: `Edit ${goal.name ?? goal.text}`, exact: true }), goal.text).toHaveCount(1)
    }
    expect(await panel.getByRole('button', { name: /^Edit / }).count()).toBe(PROFILE.goals.filter(one => one.area === area).length + (area === 'build' ? 1 : 0))
  }
  const wrote = (await queuedEvents(page)).length
  for (const name of ['Late suppers', 'Bench', 'Catalogue']) {
    const panel = await open(LIGHTS[habit(name).area])
    await panel.getByRole('button', { name: `Edit ${name}`, exact: true }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  }
  // It may note that it was last saved here. It may not touch one thing the file said.
  expect((await queuedEvents(page)).slice(wrote).flatMap(event => Object.keys(event.fields ?? {})).filter(field => field !== 'source')).toEqual([])

  const handed = await exported(page)
  expect(handed.weights).toEqual(PROFILE.weights)
  for (const goal of PROFILE.goals) {
    const out = handed.goals.find(one => one.id === goal.id)
    expect(out, goal.text).toMatchObject(goal)
  }
  expect(handed.goals.find(one => one.id === habit('Late suppers').id)?.limit).toEqual({ max: 2, per: 'week', unit: 'days', cap: 0.7 })
  expect(handed.goals).toHaveLength(PROFILE.goals.length + 1)
  // And brought in again, it is the same life.
  const sheet = await previewOf(page, JSON.stringify(handed))
  await expect(sheet.getByText('Nothing in this file would change anything.')).toBeVisible()
})

withService('a tick made in the journal is one fact in the light, its month and Year, after a restart too', async ({ page, wire }) => {
  withService.setTimeout(120_000)
  await seed(page, wire, aLifeWithHabits())
  await bringIn(page, COMPLETE, JOURNAL)
  await launch(page)
  const { pill } = await sceneReady(page)
  await pill.click()
  const { journal } = await sceneReady(page)
  await settled(page, 'open')
  await journal.getByRole('button', { name: /today.s habits/i }).click()
  // Everything asked today, from every light. The weekend's walk is not.
  for (const { name } of HABITS.filter(one => one.name !== 'Harbour walk')) await expect(journal.getByRole('checkbox', { name: new RegExp(`^${name}, `) }), name).toHaveCount(1)
  await expect(journal.getByRole('checkbox', { name: /^Harbour walk, / })).toHaveCount(0)
  const swim = journal.getByRole('checkbox', { name: /^Swim, / })
  await swim.click()
  await expect(swim).toBeChecked()
  const id = habit('Swim').id
  expect(await standingOn(page)).toMatchObject([{ id: `m:${id}:${TODAY}`, state: 'done' }])

  await page.reload()
  await appReady(page)
  await launch(page)
  const health = await openLight(page, light('health'))
  await expect(health.row('Swim').circle).toBeChecked()
  await expect(health.row('Swim').line).toContainText(/1 of 3 days this week/i, { useInnerText: true })
  const month = await health.month('Swim')
  expect(await month.status(TODAY)).toBe('confirmed')
  const day = await dayOf(page, TODAY)
  expect(day).toContain('Swim')
  expect(await standingOn(page)).toHaveLength(1)
})

withService('one note about four of them, one taken back, and a figure put right', async ({ page, wire, service }) => {
  withService.setTimeout(150_000)
  const FOUR = 'Swam before work, three good hours at the bench, supper at the long table and then soup far too late'
  const RIGHT = 'Make that five hours at the bench, not three'
  const hours = (value: number, quality: 'stated' | 'corrected', wording: string) => ({ goalId: habit('Bench').id, days: [TODAY], amount: { value, unit: 'hours', quality, total: true }, wording })
  service
    .when(FOUR, {
      stated: [
        { goalId: habit('Swim').id, days: [TODAY], wording: 'Swam before work' },
        hours(3, 'stated', 'three good hours at the bench'),
        { goalId: habit('Supper together').id, days: [TODAY], wording: 'supper at the long table' },
        { goalId: habit('Late suppers').id, days: [TODAY], wording: 'soup far too late' },
      ],
    })
    .when(RIGHT, { stated: [hours(5, 'corrected', 'five hours at the bench')] })
  await seed(page, wire, { ...aLifeWithHabits(), meta: service.switchedOn })
  await bringIn(page, COMPLETE, JOURNAL)
  await launch(page)
  const receipt = await understood(await say(page, FOUR))
  for (const name of ['Swim', 'Late suppers']) await expect(receipt.undo(name), `${name} is opted in`).toBeVisible()
  for (const name of ['Bench', 'Supper together']) {
    await expect(receipt.undo(name), `${name} asks first`).toHaveCount(0)
    await receipt.offer(name).click()
    await expect(receipt.undo(name)).toBeVisible()
  }
  const facts = async () => (await standingOn(page)).map(fact => `${fact.goalId} ${fact.day} ${fact.state}`).sort()
  const all = ['Bench', 'Late suppers', 'Supper together', 'Swim'].map(name => `${habit(name).id} ${TODAY} done`).sort()
  expect(await facts()).toEqual(all)
  await receipt.undo('Swim').click()
  await expect(receipt.offer('Swim')).toBeVisible()
  expect(await facts()).toEqual(all.filter(fact => !fact.startsWith(habit('Swim').id)))
  await done(page)

  const work = await openLight(page, light('work'))
  await expect(work.row('Bench').line).toContainText(/3 of 10 hours this week/i, { useInnerText: true })
  await work.close()
  const second = await understood(await say(page, RIGHT))
  await second.offer('Bench').click()
  await expect(second.undo('Bench')).toBeVisible()
  await done(page)
  await expect((await openLight(page, light('work'))).row('Bench').line, 'five, not eight').toContainText(/5 of 10 hours this week/i, { useInnerText: true })
  await page.keyboard.press('Escape')
  const health = await openLight(page, light('health'))
  await expect(health.row('Swim').circle).not.toBeChecked()
  await expect(health.row('Late suppers').line).toContainText(/it happened today/i, { useInnerText: true })
  const suppers = await health.month('Late suppers')
  expect((await suppers.days([YESTERDAY, TODAY])).confirmed, 'two evenings now').toEqual([YESTERDAY, TODAY])
  await suppers.back()
  await health.close()
  await expect((await openLight(page, light('family'))).row('Supper together').line).toContainText(/2 of 4 days this week/i, { useInnerText: true })
  expect(service.timesAsked()).toBe(2)
})

withService('the weights in the file are the ones the lights are drawn with', async ({ page, wire }) => {
  withService.setTimeout(120_000)
  const levels = async () => {
    await launch(page)
    return Promise.all(Object.values(LIGHTS).map(async label => (await drawn(page, label as AreaLabel)).glow))
  }
  await seed(page, wire, aLifeWithHabits())
  const plain = JSON.parse(COMPLETE)
  delete plain.weights
  await bringIn(page, JSON.stringify(plain), JOURNAL)
  const usual = await levels()
  await bringIn(page, COMPLETE, JOURNAL)
  const own = await levels()
  const moved = own.filter((glow, index) => Math.abs(glow - usual[index]) > 0.0005)
  expect(moved.length, `drawn ${usual.join(' ')} and then ${own.join(' ')}`).toBeGreaterThan(0)
  expect(own[4], 'an area with nothing weighed stays in the middle').toBeCloseTo(0.65, 3)
})

withService('with no network, all of it is still there and still works', async ({ page, wire, origin }) => {
  withService.setTimeout(150_000)
  await seed(page, wire, aLifeWithHabits())
  await bringIn(page, COMPLETE, JOURNAL)
  await launch(page)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  wire.setDown(true)
  await origin.stop()
  await page.reload()
  await appReady(page)
  for (const [area, label] of Object.entries(LIGHTS)) {
    const sheet = await openLight(page, label as AreaLabel)
    await expect(sheet.sheet.getByText('Open its month')).toHaveCount(HABITS.filter(one => one.area === area).length + (area === 'build' ? 1 : 0))
    await sheet.close()
  }
  const family = await openLight(page, light('family'))
  await family.check('Read aloud')
  await family.close()
  await page.goto(`/#view=year`)
  await page.reload()
  await appReady(page)
  for (const { text } of INTENTIONS) await expect(page.getByText(text).first()).toBeVisible()
  await page.goto('/')
  await page.reload()
  await appReady(page)
  await expect((await openLight(page, light('family'))).row('Read aloud').circle).toBeChecked()
})
