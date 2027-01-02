/**
 * The morning walkthrough, step 4, and what has to stay true around it.
 *
 * Neither browser here has a microphone, which is the point of this file: the
 * keyboard is the whole way through, start to finish. Speaking is voice.spec.ts.
 *
 * Proves: a note and the change approved with it are durable once, survive a
 * reload with no network at all, keep the minute they were begun, and say
 * honestly that they are not backed up; no unavailable service holds them up.
 * Does not prove: an iPhone's keyboard, its dictation key, or its storage.
 */

import { SIGN_OFF, populated, walkthroughB } from '../fixtures/scenarios'
import { workerInControl } from '../support/assets'
import { sgt } from '../support/instants'
import { sceneReady, settled } from '../support/scene'
import { appReady, jumpTo, launch, queuedEvents, readStore, seed, writeStores } from '../support/seed'
import type { QueuedEvent } from '../support/seed'
import { expect, test } from '../support/test'
import type { WireAnswer } from '../support/wire'

const AT = sgt('2027-01-12', '14:15')
const ANTHROPIC = 'api.anthropic.com'

/** The same test on an address of its own, whose server can be switched off. */
const installed = test.extend({
  baseURL: async ({ origin }, provide) => {
    await provide(origin.url)
  },
})

const pulsesIn = (events: QueuedEvent[]) => events.filter(event => event.entity === 'pulse')
/** What the owner did. A device's first note also writes the coder's vocabulary, as it always has. */
const deedsIn = (events: QueuedEvent[]) => events.filter(event => event.entity !== 'pulseVocab')

/** A well-formed answer from the language service. */
function coded(activity: string): WireAnswer {
  const coding = {
    signal: 'event',
    domain: null,
    activity,
    people: [],
    span: { start: '2027-01-12T06:15:00.000Z', end: null, approx: false },
    nutrition: null,
    corrections: [],
  }
  return { status: 200, body: { content: [{ type: 'text', text: JSON.stringify({ observations: [], intentions: [], morning: [], contexts: [], commitments: [], ledger: coding }) }], stop_reason: 'end_turn' } }
}

