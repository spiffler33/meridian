/**
 * Row 4. Two sentences, said to the same screen, with two different effects.
 *
 *   "I swam yesterday, walked today and might swim tomorrow"
 *   "I did neither today"
 *
 * Each is said on a device of its own, and the two devices are identical until
 * then. What follows has to come from the sentence: the one records two things
 * on two days and leaves tomorrow alone, the other records two explicit noes,
 * and neither is met with a row of cheerful buttons that would have been there
 * whatever was said.
 *
 * The meaning is scripted (`support/interpreter`). This is not a test of how
 * well anything reads; it is a test that what was read, and only that, is what
 * happens.
 *
 * Proves: direct effects, proposals, the one question, and what leaves the
 * device, on the production build, over a real request to a real address.
 * Does not prove: that any service reads these sentences this way.
 */

import { PAGES, PLAN, SIGN_OFF, SWIM, TODAY, TOGETHER, WALK, YESTERDAY, fictionalOwner, swimmingAndWalking } from '../fixtures/compass'
import { openLight } from '../support/habits'
import { done, say, standingOn, understood } from '../support/notes'
import { FAKE_KEY } from '../support/protocol'
import { withService } from '../support/reading'
import { AREA_LABELS, sceneReady } from '../support/scene'
import { launch, queuedEvents, seed } from '../support/seed'
import { expect, test } from '../support/test'
import { ANTHROPIC_HOST, OPENAI_HOST } from '../support/wire'

const TOMORROW = '2027-01-13'
const THREE_THINGS = 'I swam yesterday, walked today and might swim tomorrow'
const NEITHER = 'I did neither today'

const waits = { annotation: { type: 'waits for', description: 'pulse: NEXT.md, "Pulse must understand the words", 2 and 3' } }

test.describe('from the same starting screen', () => {
  test.fixme('the two begin identical', waits, async ({ page, wire }) => {
    await seed(page, wire, swimmingAndWalking())
    const health = await openLight(page, 'Health')
    for (const habit of [SWIM.name, WALK.name]) await expect(health.row(habit).circle).not.toBeChecked()
    expect(await standingOn(page)).toEqual([])
  })

  withService.fixme(`“${THREE_THINGS}”`, waits, async ({ page, wire, service }) => {
    service.when(THREE_THINGS, {
      stated: [
        { goalId: SWIM.id, days: [YESTERDAY], times: 1, wording: 'swam yesterday' },
        { goalId: WALK.id, days: [TODAY], wording: 'walked today' },
      ],
      intended: [{ goalId: SWIM.id, day: TOMORROW, wording: 'might swim tomorrow' }],
    })
    await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
    const sheet = await say(page, THREE_THINGS)

    // Both are checked off directly, because both goals were opted in to that, and the receipt says which and when.
    const receipt = await understood(sheet)
    await expect(receipt.line(SWIM.name)).toContainText(/yesterday/i)
    await expect(receipt.line(WALK.name)).toContainText(/today/i)
    await expect(receipt.undo(SWIM.name)).toBeVisible()
    await expect(receipt.undo(WALK.name)).toBeVisible()
    expect(await standingOn(page)).toMatchObject([
      { goalId: SWIM.id, day: YESTERDAY, state: 'done', source: 'pulse' },
      { goalId: WALK.id, day: TODAY, state: 'done', source: 'pulse' },
    ])
    // Tomorrow is a thought. It is not checked, offered as done, or written anywhere as something that happened.
    await expect(sheet.getByRole('button', { name: /tomorrow/i })).toHaveCount(0)
    await expect(receipt.question).toHaveCount(0)
    expect((await queuedEvents(page)).filter(event => event.fields?.day === TOMORROW)).toEqual([])
    // And no blanket offers: these are the chips the sheet used to show whatever was said.
    await expect(receipt.offers).toHaveCount(0)
    for (const label of AREA_LABELS) await expect(sheet.getByRole('button', { name: label, exact: true })).toHaveCount(0)
    await done(page)

    const health = await openLight(page, 'Health')
    await expect(health.row(WALK.name).circle).toBeChecked()
    await expect(health.row(SWIM.name).circle, 'the swim was yesterday').not.toBeChecked()
    const month = await health.month(SWIM.name)
    expect(await month.days([YESTERDAY, TODAY, TOMORROW])).toEqual({
      confirmed: [YESTERDAY],
      unknown: [TODAY],
      future: [TOMORROW],
      missed: [],
      excused: [],
    })
    expect(service.timesAsked()).toBe(1)
  })

  withService.fixme(`“${NEITHER}”`, waits, async ({ page, wire, service }) => {
    service.when(NEITHER, {
      stated: [
        { goalId: SWIM.id, days: [TODAY], state: 'missed', wording: 'neither today' },
        { goalId: WALK.id, days: [TODAY], state: 'missed', wording: 'neither today' },
      ],
    })
    await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
    const sheet = await say(page, NEITHER)
    // Nothing positive is offered to somebody who has just said they did nothing.
    const receipt = await understood(sheet)
    for (const habit of [SWIM.name, WALK.name]) await expect(receipt.line(habit)).toContainText(/not done/i)
    await expect(receipt.offers).toHaveCount(0)
    for (const label of AREA_LABELS) await expect(sheet.getByRole('button', { name: label, exact: true })).toHaveCount(0)
    expect((await standingOn(page)).filter(fact => fact.state === 'done')).toEqual([])
    await done(page)

    const health = await openLight(page, 'Health')
    for (const habit of [SWIM.name, WALK.name]) {
      await expect(health.row(habit).circle).not.toBeChecked()
      await expect(health.row(habit).circle).toHaveAccessibleName(`${habit}, not done today`)
      const month = await health.month(habit)
      expect(await month.status(TODAY), `${habit}, and the owner said so`).toBe('missed')
      expect(await month.status(YESTERDAY), 'nobody mentioned yesterday').toBe('unknown')
      await month.back()
    }
    expect(service.timesAsked()).toBe(1)
  })
})

