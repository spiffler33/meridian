#!/usr/bin/env node
/**
 * Films the scene opening and closing, as the browser really presents it.
 *
 *   node scripts/reference/film.mjs [--url /dev/now-harness.html?scenario=reference] [--height 793]
 *                                   [--out dir] [--publish dir]
 *
 * Takes Chromium's own presented frames over one open and one close and asks
 * three things of them. Does the scene ever go back on itself? A speck in the
 * corner is coloured by `--travel`, so every frame carries the position it was
 * composited at. Is any frame unlike both of its neighbours — a flash? And how
 * many frames were there. Then writes them as a contact sheet, speck removed.
 *
 * Frames are encoded on several threads and can be delivered out of turn, so
 * they are put in order by the compositor's own timestamp, never by arrival.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'

const ORIGIN = process.env.SCENE_ORIGIN ?? 'http://127.0.0.1:5201'
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`)
  return at === -1 ? fallback : process.argv[at + 1]
}
const url = option('url', '/dev/now-harness.html?scenario=reference')
const height = Number(option('height', '793'))
const out = option('out', '/tmp/meridian-film')
const publish = option('publish', null)
const work = path.join(out, 'frames')
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 393, height }, deviceScaleFactor: 1 })
  await page.goto(ORIGIN + url)
  await page.locator('.now-later').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    const speck = document.createElement('i')
    speck.style.cssText =
      'position:absolute;top:0;left:0;z-index:9;width:8px;height:8px;background:rgb(calc(255 * var(--travel)) 0 0)'
    document.querySelector('.now-frame').append(speck)
  })
  const cdp = await page.context().newCDPSession(page)
  let taking = null
  cdp.on('Page.screencastFrame', (frame) => {
    taking?.push({ at: frame.metadata.timestamp * 1000, data: frame.data })
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => undefined)
  })
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 })

  for (const [name, target, value] of [
    ['open', '.now-later', '1'],
    ['close', '.now-fold', '0'],
  ]) {
    taking = []
    await page.locator(target).click()
    await page.waitForFunction(
      (v) => document.querySelector('.now-frame').style.getPropertyValue('--travel') === v,
      value
    )
    await page.waitForTimeout(250)
    const arrived = taking
    taking = null
    const frames = [...arrived].sort((a, b) => a.at - b.at)
    const outOfTurn = arrived.filter((frame, index) => frame !== frames[index]).length
    const files = frames.map((frame, index) => {
      const file = path.join(work, `${name}-${String(index).padStart(2, '0')}.png`)
      writeFileSync(file, Buffer.from(frame.data, 'base64'))
      return file
    })
    const travelled = files.map((file) => {
      const pixel = execFileSync('convert', [file, '-crop', '1x1+3+3', '+repage', '-format', '%[fx:r]', 'info:'], { encoding: 'utf8' })
      return Number.parseFloat(pixel)
    })
    const forwards = travelled.map((p) => (value === '1' ? p : 1 - p))
    const backwards = forwards.slice(1).filter((p, index) => p < forwards[index] - 0.002).length
    // The speck is covered with the sky beside it.
    for (const file of files)
      execFileSync('convert', [file, '(', '+clone', '-crop', '8x8+8+0', '+repage', ')', '-geometry', '+0+0', '-composite', file])
    const apart = (a, b) => {
      const run = spawnSync('compare', ['-metric', 'RMSE', a, b, 'null:'], { encoding: 'utf8' })
      return Number.parseFloat(run.stderr.slice(run.stderr.indexOf('(') + 1))
    }
    const steps = files.slice(1).map((file, i) => apart(files[i], file))
    const flashes = files
      .slice(1, -1)
      .map((file, i) => ({ file, before: steps[i], after: steps[i + 1], across: apart(files[i], files[i + 2]) }))
      .filter(({ before, after, across }) => Math.min(before, after) > 0.02 && across < 0.5 * Math.min(before, after))
    console.log(
      `${name}: ${files.length} frames over ${(frames.at(-1).at - frames[0].at).toFixed(0)}ms (${outOfTurn} delivered out of turn); travel ${travelled.map((p) => p.toFixed(2)).join(' ')}; steps backwards ${backwards}; flashes ${flashes.length}`
    )
    if (backwards > 0 || flashes.length > 0) process.exitCode = 1
    const wanted = Math.min(files.length, 9)
    const chosen = Array.from({ length: wanted }, (_, i) => files[Math.round((i * (files.length - 1)) / Math.max(1, wanted - 1))])
    execFileSync('convert', [...chosen, '-bordercolor', '#fffaf0', '-border', '3', '+append', '-resize', '1800x', path.join(out, `${name}.png`)])
    if (publish) {
      mkdirSync(publish, { recursive: true })
      execFileSync('convert', [path.join(out, `${name}.png`), '-quality', '86', path.join(publish, `motion-${name}.jpg`)])
    }
  }
} finally {
  await browser.close()
}