installed('4. a note and the change approved with it are there once, reopened with nothing to talk to', async ({ page, wire, origin }) => {
  await seed(page, wire, { ...walkthroughB(), tokens: { journal: true, mirror: true } })
  await workerInControl(page)
  const { now, heading, pulse, sheet } = await sceneReady(page)
  wire.setDown(true)

  await pulse.click()
  await expect(sheet.getByText(/Type it here\./)).toBeVisible()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('Signed the project off')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
  await expect(sheet.getByText('14:15 · on this device')).toBeVisible()
  // Offered, not done: saving the words changed nothing else.
  expect(deedsIn(await queuedEvents(page)).map(event => event.entity)).toEqual(['pulse'])
  await sheet.getByRole('button', { name: 'Mark Project sign-off done' }).click()
  await expect(sheet.getByRole('button', { name: 'Undo Mark Project sign-off done' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(sheet).toHaveCount(0)
  await expect(heading).toContainText('Open until 16:00')

  await page.clock.runFor(6_000)
  const warning = now.getByRole('button', { name: 'Not everything is backed up' })
  await expect(warning).toBeVisible()

  // Twenty-five minutes later, with no server and no network.
  await origin.stop()
  await jumpTo(page, AT + 25 * 60_000)
  await page.reload()
  await appReady(page)
  const again = await sceneReady(page)
  await expect(again.heading).toContainText('Open until 16:00')
  await expect(again.now.getByRole('button', { name: 'Not everything is backed up' })).toBeVisible()
  const queued = deedsIn(await queuedEvents(page))
  expect(queued.map(event => [event.entity, event.fields?.text ?? event.fields?.status])).toEqual([
    ['pulse', 'Signed the project off'],
    ['towerItem', 'done'],
  ])
  const begun = Date.parse(String(queued[0].fields?.at))
  expect(begun - AT, 'the minute it was begun, not the minute it was saved').toBeLessThan(60_000)

  // `p` is the sheet now. The history behind it is an address.
  await page.evaluate(() => {
    location.hash = '#view=pulse'
  })
  const line = page.getByRole('listitem').filter({ hasText: 'Signed the project off' })
  await expect(line).toHaveCount(1)
  await expect(line).toContainText('14:15')
  expect(await readStore(page, 'pendingAudio')).toEqual([])

  // The network comes back. Each goes up once, and only then is it backed up.
  wire.setDown(false)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(async () => (await queuedEvents(page)).length).toBe(0)
  expect(wire.github.repeatedEventIds()).toEqual([])
  const landed = wire.github.events()
  expect(landed.filter(event => event.fields?.text === 'Signed the project off')).toHaveLength(1)
  expect(landed.filter(event => event.entityId === SIGN_OFF && event.fields?.status === 'done')).toHaveLength(1)
})

/*
 * How a browser says no, answered by the app and not by the browser: the real
 * prompt belongs to the phone. The names are the ones the specification gives.
 */
for (const { how, error, permission, line } of [
  { how: 'blocked for good', error: 'NotAllowedError', permission: 'denied', line: /^The microphone is blocked for Meridian/ },
  { how: 'only waved away', error: 'NotAllowedError', permission: 'prompt', line: /^The microphone was not allowed this time/ },
  { how: 'in use elsewhere', error: 'NotReadableError', permission: 'granted', line: /^The microphone is in use elsewhere/ },
  { how: 'not there', error: 'NotFoundError', permission: 'granted', line: /^No microphone was found/ },
]) {
  test(`a microphone that is ${how} leaves the keyboard, and the note is as good`, async ({ page, wire }) => {
    await page.addInitScript(
      ([name, state]) => {
        const refuse = () => Promise.reject(new DOMException('no', name))
        Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: refuse } })
        Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state }) } })
        const scope = window as unknown as Record<string, unknown>
        scope.MediaRecorder ??= Object.assign(class {}, { isTypeSupported: () => true })
      },
      [error, permission] as const
    )
    await seed(page, wire, walkthroughB())
    const { pulse, sheet } = await sceneReady(page)
    await pulse.click()
    await expect(sheet.getByText(line)).toBeVisible()
    const note = sheet.getByRole('textbox', { name: 'The note' })
    await expect(note).toBeFocused()
    await note.fill('Typed, then')
    await note.press('Enter')
    await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
    expect(pulsesIn(await queuedEvents(page))).toHaveLength(1)
  })
}

test('an empty note, or one of spaces, cannot be saved', async ({ page, wire }) => {
  await seed(page, wire, walkthroughB())
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  const note = sheet.getByRole('textbox', { name: 'The note' })
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled()
  await note.fill('   ')
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled()
  await note.press('Enter')
  await page.waitForTimeout(300)
  expect(await queuedEvents(page)).toEqual([])
})

test('Save, Save and Enter in the same instant are one note', async ({ page, wire }) => {
  await seed(page, wire, walkthroughB())
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('Oiled the oarlocks')
  await sheet.evaluate(node => {
    const save = [...node.querySelectorAll('button')].find(button => button.innerText.trim() === 'Save')!
    save.click()
    save.click()
    node.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })
  await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
  await page.waitForTimeout(500)
  expect(pulsesIn(await queuedEvents(page))).toHaveLength(1)
})

