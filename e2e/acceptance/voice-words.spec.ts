/**
 * A recording sent for its words, in a real browser, against a stand-in.
 *
 * The owner can switch on a service that reads a finished recording. This is
 * that, end to end in the production build: Chromium's own microphone (a fake
 * device behind the real `getUserMedia`), its own `MediaRecorder`, the real
 * request through the page's real Content-Security-Policy — and `wire.ts`
 * answering as api.openai.com, because a request to the real one is charged for
 * and is never made from a test.
 *
 * Proves, in Chromium: the page's policy lets the request out and nothing
 * else; a recording goes once on the owner's stop and never by itself; what
 * comes back is a draft until it is saved; every failure says which it was and
 * keeps the recording; an explicit format rejection allows one alternate encoding.
 * Does not prove: anything about the real service — whether it accepts what an
 * iPhone records, how well it hears, or what it costs. Nothing here has ever
 * spoken to it.
 */

import type { Page } from '@playwright/test'

import config from '../../playwright.config'
import { MORNING_PARTS, PLAN, TODAY, morningAndPlan } from '../fixtures/compass'
import { daysFrom } from '../support/compass'
import { drawn, openLight } from '../support/habits'
import { done, receiptOf } from '../support/notes'
import { walkthroughB } from '../fixtures/scenarios'
import { sceneReady } from '../support/scene'
import type { Scene } from '../support/scene'
import { launch, queuedEvents, readStore, seed } from '../support/seed'
import type { Scenario } from '../support/seed'
import { expect, test } from '../support/test'
import { OPENAI_HOST } from '../support/wire'
import type { Wire, WireRequest } from '../support/wire'

const KEY = 'synthetic-openai-key-for-browser-tests'
const TRANSCRIPTIONS = '/v1/audio/transcriptions'
const HEARD = 'Transcribed by OpenAI. Tap the text to edit.'

test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium can be given a fake microphone')
test.use({
  permissions: ['microphone'],
  launchOptions: {
    ...config.use?.launchOptions,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
})

/** The walkthrough's device, with the reader switched on and a key saved — or not. */
function device(meta: Record<string, unknown> = { 'pulse:transcription': 'browser-speech', 'pulse:interpreter': 'claude', openaiApiKey: KEY }): Scenario {
  const scenario = walkthroughB()
  return { ...scenario, tokens: undefined, meta: { ...scenario.meta, ...meta } }
}

interface Kept {
  id?: string
  text?: string
  heardBy?: string | null
  bytes?: number
}

async function kept(page: Page): Promise<Kept[]> {
  const rows = await readStore<Kept>(page, 'pendingAudio')
  return rows.filter(row => row.key.startsWith('capture')).map(row => row.value)
}

/** Every recording the stand-in was sent, as the request arrived. */
function listen(wire: Wire, answer: (request: WireRequest, nth: number) => { status: number; body?: unknown }): WireRequest[] {
  const received: WireRequest[] = []
  wire.on(OPENAI_HOST, request => {
    received.push(request)
    return answer(request, received.length)
  })
  return received
}

const words = (text: string) => ({ status: 200, body: { text, languages: [{ code: 'en' }] } })

async function speak(page: Page, parts: Scene, forMs = 2_600): Promise<void> {
  await parts.pulse.click()
  await expect(parts.sheet.getByRole('heading', { name: 'Recording' })).toBeVisible()
  await expect(parts.sheet.getByRole('button', { name: 'Stop recording' })).toBeEnabled()
  await page.waitForTimeout(forMs)
}

function analysed(values: Record<string, unknown> = {}) {
  const text = JSON.stringify({
    observations: [], intentions: [], morning: [], contexts: [], commitments: [],
    ledger: {
      signal: 'note', domain: 'garden', activity: null, people: [],
      span: { start: null, end: null, approx: false }, nutrition: null, corrections: [],
    },
    ...values,
  })
  return {
    status: 200,
    body: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] },
  }
}