withService.fixme('a note that says no to something already checked off asks which it was, and takes nothing back by itself', waits, async ({ page, wire, service }) => {
  service.when(NEITHER, {
    stated: [
      { goalId: SWIM.id, days: [TODAY], state: 'missed', wording: 'neither today' },
      { goalId: WALK.id, days: [TODAY], state: 'missed', wording: 'neither today' },
    ],
  })
  await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
  const health = await openLight(page, 'Health')
  await health.check(SWIM.name)
  await health.close()
  const receipt = await understood(await say(page, NEITHER))
  await expect(receipt.line(WALK.name)).toContainText(/not done/i)
  await expect(receipt.question).toHaveCount(1)
  await expect(receipt.question).toHaveAccessibleName(new RegExp(SWIM.name))
  await done(page)
  await expect((await openLight(page, 'Health')).row(SWIM.name).circle, 'two words of the owner’s, and the owner has not chosen').toBeChecked()
  expect((await standingOn(page)).filter(fact => fact.goalId === SWIM.id)).toMatchObject([{ state: 'done', source: 'manual' }])
})

withService.fixme('an amount that falls short is on record and is not a check, and the rest of it makes one', waits, async ({ page, wire, service }) => {
  const SIX = 'Six pages and they were asleep'
  const TEN = 'And ten more after the story'
  const pages = (value: number, wording: string) => ({ stated: [{ goalId: PAGES.id, days: [TODAY], amount: { value, unit: 'pages', quality: 'stated' as const }, wording }] })
  service.when(SIX, pages(6, 'Six pages')).when(TEN, pages(10, 'ten more'))
  await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
  await expect((await understood(await say(page, SIX))).line(PAGES.name)).toContainText(/6 pages/)
  await done(page)
  const family = await openLight(page, 'Family')
  await expect(family.row(PAGES.name).circle, 'six are not ten, and nobody said that was all').not.toBeChecked()
  const month = await family.month(PAGES.name)
  expect(await month.status(TODAY)).toBe('unknown')
  await month.back()
  await family.close()

  await understood(await say(page, TEN))
  await done(page)
  await expect((await openLight(page, 'Family')).row(PAGES.name).circle).toBeChecked()
})

