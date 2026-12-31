#!/usr/bin/env node
/**
 * One sheet of every shape of screen, at rest and open.
 *
 *   node scripts/reference/screens.mjs [--engine webkit] [--scenario reference] [--scale 1] --publish dir
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import * as playwright from '@playwright/test'

const ORIGIN = process.env.SCENE_ORIGIN ?? 'http://127.0.0.1:5201'
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`)
  return at === -1 ? fallback : process.argv[at + 1]
}
const engine = option('engine', 'webkit')
const scenario = option('scenario', 'reference')
const scale = option('scale', '1')
const publish = option('publish', '/tmp/meridian-screens')
const work = '/tmp/meridian-screens-work'
mkdirSync(publish, { recursive: true })
mkdirSync(work, { recursive: true })

const PORTRAIT = [
  [393, 852],
  [393, 793],
  [390, 844],
  [390, 797],
  [430, 932],
  [375, 667],
  [375, 647],
  [393, 660],
  [375, 553],
]
const WIDE = [
  [852, 393],
  [1280, 800],
]

const browser = await playwright[engine].launch()
const shoot = async ([width, height]) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  await page.goto(`${ORIGIN}/dev/now-harness.html?scenario=${scenario}&scale=${scale}`)
  await page.locator('.now-frame').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(250)
  const files = []
  for (const position of ['rest', 'open']) {
    if (position === 'open') {
      await page.locator('.now-later').click()
      await page.waitForFunction(() => document.querySelector('.now-frame').style.getPropertyValue('--travel') === '1')
      await page.mouse.move(1, 1)
      await page.waitForTimeout(200)
    }
    const file = path.join(work, `${width}x${height}-${position}.png`)
    await page.screenshot({ path: file })
    files.push(file)
  }
  await page.close()
  const pair = path.join(work, `${width}x${height}.png`)
  execFileSync('convert', [...files, '-background', 'white', '-splice', '10x0', '+append', '-gravity', 'south', '-pointsize', '22', '-splice', '0x40', '-annotate', '+0+8', `${width} × ${height}`, pair])
  return pair
}
try {
  const portrait = []
  for (const size of PORTRAIT) portrait.push(await shoot(size))
  const wide = []
  for (const size of WIDE) wide.push(await shoot(size))
  const tag = `${engine}${scenario === 'reference' ? '' : `-${scenario}`}${scale === '1' ? '' : `-type-${scale}`}`
  execFileSync('montage', [...portrait, '-tile', '5x', '-geometry', '620x+14+14', '-gravity', 'north', '-background', 'white', '-quality', '82', path.join(publish, `screens-${tag}.jpg`)])
  execFileSync('convert', [...wide, '-background', 'white', '-resize', '1800x', '-append', '-quality', '82', path.join(publish, `screens-${tag}-wide.jpg`)])
  console.log(`wrote screens-${tag}.jpg and screens-${tag}-wide.jpg`)
} finally {
  await browser.close()
}