test('one stop sends the recording once, and its words are a draft until they are saved', async ({ page, wire }) => {
  const received = listen(wire, request => request.path === TRANSCRIPTIONS ? words('The kite permit came back stamped') : analysed())
  await seed(page, wire, device())
  const parts = await sceneReady(page)
  expect(wire.calls(OPENAI_HOST), 'nothing is asked of it for opening the app').toEqual([])

  await speak(page, parts)
  expect(wire.calls(OPENAI_HOST), 'or while recording').toEqual([])
  await parts.sheet.getByRole('button', { name: 'Stop recording' }).click()

  const { sheet } = parts
  const note = sheet.getByRole('textbox', { name: 'The note' })
  await expect(note).toHaveValue('The kite permit came back stamped')
  await expect(sheet.getByText(HEARD)).toBeVisible()

  // One request, through the page's own policy, carrying the key as its credential and the recording as a file.
  expect(wire.calls(OPENAI_HOST)).toEqual([{ host: OPENAI_HOST, method: 'POST', path: TRANSCRIPTIONS, outcome: 200 }])
  const [request] = received
  expect(request.headers.authorization).toBe(`Bearer ${KEY}`)
  expect(request.headers['content-type']).toContain('multipart/form-data')
  expect(request.body).toContain('name="model"')
  expect(request.body).toContain('gpt-transcribe')
  expect(request.body).toMatch(/name="file"; filename="recording\.(mp4|webm|wav)"/)
  // Static hints, never a note, name, goal or other data from this device.
  expect(request.body).toContain('self-corrections')
  expect(request.body).toContain('name="languages[]"')
  expect(request.body).toContain('name="stream"')
  expect(request.body.match(/form-data; name="[^"]+"/g)?.sort()).toEqual([
    'form-data; name="file"',
    'form-data; name="languages[]"',
    'form-data; name="languages[]"',
    'form-data; name="model"',
    'form-data; name="prompt"',
    'form-data; name="response_format"',
    'form-data; name="stream"',
  ])

  // A draft: on this device, beside its recording, and in nothing that will be pushed.
  expect(await queuedEvents(page)).toEqual([])
  const [draft] = await kept(page)
  expect(draft).toMatchObject({ text: 'The kite permit came back stamped', heardBy: 'OpenAI' })
  expect(draft.bytes).toBeGreaterThan(1_000)

  await note.fill('The kite permit came back stamped, at last')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
  await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(0)
  await expect.poll(() => wire.calls(OPENAI_HOST).map(row => row.path)).toEqual([TRANSCRIPTIONS, '/v1/responses'])
  expect(received[1].headers.authorization).toBe(`Bearer ${KEY}`)
  expect(JSON.parse(JSON.parse(received[1].body).input).note).toBe('The kite permit came back stamped, at last')
  await expect.poll(async () => (await queuedEvents(page)).some(row =>
    row.entity === 'pulse' && row.fields?.domain === 'garden')).toBe(true)
  const pulses = (await queuedEvents(page)).filter(event => event.entity === 'pulse' && event.fields?.text)
  expect(pulses).toHaveLength(1)
  expect(pulses[0].fields).toMatchObject({ text: 'The kite permit came back stamped, at last' })
  expect(wire.calls().filter(line => line.host !== OPENAI_HOST)).toEqual([])
})

test('a cut-off stream never saves a partial sentence and a tap can recover the complete words', async ({ page, wire }) => {
  const partial = 'data: {"type":"transcript.text.delta","delta":"I did"}\n\n'
  const final = 'data: {"type":"transcript.text.done","text":"I did not swim."}\n\n'
  const requests = listen(wire, (_, nth) => ({
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    events: nth === 1 ? partial : partial + final,
  }))
  await seed(page, wire, device())
  const parts = await sceneReady(page)
  await speak(page, parts)
  const { sheet } = parts
  await sheet.getByRole('button', { name: 'Stop recording' }).click()
  const note = sheet.getByRole('textbox', { name: 'The note' })
  await expect(sheet.getByText(/^The words did not come back\./)).toBeVisible()
  await expect(note).toHaveValue('')
  const [draft] = await kept(page)
  expect(draft.bytes).toBeGreaterThan(1000)
  expect(draft.text ?? '').toBe('')
  expect(requests).toHaveLength(1)
  await sheet.getByRole('button', { name: 'Turn into words' }).click()
  await expect(note).toHaveValue('I did not swim.')
  expect(requests.map(row => row.path)).toEqual([TRANSCRIPTIONS, TRANSCRIPTIONS])
  expect(await queuedEvents(page)).toEqual([])
})