withService.fixme('each line can be taken back by itself, and put back', waits, async ({ page, wire, service }) => {
  service.when(THREE_THINGS, {
    stated: [
      { goalId: SWIM.id, days: [YESTERDAY], wording: 'swam yesterday' },
      { goalId: WALK.id, days: [TODAY], wording: 'walked today' },
    ],
  })
  await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
  const receipt = await understood(await say(page, THREE_THINGS))
  await receipt.undo(SWIM.name).click()
  await expect(receipt.offer(SWIM.name)).toBeVisible()
  expect((await standingOn(page)).map(fact => fact.goalId)).toEqual([WALK.id])
  await receipt.offer(SWIM.name).click()
  await expect(receipt.undo(SWIM.name)).toBeVisible()
  expect((await standingOn(page)).map(fact => [fact.goalId, fact.day])).toEqual([
    [SWIM.id, YESTERDAY],
    [WALK.id, TODAY],
  ])
  expect(service.timesAsked(), 'changing your mind asks nobody anything').toBe(1)
})

withService.fixme(
  'a service that could make nothing of it, or names a goal nobody has, changes nothing and keeps the note',
  waits,
  async ({ page, wire, service }) => {
    const USELESS = ['The heron is back', 'Did the thing with the thing', 'Swam on the thirtieth of February', 'Swam the day after tomorrow']
    service
      .when(USELESS[0], {})
      .when(USELESS[1], { stated: [{ goalId: 'goal-that-never-was', days: [TODAY] }] })
      .when(USELESS[2], { stated: [{ goalId: SWIM.id, days: ['2027-02-30'] }] })
      .when(USELESS[3], { stated: [{ goalId: SWIM.id, days: ['2027-01-14'] }] })
    await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
    for (const words of USELESS) {
      const receipt = await understood(await say(page, words))
      await expect(receipt.offers).toHaveCount(0)
      await done(page)
    }
    expect(await standingOn(page)).toEqual([])
    await sceneReady(page)
    await launch(page, '/#view=pulse')
    for (const words of USELESS) await expect(page.getByText(words)).toBeVisible()
  }
)