test('two taps on what is offered are one change, and it can be taken back', async ({ page, wire }) => {
  await seed(page, wire, walkthroughB())
  const { pulse, sheet, heading } = await sceneReady(page)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('All signed')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await sheet.getByRole('button', { name: 'Mark Project sign-off done' }).dblclick()
  await page.waitForTimeout(900)
  const statuses = async () =>
    (await queuedEvents(page)).filter(event => event.entity === 'towerItem').map(event => event.fields?.status)
  expect(await statuses()).toEqual(['done'])
  await sheet.getByRole('button', { name: 'Undo Mark Project sign-off done' }).click()
  // It is drawn again at once and switched off until the write has landed, so being able to press it is the answer.
  await expect(sheet.getByRole('button', { name: 'Mark Project sign-off done', exact: true })).toBeEnabled()
  expect(await statuses()).toEqual(['done', 'active'])

  // An area is one tap, two areas are both kept, and neither touches the words.
  await sheet.getByRole('button', { name: 'Health', exact: true }).click()
  await sheet.getByRole('button', { name: 'Family', exact: true }).click()
  await expect(sheet.getByRole('button', { name: 'Undo Family' })).toBeVisible()
  const link = (await queuedEvents(page)).filter(event => event.entity === 'areaLink').at(-1)
  expect(link?.fields?.areas).toEqual(['health', 'family'])
  expect(link?.entityId).toBe(`pulse:${pulsesIn(await queuedEvents(page))[0].entityId}`)
  await sheet.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(heading).toContainText('Project sign-off')
})

test('words the page went away with are offered back, at the minute they were begun', async ({ page, wire }) => {
  await seed(page, wire, walkthroughB())
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('Half a thought about the jetty')
  await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(1)

  // Gone without a goodbye, and back forty minutes later.
  await jumpTo(page, AT + 40 * 60_000)
  await launch(page)
  const again = await sceneReady(page)
  await again.pulse.click()
  await expect(again.sheet.getByText('Not saved last time. It is still here.')).toBeVisible()
  await expect(again.sheet.getByRole('textbox', { name: 'The note' })).toHaveValue('Half a thought about the jetty')
  await again.sheet.getByRole('button', { name: 'Save' }).click()
  await expect(again.sheet.getByText('14:15 · on this device')).toBeVisible()
  const saved = pulsesIn(await queuedEvents(page))
  expect(saved.map(event => event.fields?.text)).toEqual(['Half a thought about the jetty'])
  expect(Date.parse(String(saved[0].fields?.at))).toBeLessThan(AT + 60_000)
  await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(0)
})

test('a crash between the note landing and the clearing up does not offer it twice', async ({ page, wire }) => {
  await seed(page, wire, walkthroughB())
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('Tarred the hull')
  await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(1)
  const [draft] = await readStore(page, 'pendingAudio')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
  await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(0)

  // Put back what the clearing up took, as if it had never got that far.
  await page.goto('/boot.js')
  // Its key is a pair, and comes back from the store as text.
  await writeStores(page, [{ store: 'pendingAudio', key: draft.key.split(','), value: draft.value }])
  await launch(page)
  const again = await sceneReady(page)
  await again.pulse.click()
  await expect(again.sheet.getByRole('textbox', { name: 'The note' })).toHaveValue('')
  await expect(again.sheet.getByText('Not saved last time')).toHaveCount(0)
  expect(pulsesIn(await queuedEvents(page))).toHaveLength(1)
  await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(0)
})

test('a word can be thrown away, and stays thrown away', async ({ page, wire }) => {
  await seed(page, wire, walkthroughB())
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await sheet.getByRole('textbox', { name: 'The note' }).fill('Never mind this one')
  await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(1)
  await launch(page)
  const again = await sceneReady(page)
  await again.pulse.click()
  await again.sheet.getByRole('button', { name: 'Discard these words' }).click()
  await again.sheet.getByRole('button', { name: 'Discard for good: these words' }).click()
  await expect(again.sheet.getByRole('textbox', { name: 'The note' })).toHaveValue('')
  await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(0)
  expect(await queuedEvents(page)).toEqual([])
})