test('a specific format refusal switches between prepared WAV and the original exactly once', async ({ page, wire }) => {
  const received = listen(wire, (_request, nth) => (nth === 1 ? { status: 400, body: { error: { code: 'invalid_request_error', param: 'file' } } } : words('The ferry left early')))
  await seed(page, wire, device())
  const parts = await sceneReady(page)
  await speak(page, parts)
  await parts.sheet.getByRole('button', { name: 'Stop recording' }).click()

  await expect(parts.sheet.getByRole('textbox', { name: 'The note' })).toHaveValue('The ferry left early')
  expect(wire.calls(OPENAI_HOST).map(line => line.outcome)).toEqual([400, 200])
  const wav = received.find(item => item.body.includes('filename="recording.wav"'))
  const native = received.find(item => /filename="recording\.(mp4|webm)"/.test(item.body))
  expect(native).toBeDefined()
  expect(wav?.body).toContain('Content-Type: audio/wav')
  expect(wav?.body).toContain('RIFF')
  expect(wav?.body).toContain('WAVEfmt ')
  expect(Number(wav?.headers['content-length'])).toBeGreaterThan(40_000)
})

for (const { what, status, code, line } of [
  { what: 'the key is refused', status: 401, code: 'invalid_api_key', line: /^The API key was refused\. Check it in Settings\./ },
  { what: 'the account has no credit', status: 429, code: 'insufficient_quota', line: /^The account behind the API key has no credit left\./ },
  { what: 'the service is busy', status: 429, code: 'rate_limit_exceeded', line: /^The service is turning requests away for the moment\./ },
  { what: 'the service fails', status: 500, code: 'server_error', line: /^The words did not come back\./ },
]) {
  test(`when ${what} it says so, makes nothing up, keeps the recording, and waits to be asked`, async ({ page, wire }) => {
    let answering = false
    listen(wire, () => (answering ? words('The bell rang twice') : { status, body: { error: { code, message: `do not show this: ${KEY}` } } }))
    await seed(page, wire, device())
    const parts = await sceneReady(page)
    await speak(page, parts)
    await parts.sheet.getByRole('button', { name: 'Stop recording' }).click()

    const { sheet } = parts
    await expect(sheet.getByText(line)).toBeVisible()
    const note = sheet.getByRole('textbox', { name: 'The note' })
    await expect(note).toHaveValue('')
    await expect(sheet.getByText(HEARD)).toHaveCount(0)
    // Nothing the service said, and nothing of the key, reaches the screen.
    await expect(page.getByText(KEY)).toHaveCount(0)
    await expect(page.getByText('do not show this')).toHaveCount(0)
    const [recording] = await kept(page)
    expect(recording.bytes).toBeGreaterThan(1_000)
    expect(recording.text ?? '').toBe('')

    // Not tried again by itself, however long it is left.
    await page.waitForTimeout(1_500)
    expect(wire.calls(OPENAI_HOST)).toHaveLength(1)

    // One tap, one more request.
    answering = true
    await sheet.getByRole('button', { name: 'Turn into words' }).click()
    await expect(note).toHaveValue('The bell rang twice')
    expect(wire.calls(OPENAI_HOST)).toHaveLength(2)
  })
}