test.describe('what is only offered', () => {
  const MIXED = 'Finished the sign-off, and we have visitors until Monday'
  /** What only the owner's own tap may change. */
  const DELIBERATE = ['towerItem', 'areaLink', 'exchange', 'context', 'areaReport', 'directionPrefs', 'goal', 'profile']

  withService.fixme('something undertaken and a stretch of days are proposed, and nothing happens until each is tapped', waits, async ({ page, wire, service }) => {
    service.when(MIXED, {
      undertakings: [{ change: 'finished', title: 'the sign-off', wording: 'Finished the sign-off' }],
      contexts: [{ label: 'Visitors', from: TODAY, through: '2027-01-18', areas: ['family'], effect: 'protect', wording: 'visitors until Monday' }],
    })
    await seed(page, wire, { ...fictionalOwner(), meta: service.switchedOn })
    const receipt = await understood(await say(page, MIXED))
    await expect(receipt.line('Visitors')).toContainText(/today to Monday/i)
    const changed = async () => (await queuedEvents(page)).filter(event => DELIBERATE.includes(event.entity)).map(event => [event.entity, event.entityId])
    expect(await changed(), 'heard is not done').toEqual([])

    await receipt.question.getByRole('button', { name: 'Project sign-off' }).click()
    await expect(receipt.undo('Project sign-off')).toBeVisible()
    expect((await changed()).filter(([entity]) => entity === 'towerItem')).toEqual([['towerItem', SIGN_OFF]])
    expect((await changed()).map(([entity]) => entity), 'and the one tap did the one thing').not.toContain('context')
  })

  withService.fixme('a clear report for a habit that is not opted in waits for one tap', waits, async ({ page, wire, service }) => {
    const PLANNED = 'Planned the day before anything else'
    service.when(PLANNED, { stated: [{ goalId: PLAN.id, days: [TODAY], wording: 'Planned the day' }] })
    await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
    const receipt = await understood(await say(page, PLANNED))
    await expect(receipt.offer(PLAN.name)).toBeVisible()
    expect(await standingOn(page)).toEqual([])
    await receipt.offer(PLAN.name).click()
    await expect(receipt.undo(PLAN.name)).toBeVisible()
    expect(await standingOn(page)).toMatchObject([{ goalId: PLAN.id, day: TODAY, state: 'done', source: 'pulse' }])
  })

  withService.fixme('two things it is unsure of are one question, and no answer is an answer', waits, async ({ page, wire, service }) => {
    const VAGUE = 'Bit of a splash and a wander, more or less'
    service.when(VAGUE, {
      stated: [
        { goalId: SWIM.id, days: [TODAY], sure: false, wording: 'Bit of a splash' },
        { goalId: WALK.id, days: [TODAY], sure: false, wording: 'a wander' },
      ],
    })
    await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
    const receipt = await understood(await say(page, VAGUE))
    await expect(receipt.question, 'one question').toHaveCount(1)
    await expect(receipt.offers).toHaveCount(0)
    expect(await standingOn(page)).toEqual([])
    await done(page)
    expect(await standingOn(page), 'closing the sheet is not a yes').toEqual([])
  })

  withService.fixme('somebody who is only mentioned is not an evening spent with them', waits, async ({ page, wire, service }) => {
    const NAMED = 'Must ring my sister about supper some time'
    service.when(NAMED, { mentioned: [{ goalId: TOGETHER.id, day: TODAY, wording: 'my sister about supper' }] })
    await seed(page, wire, { ...swimmingAndWalking(), meta: service.switchedOn })
    const receipt = await understood(await say(page, NAMED))
    await expect(receipt.offers).toHaveCount(0)
    await expect(receipt.question).toHaveCount(0)
    await done(page)
    expect(await standingOn(page)).toEqual([])
  })
})

withService.fixme(
  'what leaves the device is the note and the names of things, and nothing about how they are going',
  { annotation: { type: 'waits for', description: 'pulse: one request per saved note' } },
  async ({ page, wire, service }) => {
    const NOTE = 'Long day, short supper'
    const scenario = fictionalOwner()
    await seed(page, wire, { ...scenario, meta: service.switchedOn })
    await understood(await say(page, NOTE))
    await done(page)
    expect(service.timesAsked()).toBe(1)
    const [{ request }] = service.asked
    const sent = JSON.parse(request.body) as { text: string; goals: Record<string, unknown>[] }
    expect(sent.text).toBe(NOTE)
    expect(Object.keys(sent).sort()).toEqual(['at', 'day', 'format', 'goals', 'morning', 'noteId', 'revision', 'text', 'version', 'zone'])
    for (const goal of sent.goals) expect(Object.keys(goal).sort()).toEqual(['aliases', 'area', 'counted', 'id', 'title', 'unit'])

    // No earlier note, no commitment, no context, no old reflection and no entry of the calendar.
    const WORDS: Partial<Record<string, string>> = { pulse: 'text', towerItem: 'text', context: 'label', dailyEntry: 'reflection' }
    const kept = scenario.events.flatMap(({ entity, fields }) => fields?.[WORDS[entity] ?? ''] ?? [])
    const planned = (JSON.parse(scenario.mirror?.text ?? '{}') as { events: { title: string }[] }).events.map(event => event.title)
    expect(kept.length).toBeGreaterThan(10)
    expect(planned.length).toBeGreaterThan(0)
    for (const words of [...kept, ...planned]) expect(request.body).not.toContain(words)

    // No key but the service's own, and nobody else was told.
    expect(request.headers.authorization).toBe(`Bearer ${FAKE_KEY}`)
    expect(request.headers.cookie).toBeUndefined()
    expect([...wire.calls(ANTHROPIC_HOST), ...wire.calls(OPENAI_HOST)]).toEqual([])
  }
)
