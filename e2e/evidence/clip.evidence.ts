/**
 * A short silent film: a check, an undo, and a report spoken into the lake.
 *
 * SIMULATED, and the file's name and index say so: the microphone is Chromium's
 * own test tone, the recogniser was written for this film and always hears the
 * same sentence, and what the sentence means is scripted. Nobody spoke and
 * nothing was sent anywhere. The taps, the saves and the lights are the app's.
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { SWIM, TODAY, WALK, YESTERDAY, swimmingAndWalking } from '../fixtures/compass'
import { openLight } from '../support/habits'
import { understood } from '../support/notes'
import { withService } from '../support/reading'
import { sceneReady } from '../support/scene'
import { seed } from '../support/seed'
import { expect } from '../support/test'
import { COMPASS } from './camera'

const WORDS = 'I swam yesterday, walked today and might swim tomorrow'

withService.use({
  video: { mode: 'on', size: { width: 393, height: 852 } },
  permissions: ['microphone'],
  launchOptions: async ({ launchOptions, browserName }, provide) => {
    const pretend = browserName === 'chromium' ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] : []
    await provide({ ...launchOptions, args: [...(launchOptions.args ?? []), ...pretend] })
  },
})

withService('a check, an undo and a spoken report', async ({ page, wire, service, browserName }) => {
  withService.skip(browserName !== 'chromium', 'only Chromium has a microphone to pretend with')
  await page.addInitScript(heard => {
    class Recogniser {
      onresult: ((event: unknown) => void) | null = null
      onend: (() => void) | null = null
      onerror: unknown = null
      start(): void {}
      abort(): void {}
      stop(): void {
        this.onresult?.({ results: [Object.assign([{ transcript: heard }], { isFinal: true })] })
        this.onend?.()
      }
    }
    Object.assign(window, { SpeechRecognition: Recogniser, webkitSpeechRecognition: Recogniser })
  }, WORDS)
  service.when(WORDS, {
    stated: [
      { goalId: SWIM.id, days: [YESTERDAY], wording: 'swam yesterday' },
      { goalId: WALK.id, days: [TODAY], wording: 'walked today' },
    ],
    intended: [{ goalId: SWIM.id, day: '2027-01-13', wording: 'might swim tomorrow' }],
  })
  await seed(page, wire, { ...swimmingAndWalking(), meta: { ...service.switchedOn, 'pulse:transcription': 'browser' } }, '/#view=settings')
  const recogniser = page.getByRole('checkbox', { name: /turn what i say into words/ })
  if (!(await recogniser.isChecked())) await recogniser.click()
  await page.goto('/')
  await page.reload()
  const from = Date.now()
  const { pulse, sheet } = await sceneReady(page)
  const pause = (ms: number) => page.waitForTimeout(ms)
  await pause(1_200)
  let health = await openLight(page, 'Health')
  await pause(1_000)
  await health.check(SWIM.name)
  await pause(1_200)
  await health.sheet.getByRole('button', { name: 'Close', exact: true }).first().tap()
  await pause(2_200)
  health = await openLight(page, 'Health')
  await pause(700)
  await health.undo(SWIM.name)
  await pause(1_200)
  await health.sheet.getByRole('button', { name: 'Close', exact: true }).first().tap()
  await pause(1_000)
  await pulse.tap()
  await expect(sheet.getByRole('button', { name: 'Stop recording' })).toBeVisible()
  await pause(2_200)
  await sheet.getByRole('button', { name: 'Stop recording' }).click()
  await expect(sheet.getByRole('textbox', { name: 'The note' })).toHaveValue(WORDS)
  await pause(1_200)
  await sheet.getByRole('button', { name: 'Save' }).click()
  await understood(sheet)
  await pause(2_500)
  await sheet.getByRole('button', { name: 'Done', exact: true }).click()
  await pause(1_800)
  await openLight(page, 'Health')
  await pause(1_800)
  const length = (Date.now() - from) / 1_000
  await page.close()
  const film = await page.video()!.path()
  mkdirSync(COMPASS, { recursive: true })
  // The last part only: what came before is switching the recogniser on.
  execFileSync('ffmpeg', ['-y', '-sseof', `-${length.toFixed(1)}`, '-i', film, '-an', '-vf', 'pad=394:852', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '26', '-movflags', '+faststart', path.join(COMPASS, 'check-undo-and-simulated-speech.mp4')], { stdio: 'ignore' })
})