test('with no connection nothing is sent, and the recording waits on the Pulse page to be sent by hand', async ({ page, wire, context }) => {
  listen(wire, () => words('The gate was left open'))
  await seed(page, wire, device())
  const parts = await sceneReady(page)
  await speak(page, parts)
  wire.setDown(true)
  await context.setOffline(true)
  await parts.sheet.getByRole('button', { name: 'Stop recording' }).click()

  const { sheet } = parts
  await expect(sheet.getByText(/^There is no connection, so the recording was not sent\./)).toBeVisible()
  expect(wire.calls(OPENAI_HOST)).toEqual([])
  await sheet.getByRole('button', { name: 'Keep for later' }).click()

  // Back online, on the page where what is waiting is listed. Being there sends nothing.
  wire.setDown(false)
  await context.setOffline(false)
  await launch(page, '/#view=pulse')
  const read = page.getByRole('button', { name: /^turn the recording from .* into words$/ })
  await expect(read).toBeVisible()
  await page.waitForTimeout(1_000)
  expect(wire.calls(OPENAI_HOST)).toEqual([])

  await read.click()
  await expect(page.getByText('The gate was left open')).toBeVisible()
  await expect(page.getByText('heard by OpenAI. it can be wrong: read it before you save.')).toBeVisible()
  expect(wire.calls(OPENAI_HOST)).toHaveLength(1)
  // Words beside a recording, still not a note.
  expect((await queuedEvents(page)).filter(event => event.entity === 'pulse')).toEqual([])
  const [draft] = await kept(page)
  expect(draft).toMatchObject({ text: 'The gate was left open', heardBy: 'OpenAI' })
})

test('a recording that ended because the app left the screen is not sent by itself', async ({ page, wire }) => {
  listen(wire, () => words('The gate was left open'))
  await seed(page, wire, device())
  const parts = await sceneReady(page)
  await speak(page, parts)
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  })
  await expect(parts.sheet.getByText(/^The recording stopped when Meridian left the screen\./)).toBeVisible()
  await page.waitForTimeout(1_500)
  expect(wire.calls(OPENAI_HOST)).toEqual([])

  await parts.sheet.getByRole('button', { name: 'Turn into words' }).click()
  await expect(parts.sheet.getByRole('textbox', { name: 'The note' })).toHaveValue('The gate was left open')
  expect(wire.calls(OPENAI_HOST)).toHaveLength(1)
})

for (const { how, meta } of [
  { how: 'switched on without a key', meta: { 'pulse:transcription': 'openai' } },
  { how: 'with a saved key but paused', meta: { openaiApiKey: KEY, 'pulse:provider': 'off' } },
]) {
  test(`${how}, nothing ever leaves`, async ({ page, wire }) => {
    listen(wire, () => words('this must never be asked for'))
    await seed(page, wire, device(meta))
    const parts = await sceneReady(page)
    await speak(page, parts)
    await parts.sheet.getByRole('button', { name: 'Stop recording' }).click()
    await expect(parts.sheet.getByText('There is no transcript. Type it to make it a note.')).toBeVisible()
    await expect(parts.sheet.getByRole('button', { name: 'Turn into words' })).toHaveCount(0)
    await expect(parts.sheet.getByRole('button', { name: 'Type it' })).toBeVisible()
    await page.waitForTimeout(1_000)
    expect(wire.log).toEqual([])
  })
}

