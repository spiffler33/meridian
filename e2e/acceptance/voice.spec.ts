/**
 * Speaking to Pulse, with a microphone that is not one.
 *
 * Chromium can be given a fake capture device, a beep once a second, behind
 * its real `getUserMedia` and its real `MediaRecorder`. So what is recorded
 * here is sound, in a container the browser itself made, and what is tested is
 * the whole of the app's side: asking, recording, letting go, keeping,
 * throwing away, and never pretending that sound is words.
 *
 * Proves, in Chromium: every way a recording can end releases the microphone
 * and loses nothing that was recorded; nothing is transcribed or sent.
 * Does not prove: a real microphone, a phone call, a headset, iOS's own
 * permission prompt or its recorder. WebKit here has no fake device to offer.
 */

import type { Page } from '@playwright/test'

import config from '../../playwright.config'
import { walkthroughB } from '../fixtures/scenarios'
import { workerInControl } from '../support/assets'
import { sgt } from '../support/instants'
import { deployBehind } from '../support/origin'
import { sceneReady } from '../support/scene'
import type { Scene } from '../support/scene'
import { appReady, holdStore, jumpTo, launch, queuedEvents, readStore, seed } from '../support/seed'
import { expect, test } from '../support/test'

const AT = sgt('2027-01-12', '14:15')

