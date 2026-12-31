#!/usr/bin/env node
/**
 * Photographs the reference at rest and fully open, in one engine.
 *
 *   node scripts/reference/shoot-reference.mjs <chromium|webkit> <outDir>
 *
 * 393 × 852 CSS px at DPR 2, the measuring frame. Refuses to save anything
 * until the locked faces and the painting have really loaded: a screenshot in
 * fallback type is not a reference.
 */

import { mkdirSync } from 'node:fs'
import path from 'node:path'
import * as playwright from '@playwright/test'

const [engine = 'chromium', outDir = '/tmp/meridian-reference'] = process.argv.slice(2)
const ORIGIN = process.env.SCENE_ORIGIN ?? 'http://127.0.0.1:5201'

mkdirSync(outDir, { recursive: true })
const browser = await playwright[engine].launch()
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 })
  await page.goto(`${ORIGIN}/docs/meridian-2027/reference.local.html`, { waitUntil: 'load' })
  await page.waitForFunction(() => document.documentElement.dataset.referenceReady === 'true')
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready
    const faces = [...document.fonts].map(face => `${face.family} ${face.weight} ${face.status}`)
    const image = new Image()
    image.src = '../../src/assets/lakeside/lake.webp'
    await image.decode()
    const face = document.querySelector('.m-face').getBoundingClientRect()
    return {
      faces,
      painting: `${image.naturalWidth}x${image.naturalHeight}`,
      frame: `${face.x},${face.y} ${face.width}x${face.height}`,
      icons: document.querySelectorAll('svg.lucide').length,
      emptySlots: document.querySelectorAll('i[data-lucide]').length,
    }
  })
  console.log(engine, JSON.stringify(loaded))
  if (loaded.faces.some(face => !face.endsWith('loaded'))) throw new Error('a locked face did not load')
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(outDir, `reference-${engine}-rest.png`) })
  await page.locator('.m-later').click()
  await page.waitForFunction(
    () => document.querySelector('.m-face').style.getPropertyValue('--travel') === '1'
  )
  await page.mouse.move(2, 2)
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(outDir, `reference-${engine}-open.png`) })
} finally {
  await browser.close()
}