test('Settings: the key is kept on this device, checked without spending, and switches the reader on', async ({ page, wire }) => {
  const models = ['/v1/models/gpt-transcribe', '/v1/models/gpt-5.4-mini']
  const received = listen(wire, request => (models.includes(request.path) ? { status: 200, body: {} } : { status: 404 }))
  await seed(page, wire, device({}))
  await launch(page, '/#view=settings')
  await page.getByRole('button', { name: 'Pulse', exact: true }).click()
  await page.getByRole('button', { name: 'Add OpenAI key' }).click()
  const key = page.getByLabel('OpenAI API key')
  await expect(key).toHaveAttribute('type', 'password')
  await key.fill(KEY)
  await page.getByRole('button', { name: 'Save key' }).click()
  await expect(page.getByRole('dialog', {name:'Pulse'}).getByText('OpenAI · Voice and notes')).toBeVisible()
  expect(wire.calls(OPENAI_HOST)).toEqual([])
  const check = page.getByRole('button', { name: 'Check OpenAI key' })
  if (!(await check.isVisible())) await page.getByText('Manage keys').click()
  await check.click()
  await expect(page.getByText(/^OpenAI accepted the key/)).toBeVisible()
  expect(received.map(row => row.path)).toEqual(models)
  for (const row of received) {
    expect(row.headers.authorization).toBe(`Bearer ${KEY}`)
    expect(row.body).toBe('')
    expect(row.method).toBe('GET')
  }
  await page.reload()
  await expect(page.getByRole('dialog', {name:'Pulse'}).getByText('OpenAI · Voice and notes')).toBeVisible()
  const meta = await readStore<unknown>(page, 'meta')
  expect(meta.find(row => row.key === 'openaiApiKey')?.value).toBe(KEY)
  expect(await queuedEvents(page)).toEqual([])
  expect(wire.calls(OPENAI_HOST)).toHaveLength(2)
})

test('one choice persists across reopening and Claude mode keeps the microphone closed', async ({ page, wire }) => {
  await seed(page, wire, device({ openaiApiKey: KEY, claudeApiKey: 'synthetic-claude-key' }))
  await launch(page, '/#view=settings')
  await page.getByRole('button', { name: 'Pulse', exact: true }).click()
  const chooser = page.getByRole('group', { name: 'Use for Pulse' })
  await expect(chooser.getByRole('radio', { name: 'OpenAI' })).toBeChecked()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await chooser.getByRole('radio', { name: 'Claude' }).click()
  await expect(page.getByRole('dialog', {name:'Pulse'}).getByText('Claude · Text only')).toBeVisible()
  await page.reload()
  await expect(chooser.getByRole('radio', { name: 'Claude' })).toBeChecked()
  await launch(page)
  const { pulse, sheet } = await sceneReady(page)
  await pulse.click()
  await expect(sheet.getByText(/Claude reads typed notes/)).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Record', exact: true })).toHaveCount(0)
  await expect(sheet.getByRole('textbox', { name: 'The note' })).toBeEditable()
  expect(wire.calls()).toEqual([])
})

test('a second transcript is a choice, uses the same recording and saves just once', async ({ page, wire }) => {
  const received = listen(wire, (request, n) => request.path === TRANSCRIPTIONS
    ? words(n === 1 ? 'I read for fifteen' : 'I read for fifty minutes') : analysed())
  await seed(page, wire, device())
  const parts = await sceneReady(page)
  const { sheet } = parts
  await speak(page, parts)
  await sheet.getByRole('button', { name: 'Stop recording' }).click()
  const note = sheet.getByRole('textbox', { name: 'The note' })
  await expect(note).toHaveValue('I read for fifteen')
  const [original] = await kept(page)
  await note.fill('My corrected draft')
  for (const choice of ['Keep my edits', 'Use new transcript']) {
    await sheet.getByText('More', { exact: true }).click()
    await sheet.getByRole('button', { name: 'Retry transcription' }).click()
    await expect(sheet.getByText('I read for fifty minutes', { exact: true })).toBeVisible()
    await expect(note).toHaveValue('My corrected draft')
    await sheet.getByRole('button', { name: choice }).click()
    await expect(note).toHaveValue(choice === 'Keep my edits' ? 'My corrected draft' : 'I read for fifty minutes')
    expect((await kept(page)).map(draft => draft.id)).toEqual([original.id])
    expect(await queuedEvents(page)).toEqual([])
  }
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
  await expect.poll(() => received.map(r => r.path)).toEqual([TRANSCRIPTIONS, TRANSCRIPTIONS, TRANSCRIPTIONS, '/v1/responses'])
  const notes = (await queuedEvents(page)).filter(row => row.entity === 'pulse' && row.fields?.text)
  expect(notes).toHaveLength(1)
  expect(notes[0].fields?.text).toBe('I read for fifty minutes')
  expect(received[0].body).toContain('name="prompt"')
  for (const retry of received.slice(1, 3)) {
    expect(retry.body).not.toContain('name="prompt"')
    expect(retry.body).not.toContain('My corrected draft')
    expect(retry.body).toMatch(/filename="recording\.(mp4|webm)"/)
  }
})