test.describe('the language service', () => {
  const withKey = { tokens: undefined, meta: { claudeApiKey: 'synthetic-language-key' } }

  test('refusing, or not there at all, changes nothing about a note and is asked once', async ({ page, wire }) => {
    await seed(page, wire, { ...populated(), ...withKey })
    wire.on(ANTHROPIC, () => ({ status: 529, body: { error: { type: 'overloaded_error' } } }))
    const { pulse, pill, sheet, fold } = await sceneReady(page)
    // Looking costs nothing. There is an uncoded line from yesterday in here.
    await pill.click()
    await settled(page, 'open')
    await fold.click()
    await settled(page, 'folded')
    await page.clock.runFor(5_000)
    expect(wire.calls(ANTHROPIC), 'before anything was captured').toEqual([])

    await pulse.click()
    await sheet.getByRole('textbox', { name: 'The note' }).fill('two boiled eggs')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect.poll(() => wire.calls(ANTHROPIC).length).toBe(1)
    await page.clock.runFor(60_000)
    for (let time = 0; time < 3; time += 1) {
      await pulse.click()
      await expect(sheet).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)
    }
    expect(wire.calls(ANTHROPIC), 'opening the sheet again asks nothing').toHaveLength(1)
    // The words and their time, and nothing made up to go with them.
    const [saved, ...more] = pulsesIn(await queuedEvents(page))
    expect(more).toEqual([])
    expect(Object.keys(saved.fields ?? {}).sort()).toEqual(['at', 'text'])
    expect(saved.fields?.text).toBe('two boiled eggs')
  })

  test('answering late, after the line was corrected, does not bring the old line back', async ({ page, wire }) => {
    await seed(page, wire, { ...walkthroughB(), ...withKey }, '/#view=pulse')
    const answers: ((answer: WireAnswer) => void)[] = []
    wire.on(ANTHROPIC, () => new Promise<WireAnswer>(resolve => answers.push(resolve)))
    const box = page.getByRole('textbox', { name: 'capture a pulse' })
    await box.fill('two boiled eggs')
    await box.press('Enter')
    await expect.poll(() => answers.length).toBe(1)
    await page.getByRole('button', { name: /^actions for the pulse at/ }).click()
    await page.getByRole('button', { name: 'correct' }).click()
    const editor = page.getByRole('textbox', { name: /^correct the pulse at/ })
    await editor.fill('three boiled eggs')
    await editor.press('Enter')
    await expect(editor).toHaveCount(0)
    await expect(page.getByText('three boiled eggs')).toBeVisible()
    const old = pulsesIn(await queuedEvents(page))[0].entityId

    // Now the answer about the first wording arrives.
    answers[0](coded('eating'))
    await page.waitForTimeout(1_500)
    await expect(page.getByText('two boiled eggs')).toHaveCount(0)
    await expect(page.getByText('three boiled eggs')).toHaveCount(1)
    const about = pulsesIn(await queuedEvents(page)).filter(event => event.entityId === old)
    expect(about.at(-1)?.type, 'the old line stays deleted').toBe('delete')
    await launch(page, '/#view=pulse')
    await expect(page.getByText('three boiled eggs')).toHaveCount(1)
    await expect(page.getByText('two boiled eggs')).toHaveCount(0)
  })
})

test('the sheet is a layer: Back and Escape close it, and focus goes back to the microphone', async ({ page, wire, baseURL }) => {
  await seed(page, wire, walkthroughB())
  const { pulse, sheet, now } = await sceneReady(page)
  await pulse.click()
  await expect(sheet).toBeVisible()
  // Letters typed into the note are the note's.
  await sheet.getByRole('textbox', { name: 'The note' }).pressSequentially('thyme')
  await expect(sheet.getByRole('textbox', { name: 'The note' })).toHaveValue('thyme')
  await expect(page).toHaveURL(`${baseURL}/`)
  await page.goBack()
  await expect(sheet).toHaveCount(0)
  await expect(now).toBeVisible()
  await pulse.click()
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(pulse).toBeFocused()
  await expect(page).toHaveURL(`${baseURL}/`)
})
