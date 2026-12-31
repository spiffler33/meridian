#!/usr/bin/env node
/**
 * The way between the two positions, held still.
 *
 *   node scripts/reference/frames.mjs [--engine chromium] [--height 852] [--out dir] [--publish dir]
 *
 * Sets the same `--travel` on the reference and on the scene and photographs
 * both, so that every point of the motion can be compared the way its ends
 * are. Then looks at the scene's own frames for a gap: a row of the picture
 * between the painting's lower edge and the paper that is neither.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import * as playwright from '@playwright/test'

const ORIGIN = process.env.SCENE_ORIGIN ?? 'http://127.0.0.1:5201'
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`)
  return at === -1 ? fallback : process.argv[at + 1]
}
const engine = option('engine', 'chromium')
const height = Number(option('height', '852'))
const out = option('out', '/tmp/meridian-compare')
const publish = option('publish', null)
const POINTS = [0.02, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9]
mkdirSync(out, { recursive: true })

const browser = await playwright[engine].launch()
try {
  const reference = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 })
  await reference.goto(`${ORIGIN}/docs/meridian-2027/reference.local.html`)
  await reference.waitForFunction(() => document.documentElement.dataset.referenceReady === 'true')
  const scene = await browser.newPage({ viewport: { width: 393, height }, deviceScaleFactor: 2 })
  await scene.goto(`${ORIGIN}/dev/now-harness.html?scenario=reference`)
  await scene.locator('.now-frame').waitFor()
  for (const page of [reference, scene]) await page.evaluate(() => document.fonts.ready)

  const cut = 852 - height
  const sheet = []
  const above = []
  for (const p of POINTS) {
    await reference.evaluate((v) => document.querySelector('.m-face').style.setProperty('--travel', String(v)), p)
    await scene.evaluate((v) => document.querySelector('.now-frame').style.setProperty('--travel', String(v)), p)
    await scene.waitForTimeout(120)
    const a = path.join(out, `frame-${engine}-${height}-${p}-reference.png`)
    const b = path.join(out, `frame-${engine}-${height}-${p}-scene.png`)
    await reference.screenshot({ path: a, clip: { x: 0, y: cut, width: 393, height } })
    await scene.screenshot({ path: b })
    const ae = (fuzz) => {
      const run = spawnSync('compare', ['-metric', 'AE', '-fuzz', fuzz, a, b, 'null:'], { encoding: 'utf8' })
      return ((100 * Number.parseFloat(run.stderr)) / (786 * height * 2)).toFixed(3)
    }
    const edges = await scene.evaluate(() => {
      const frame = document.querySelector('.now-frame').getBoundingClientRect()
      const painting = document.querySelector('.now-backdrop').getBoundingClientRect()
      const paper = document.querySelector('.now-paper').getBoundingClientRect()
      return { paintingEnds: painting.bottom, paperStarts: Math.min(paper.top, frame.bottom), frameEnds: frame.bottom }
    })
    const gap = Math.max(0, Math.min(edges.paperStarts, edges.frameEnds) - edges.paintingEnds)
    console.log(
      `p=${String(p).padEnd(4)}  differing >1% ${ae('1%')}%  >4% ${ae('4%')}%   painting ends ${edges.paintingEnds.toFixed(1)}, paper starts ${edges.paperStarts.toFixed(1)}, own water shows for ${gap.toFixed(1)}px`
    )
    sheet.push(b)
    above.push(a)
  }
  execFileSync('convert', [...sheet, '+append', '-resize', '1900x', path.join(out, `frames-${engine}-${height}.png`)])
  if (publish) {
    // The specimen above, the scene below, at the same points of the motion.
    mkdirSync(publish, { recursive: true })
    execFileSync('convert', [
      '(', ...above.slice(2), '+append', ')',
      '(', ...sheet.slice(2), '+append', ')',
      '-append', '-resize', '1800x', '-quality', '86',
      path.join(publish, `in-between-${engine}-393x${height}.jpg`),
    ])
  }
} finally {
  await browser.close()
}