test('one spoken update covers the morning, brightens a light and counts once in the month and Year', async ({ page, wire }) => {
  const line = 'I planned the day, sent the replies, gave the team direction and finished the harbour drawing'
  listen(wire, request => request.path === TRANSCRIPTIONS ? words(line) : analysed({
    morning: [{ partIds: MORNING_PARTS.map(part => part.id), day: TODAY, wording: line }],
    observations: [{ goalId: PLAN.id, alsoPossible: [], state: 'done', basis: 'stated',
      when: { extent: 'day', from: TODAY, to: null }, times: null, amount: null, wording: 'planned the day' }],
  }))
  await seed(page, wire, { ...morningAndPlan(), meta: { openaiApiKey: KEY } })
  const parts = await sceneReady(page)
  const before = (await drawn(page, 'Work')).glow
  const { sheet } = parts
  await speak(page, parts, 6_000)
  await expect(sheet.getByRole('button', { name: 'Stop recording' })).toBeVisible()
  expect(wire.calls(OPENAI_HOST)).toEqual([])
  await sheet.getByRole('button', { name: 'Stop recording' }).click()
  await expect(sheet.getByRole('textbox', { name: 'The note' })).toHaveValue(line)
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
  const receipt = receiptOf(sheet)
  await expect(receipt.status).toHaveText(/^Read by OpenAI\. /)
  for (const item of [PLAN.name, 'Work morning']) {
    await receipt.offer(item).click()
    await expect(receipt.undo(item)).toBeVisible()
  }
  await done(page)
  await expect(parts.heading).toContainText('Open until 18:30')
  await expect(parts.pill).toHaveAccessibleName(/^18:30 Late call,/)
  await page.clock.runFor(4000)
  expect((await drawn(page, 'Work')).glow).toBeGreaterThan(before)
  const work = await openLight(page, 'Work')
  await expect(work.row(PLAN.name).circle).toBeChecked()
  const month = await work.month(PLAN.name)
  expect((await month.days(daysFrom('2027-01-01', TODAY))).confirmed).toEqual([TODAY])
  await launch(page, '/#view=habits&date=' + TODAY)
  const day = page.getByRole('dialog')
  await expect(day.getByRole('heading', { name: 'Note', exact: true })).toBeVisible()
  await expect(day).toContainText(PLAN.name)
  expect((await queuedEvents(page)).filter(row => row.entity === 'pulse' && row.fields?.text)).toHaveLength(1)
  expect(wire.calls(OPENAI_HOST).map(row => row.path)).toEqual([TRANSCRIPTIONS, '/v1/responses'])
})

test('adding voice after recording keeps the clip local until an explicit request', async ({ page, wire }) => {
  listen(wire, () => words('A local recording'))
  await seed(page, wire, device({}))
  const parts = await sceneReady(page)
  await speak(page, parts)
  const { sheet } = parts
  await sheet.getByRole('button', { name: 'Stop recording' }).click()
  await sheet.getByText('Set up voice', { exact: true }).click()
  await sheet.getByRole('button', { name: 'Add OpenAI key' }).click()
  await sheet.getByLabel('OpenAI API key').fill(KEY)
  await sheet.getByRole('button', { name: 'Save key' }).click()
  const send = sheet.getByRole('button', { name: 'Turn into words' })
  await expect(send).toBeVisible()
  expect(wire.calls(OPENAI_HOST)).toEqual([])
  await send.click()
  await expect(sheet.getByRole('textbox', { name: 'The note' })).toHaveValue('A local recording')
  expect(wire.calls(OPENAI_HOST).map(row => row.path)).toEqual([TRANSCRIPTIONS])
  expect(await queuedEvents(page)).toEqual([])
})