test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium can be given a fake microphone')
test.use({
  launchOptions: {
    ...config.use?.launchOptions,
    // The second answers the permission prompt with yes. Being refused is in capture.spec.ts.
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
})

interface Kept {
  id?: string
  text?: string
  bytes?: number
  state?: string
}

/** What is waiting on this device, without the sound itself. */
async function kept(page: Page): Promise<Kept[]> {
  const rows = await readStore<Kept>(page, 'pendingAudio')
  return rows.filter(row => row.key.startsWith('capture')).map(row => row.value)
}

/** Remember every track the app was ever given, and how often it asked. */
async function watchMicrophone(page: Page): Promise<{ live: () => Promise<number>; asked: () => Promise<number> }> {
  await page.addInitScript(() => {
    const scope = window as unknown as { e2eTracks: MediaStreamTrack[]; e2eAsked: number }
    scope.e2eTracks = []
    scope.e2eAsked = 0
    const devices = navigator.mediaDevices
    if (devices === undefined) return
    const real = devices.getUserMedia.bind(devices)
    devices.getUserMedia = async constraints => {
      scope.e2eAsked += 1
      const stream = await real(constraints)
      scope.e2eTracks.push(...stream.getTracks())
      return stream
    }
  })
  return {
    live: () =>
      page.evaluate(
        () => (window as unknown as { e2eTracks: MediaStreamTrack[] }).e2eTracks.filter(track => track.readyState === 'live').length
      ),
    asked: () => page.evaluate(() => (window as unknown as { e2eAsked: number }).e2eAsked),
  }
}

/** Tap the microphone on the lake and be recording. */
async function speak(page: Page, parts: Scene, forMs: number): Promise<void> {
  await parts.pulse.click()
  await expect(parts.sheet.getByRole('heading', { name: 'Recording' })).toBeVisible()
  await expect(parts.sheet.getByRole('button', { name: 'Stop recording' })).toBeEnabled()
  await page.waitForTimeout(forMs)
}

test.describe('allowed', () => {
  test.use({ permissions: ['microphone'] })

  test('one tap records, one tap stops, and a recording is never called a note', async ({ page, wire }) => {
    const microphone = await watchMicrophone(page)
    await seed(page, wire, { ...walkthroughB(), tokens: undefined })
    const parts = await sceneReady(page)
    expect(await microphone.asked(), 'nothing is asked for before the tap').toBe(0)
    await speak(page, parts, 2_600)
    expect(await microphone.live()).toBe(1)
    await parts.sheet.getByRole('button', { name: 'Stop recording' }).click()

    const { sheet } = parts
    await expect(sheet.getByRole('heading', { name: 'Recorded' })).toBeVisible()
    expect(await microphone.live(), 'let go the moment it stopped').toBe(0)
    await expect(sheet.getByText('Kept on this device.')).toBeVisible()
    await expect(sheet.getByText('There is no transcript. Type it to make it a note.')).toBeVisible()
    const note = sheet.getByRole('textbox', { name: 'The note' })
    await expect(note, 'and no words are made up for it').toHaveValue('')
    expect(await queuedEvents(page)).toEqual([])
    const [clip] = await kept(page)
    expect(clip.bytes).toBeGreaterThan(1_000)
    await sheet.getByRole('button', { name: 'Play the recording' }).click()
    await expect(sheet.getByRole('button', { name: 'Pause the recording' })).toBeVisible()

    await note.fill('The kite permit came back stamped')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
    // The sound goes with the words safe, and never went anywhere else.
    await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(0)
    const [saved, ...more] = (await queuedEvents(page)).filter(event => event.entity === 'pulse')
    expect(more).toEqual([])
    expect(Object.keys(saved.fields ?? {}).sort()).toEqual(['at', 'text'])
    const cached = await page.evaluate(async () => {
      const urls: string[] = []
      for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) urls.push(request.url)
      return urls
    })
    expect(cached.filter(url => url.includes('audio') || url.startsWith('blob:'))).toEqual([])
    expect(wire.log).toEqual([])
  })

  test('stopped before anything was said, nothing is kept', async ({ page, wire }) => {
    const microphone = await watchMicrophone(page)
    await seed(page, wire, walkthroughB())
    const { pulse, sheet } = await sceneReady(page)
    await pulse.click()
    // As fast as a page can press it: a control tapped twice, not something said.
    await page.evaluate(
      () =>
        new Promise<void>(done => {
          const look = () => {
            const stop = document.querySelector<HTMLButtonElement>('button[aria-label="Stop recording"]:not([disabled])')
            if (stop === null) return void setTimeout(look, 5)
            stop.click()
            done()
          }
          look()
        })
    )
    await expect(sheet.getByText('Nothing was recorded, so nothing was kept.')).toBeVisible()
    expect(await microphone.live()).toBe(0)
    await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(0)
    expect(await queuedEvents(page)).toEqual([])
  })

  for (const { how, line, act } of [
    {
      how: 'the device goes away',
      line: 'The recording was interrupted. What was said up to then is kept on this device.',
      act: (page: Page) =>
        page.evaluate(() => {
          for (const track of (window as unknown as { e2eTracks: MediaStreamTrack[] }).e2eTracks) track.dispatchEvent(new Event('ended'))
        }),
    },
    {
      how: 'the app leaves the screen',
      line: 'The recording stopped when Meridian left the screen. What was said up to then is kept on this device.',
      act: (page: Page) =>
        page.evaluate(() => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
          document.dispatchEvent(new Event('visibilitychange'))
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
        }),
    },
  ]) {
    test(`when ${how}, what was said is kept and the microphone is let go`, async ({ page, wire }) => {
      const microphone = await watchMicrophone(page)
      await seed(page, wire, walkthroughB())
      const parts = await sceneReady(page)
      await speak(page, parts, 2_600)
      await act(page)
      await expect(parts.sheet.getByText(line)).toBeVisible()
      expect(await microphone.live()).toBe(0)
      expect((await kept(page))[0].bytes).toBeGreaterThan(1_000)
      expect(await queuedEvents(page)).toEqual([])
    })
  }

  test('Cancel keeps nothing; Escape keeps what was said; both let go', async ({ page, wire }) => {
    const microphone = await watchMicrophone(page)
    await seed(page, wire, walkthroughB())
    const parts = await sceneReady(page)
    await speak(page, parts, 1_500)
    await parts.sheet.getByRole('button', { name: 'Cancel' }).click()
    await expect(parts.sheet).toHaveCount(0)
    expect(await microphone.live()).toBe(0)
    await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(0)

    await speak(page, parts, 2_600)
    await page.keyboard.press('Escape')
    await expect(parts.sheet).toHaveCount(0)
    expect(await microphone.live()).toBe(0)
    await expect.poll(async () => (await kept(page)).map(one => one.state)).toEqual(['waiting'])
    expect(await queuedEvents(page)).toEqual([])
  })

  test('turning to the keyboard part way keeps both', async ({ page, wire }) => {
    const microphone = await watchMicrophone(page)
    await seed(page, wire, walkthroughB())
    const parts = await sceneReady(page)
    await speak(page, parts, 2_600)
    await parts.sheet.getByRole('button', { name: 'Type instead' }).click()
    const note = parts.sheet.getByRole('textbox', { name: 'The note' })
    await expect(note).toBeFocused()
    expect(await microphone.live()).toBe(0)
    await note.fill('Typed the rest')
    await expect(parts.sheet.getByRole('button', { name: 'Play the recording' })).toBeVisible()
    await parts.sheet.getByRole('button', { name: 'Save' }).click()
    await expect(parts.sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
    expect((await queuedEvents(page)).filter(event => event.entity === 'pulse')).toHaveLength(1)
  })

  test('the page dying mid-sentence costs a second or two, and the rest can be typed out tomorrow', async ({ page, wire }) => {
    // Killed, not left: the app never hears that it is going. These are put in
    // front of its own listeners, and only this first page has them.
    await page.addInitScript(() => {
      const deaf = (event: Event) => event.stopImmediatePropagation()
      for (const name of ['pagehide', 'beforeunload', 'unload', 'freeze']) window.addEventListener(name, deaf, true)
      document.addEventListener('visibilitychange', deaf, true)
    })
    await seed(page, wire, walkthroughB())
    const parts = await sceneReady(page)
    await speak(page, parts, 4_500)
    await page.goto('/boot.js')
    expect((await kept(page)).map(one => one.state), 'still marked as being recorded').toEqual(['recording'])

    await jumpTo(page, AT + 20 * 60 * 60_000)
    await launch(page, '/#view=pulse')
    await expect(page.getByText('not notes yet.')).toBeVisible()
    const typeOut = page.getByRole('button', { name: /^type out the recording from 12 Jan 14:15/ })
    await expect(typeOut).toHaveCount(1)
    expect((await kept(page))[0].bytes).toBeGreaterThan(1_000)
    await page.getByRole('button', { name: /^Play the recording from/ }).click()
    await expect(page.getByRole('button', { name: /^Pause the recording from/ })).toBeVisible()
    await typeOut.click()
    const editor = page.getByRole('textbox', { name: /^what the recording from/ })
    await editor.fill('The kite permit came back stamped')
    await editor.press('Enter')
    await expect(typeOut).toHaveCount(0)
    await expect.poll(async () => (await readStore(page, 'pendingAudio')).length).toBe(0)
    const notes = (await queuedEvents(page)).filter(event => event.entity === 'pulse')
    expect(notes.map(event => event.fields?.text)).toEqual(['The kite permit came back stamped'])
    const at = Date.parse(String(notes[0].fields?.at))
    expect(at - AT, 'filed at the minute it was said').toBeLessThan(60_000)
  })

  test('a reload that keeps the sheet open does not open the microphone', async ({ page, wire }) => {
    const microphone = await watchMicrophone(page)
    await seed(page, wire, walkthroughB())
    const parts = await sceneReady(page)
    await speak(page, parts, 600)
    expect(await microphone.asked()).toBe(1)
    await page.reload()
    await appReady(page)
    await expect(parts.sheet.getByRole('textbox', { name: 'The note' })).toBeVisible()
    await page.waitForTimeout(500)
    expect(await microphone.asked()).toBe(0)
  })

  test('a recogniser that was switched on is named, can be corrected, and saves nothing by itself', async ({ page, wire }) => {
    await page.addInitScript(() => {
      class Heard {
        onresult: ((event: unknown) => void) | null = null
        onend: (() => void) | null = null
        onerror: unknown = null
        start(): void {}
        abort(): void {}
        stop(): void {
          const result = Object.assign([{ transcript: 'the kite permit came back stomped' }], { isFinal: true })
          this.onresult?.({ results: [result] })
          this.onend?.()
        }
      }
      const scope = window as unknown as Record<string, unknown>
      scope.SpeechRecognition = Heard
      scope.webkitSpeechRecognition = Heard
    })
    await seed(page, wire, walkthroughB(), '/#view=settings')
    const recogniser = page.getByRole('checkbox', { name: /turn what i say into words/ })
    await recogniser.click()
    await expect(recogniser).toBeChecked()
    await launch(page)
    const parts = await sceneReady(page)
    await speak(page, parts, 1_500)
    await parts.sheet.getByRole('button', { name: 'Stop recording' }).click()
    const note = parts.sheet.getByRole('textbox', { name: 'The note' })
    await expect(note).toHaveValue('the kite permit came back stomped')
    await expect(parts.sheet.getByText(/^Heard by this browser’s recogniser\. It can be wrong/)).toBeVisible()
    expect(await queuedEvents(page)).toEqual([])
    await note.fill('the kite permit came back stamped')
    await parts.sheet.getByRole('button', { name: 'Save' }).click()
    await expect(parts.sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
    const notes = (await queuedEvents(page)).filter(event => event.entity === 'pulse')
    expect(notes.map(event => event.fields?.text)).toEqual(['the kite permit came back stamped'])
  })

  test('a new build waits for a recording, and for it to be stored', async ({ context, page, origin }) => {
    await page.goto(`${origin.url}/`)
    await appReady(page)
    await workerInControl(page)
    const finish = await deployBehind(origin)
    await page.reload()
    await appReady(page)
    let loads = 0
    page.on('domcontentloaded', () => (loads += 1))
    const parts = await sceneReady(page)
    await speak(page, parts, 500)
    finish()
    await page.waitForTimeout(3_500)
    expect(loads, 'not while it is recording').toBe(0)

    const other = await context.newPage()
    await other.goto(`${origin.url}/boot.js`)
    await holdStore(other, 'pendingAudio', 2_500)
    await page.keyboard.press('Escape')
    await expect.poll(() => loads, { timeout: 20_000 }).toBe(1)
    await appReady(page)
    const [clip, ...more] = await kept(page)
    expect(more).toEqual([])
    expect(clip.state).toBe('waiting')
    expect(clip.bytes).toBeGreaterThan(5_000)
  })
})
