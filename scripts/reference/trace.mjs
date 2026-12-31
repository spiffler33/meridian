#!/usr/bin/env node
/**
 * What the browser has to do while the scene is moving.
 *
 *   node scripts/reference/trace.mjs [url]
 *
 * Records Chromium's own timeline over an open and a close, and adds up the
 * main-thread work inside the motion: script, style, layout, paint. Names
 * anything that should not be there at all — a layout forced from script, a
 * task over 50ms, the painting being decoded again.
 */

import { chromium } from '@playwright/test'

const ORIGIN = process.env.SCENE_ORIGIN ?? 'http://127.0.0.1:5201'
const url = process.argv[2] ?? `${ORIGIN}/dev/now-harness.html?scenario=reference`
const isReference = url.includes('reference.local')
const FRAME = isReference ? '.m-face' : '.now-frame'
const OPEN = isReference ? '.m-later' : '.now-later'
const CLOSE = isReference ? '.m-fold' : '.now-fold'

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3 })
  await page.goto(url)
  await page.locator(OPEN).waitFor()
  await page.evaluate(() => document.fonts.ready)
  // Once each way first, so that what is measured is the everyday case.
  const settle = (value) =>
    page.waitForFunction(
      ([s, v]) => document.querySelector(s).style.getPropertyValue('--travel') === v,
      [FRAME, value]
    )
  await page.locator(OPEN).click()
  await settle('1')
  await page.locator(CLOSE).click()
  await settle('0')
  await page.waitForTimeout(700)

  const cdp = await page.context().newCDPSession(page)
  const events = []
  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...value))
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: {
      includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing', 'toplevel'],
    },
  })
  for (const [name, target, value] of [
    ['open', OPEN, '1'],
    ['close', CLOSE, '0'],
  ]) {
    await page.evaluate(
      ([s, v, label]) => {
        const element = document.querySelector(s)
        window.addEventListener('click', () => performance.mark(`${label}-start`), { capture: true, once: true })
        const watch = new MutationObserver(() => {
          if (element.style.getPropertyValue('--travel') !== v) return
          performance.mark(`${label}-end`)
          watch.disconnect()
        })
        watch.observe(element, { attributes: true })
      },
      [FRAME, value, name]
    )
    await page.locator(target).click()
    await settle(value)
    await page.waitForTimeout(500)
  }
  const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve))
  await cdp.send('Tracing.end')
  await done

  const mark = (name) => events.find((event) => event.cat.includes('user_timing') && event.name === name)
  for (const name of ['open', 'close']) {
    const start = mark(`${name}-start`)
    const end = mark(`${name}-end`)
    const inside = events.filter(
      (event) => event.pid === start.pid && event.ts >= start.ts && event.ts <= end.ts && (event.ph === 'X' || event.ph === 'I')
    )
    const main = inside.filter((event) => event.tid === start.tid)
    const total = (names) => main.filter((e) => names.includes(e.name)).reduce((sum, e) => sum + (e.dur ?? 0), 0) / 1000
    const count = (names) => main.filter((e) => names.includes(e.name)).length
    const worst = (names) => Math.max(0, ...main.filter((e) => names.includes(e.name)).map((e) => (e.dur ?? 0) / 1000))
    const frames = Math.max(1, count(['FireAnimationFrame']))
    const forced = main.filter(
      (e) => e.name === 'Layout' && main.some((s) => ['FunctionCall', 'FireAnimationFrame', 'EventDispatch'].includes(s.name) && s.ts <= e.ts && s.ts + (s.dur ?? 0) >= e.ts + (e.dur ?? 0))
    )
    const forcedInFrames = forced.filter((e) => main.some((s) => s.name === 'FireAnimationFrame' && s.ts <= e.ts && s.ts + (s.dur ?? 0) >= e.ts))
    const decodes = inside.filter((e) => e.name === 'Decode Image' || e.name === 'ImageDecodeTask' || e.name === 'Decode LazyPixelRef')
    const each = (ms) => `${(ms / frames).toFixed(2)}ms`
    console.log(
      `${name.padEnd(5)} ${((end.ts - start.ts) / 1000).toFixed(0)}ms, ${frames} frames | per frame: script ${each(total(['FunctionCall', 'FireAnimationFrame']) / 2)}, style ${each(total(['UpdateLayoutTree']))}, layout ${each(total(['Layout']))}, paint ${each(total(['Paint', 'PrePaint']))} | worst layout ${worst(['Layout']).toFixed(2)}ms | longest task ${worst(['RunTask', 'ThreadControllerImpl::RunTask']).toFixed(1)}ms | layouts forced from script ${forced.length} (${forcedInFrames.length} inside a frame) | image decodes ${decodes.length}`
    )
  }
} finally {
  await browser.close()
}
