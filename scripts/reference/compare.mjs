#!/usr/bin/env node
/**
 * Photographs the reference and the scene the same way and measures the
 * difference: geometry element by element, then pixels.
 *
 *   npx vite --port 5201 &
 *   node scripts/reference/extract.mjs
 *   node scripts/reference/compare.mjs [--engine chromium,webkit] [--height 852,793]
 *                                      [--dpr 2] [--out dir] [--publish dir] [--boxes]
 *
 * `--out` gets every picture at full size. `--publish` gets one small sheet for
 * each comparison — reference, scene, the two laid over each other, and the
 * pixels that differ — and the measurements as they were printed.
 *
 * The reference is always taken at 393 × 852. A shorter scene is compared with
 * the reference's lower edge aligned to its own, because that is what an
 * installed phone does: the system bar covers the top of the sky and the rest
 * of the composition stays where it was on the glass.
 *
 * Needs ImageMagick (`convert`, `compare`) on PATH. Synthetic content only.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import * as playwright from '@playwright/test'

const ORIGIN = process.env.SCENE_ORIGIN ?? 'http://127.0.0.1:5201'
const WIDTH = 393
const REFERENCE_HEIGHT = 852

function option(name, fallback) {
  const at = process.argv.indexOf(`--${name}`)
  return at === -1 ? fallback : process.argv[at + 1]
}
const DPR = Number(option('dpr', '2'))
const engines = option('engine', 'chromium,webkit').split(',')
const heights = option('height', '852,793').split(',').map(Number)
const out = option('out', '/tmp/meridian-compare')
const publish = option('publish', null)
const printBoxes = process.argv.includes('--boxes')
mkdirSync(out, { recursive: true })
if (publish) mkdirSync(publish, { recursive: true })

const said = []
const say = (line) => {
  said.push(line)
  console.log(line)
}

/** The same thing in each page, by its own selector. */
const PAIRS = [
  ['painting', '.m-backdrop', '.now-backdrop'],
  ['mark', '.m-mark', '.now-mark'],
  ['date', '.m-hero .m-kicker', '.now-hero .now-kicker'],
  ['headline', '.m-hero .m-headline', '.now-hero .now-headline'],
  ['caption', '.m-hero .m-caption', '.now-hero .now-caption'],
  ['Today tag', '.m-place.day .m-tag', '.now-place-day .now-tag'],
  ['Today stem', '.m-place.day .m-stem', '.now-place-day .now-stem'],
  ['Read tag', '.m-place.book .m-tag', '.now-place:not(.now-place-day) .now-tag'],
  ['Read stem', '.m-place.book .m-stem', '.now-place:not(.now-place-day) .now-stem'],
  ...[1, 2, 3, 4, 5].flatMap((n) => [
    [`light ${n} ring`, `.m-light:nth-child(${n}) .m-ring`, `.now-light:nth-child(${n}) .now-ring`],
    [`light ${n} beam`, `.m-light:nth-child(${n}) .m-beam`, `.now-light:nth-child(${n}) .now-beam`],
    [`light ${n} halo`, `.m-light:nth-child(${n}) .m-halo`, `.now-light:nth-child(${n}) .now-halo`],
  ]),
  ['pill', '.m-later', '.now-later'],
  ['pill text', '.m-later span', '.now-later-text'],
  ['pill chevron', '.m-later svg', '.now-later svg'],
  ['microphone', '.m-overview .m-pulse', '.now-overview .now-pulse'],
  ['paper', '.m-paper', '.now-paper'],
  ['fold', '.m-fold', '.now-fold'],
  ['fold date', '.m-fold .m-date', '.now-fold .now-date'],
  ['fold chevron', '.m-fold svg', '.now-fold svg'],
  ['paper headline', '.m-paper > .m-headline', '.now-lead .now-headline'],
  ['paper caption', '.m-paper > .m-caption', '.now-lead .now-caption'],
  ['check', '.m-done', '.now-act'],
  ['check icon', '.m-done svg', '.now-act svg'],
  ['Later today', '.m-agenda .m-kicker', '.now-agenda-head'],
  ...[1, 2, 3].flatMap((n) => [
    [`row ${n} time`, `.m-event:nth-child(${n + 1}) time`, `.now-row:nth-child(${n}) time`],
    [`row ${n} icon`, `.m-event:nth-child(${n + 1}) svg`, `.now-row:nth-child(${n}) svg`],
  ]),
  ['dock', '.m-nav', '.now-dock'],
  ['dock Now icon', '.m-nav .m-item:nth-child(1) svg', '.now-dock-item:nth-child(1) svg'],
  ['dock Direction icon', '.m-nav .m-item:nth-child(2) svg', '.now-dock-item:nth-child(2) svg'],
  ['dock microphone', '.m-nav .m-pulse', '.now-dock .now-pulse'],
  ['dock Read icon', '.m-nav .m-item:nth-child(4) svg', '.now-dock-item:nth-child(4) svg'],
  ['dock Year icon', '.m-nav .m-item:nth-child(5) svg', '.now-dock-item:nth-child(5) svg'],
]

const boxes = (page, selectors) =>
  page.evaluate(
    (list) =>
      list.map((selector) => {
        const element = document.querySelector(selector)
        if (!element) return null
        const r = element.getBoundingClientRect()
        const c = getComputedStyle(element)
        // The clamp's inner allowance is not part of where the words are.
        const pad = {
          top: parseFloat(c.paddingTop) || 0,
          left: parseFloat(c.paddingLeft) || 0,
          right: parseFloat(c.paddingRight) || 0,
          bottom: parseFloat(c.paddingBottom) || 0,
        }
        const words = element.classList.contains('now-headline')
        return {
          x: r.x + (words ? pad.left : 0),
          y: r.y + (words ? pad.top : 0),
          w: r.width - (words ? pad.left + pad.right : 0),
          h: r.height - (words ? pad.top + pad.bottom : 0),
        }
      }),
    selectors
  )

async function loaded(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(['400 20px Fraunces', '400 16px "DM Sans"', '700 16px "DM Sans"'].map((face) => document.fonts.load(face)))
  })
  const missing = await page.evaluate(() =>
    ['400 20px Fraunces', '400 16px "DM Sans"', '700 16px "DM Sans"'].filter((face) => !document.fonts.check(face))
  )
  if (missing.length > 0) throw new Error(`faces not loaded: ${missing.join(', ')}`)
}

const settled = (page, selector, value) =>
  page.waitForFunction(
    ([where, wanted]) => document.querySelector(where).style.getPropertyValue('--travel') === wanted,
    [selector, value]
  )

const im = (...args) => execFileSync('convert', args)

/** Pixels that differ by more than `fuzz`, as a share of the picture. */
function differing(a, b, fuzz, diff) {
  const run = spawnSync('compare', ['-metric', 'AE', '-fuzz', fuzz, a, b, diff ?? 'null:'], { encoding: 'utf8' })
  return Number.parseFloat(run.stderr)
}
function meanError(a, b) {
  const run = spawnSync('compare', ['-metric', 'MAE', a, b, 'null:'], { encoding: 'utf8' })
  return run.stderr.trim()
}

for (const engine of engines) {
  const browser = await playwright[engine].launch()
  try {
    const reference = await browser.newPage({
      viewport: { width: WIDTH, height: REFERENCE_HEIGHT },
      deviceScaleFactor: DPR,
    })
    await reference.goto(`${ORIGIN}/docs/meridian-2027/reference.local.html`)
    await reference.waitForFunction(() => document.documentElement.dataset.referenceReady === 'true')
    await loaded(reference)

    const taken = {}
    for (const position of ['rest', 'open']) {
      if (position === 'open') {
        await reference.locator('.m-later').click()
        await settled(reference, '.m-face', '1')
        await reference.mouse.move(1, 1)
      }
      await reference.waitForTimeout(250)
      const file = path.join(out, `${engine}-reference-${position}.png`)
      await reference.screenshot({ path: file })
      taken[position] = { file, boxes: await boxes(reference, PAIRS.map((pair) => pair[1])) }
    }

    for (const height of heights) {
      const scene = await browser.newPage({ viewport: { width: WIDTH, height }, deviceScaleFactor: DPR })
      await scene.goto(`${ORIGIN}/dev/now-harness.html?scenario=reference`)
      await scene.locator('.now-frame').waitFor()
      await loaded(scene)
      const cut = REFERENCE_HEIGHT - height

      for (const position of ['rest', 'open']) {
        if (position === 'open') {
          await scene.locator('.now-later').click()
          await settled(scene, '.now-frame', '1')
          await scene.mouse.move(1, 1)
        }
        await scene.waitForTimeout(250)
        const name = `${engine}-${WIDTH}x${height}-${position}`
        const file = path.join(out, `${name}-scene.png`)
        await scene.screenshot({ path: file })

        // Geometry.
        const found = await boxes(scene, PAIRS.map((pair) => pair[2]))
        let worst = { off: 0, what: 'nothing' }
        const narrowerOnPurpose = ['paper headline', 'paper caption']
        const lines = []
        PAIRS.forEach(([what], index) => {
          const a = taken[position].boxes[index]
          const b = found[index]
          if (!a || !b) {
            lines.push(`   ${what.padEnd(20)} MISSING in ${a ? 'scene' : 'reference'}`)
            worst = { off: Infinity, what }
            return
          }
          const d = { x: b.x - a.x, y: b.y + cut - a.y, w: b.w - a.w, h: b.h - a.h }
          const off = Math.max(...Object.entries(d).map(([side, by]) => (side === 'w' && narrowerOnPurpose.includes(what) ? 0 : Math.abs(by))))
          if (off > worst.off) worst = { off, what }
          if (printBoxes || off > 0.5 || Math.abs(d.w) > 0.5)
            lines.push(
              `   ${what.padEnd(20)} dx ${d.x.toFixed(2).padStart(7)}  dy ${d.y.toFixed(2).padStart(7)}  dw ${d.w.toFixed(2).padStart(7)}  dh ${d.h.toFixed(2).padStart(7)}`
            )
        })

        // Pixels, against the part of the reference this screen can show.
        const crop = path.join(out, `${name}-reference.png`)
        im(taken[position].file, '-crop', `${WIDTH * DPR}x${height * DPR}+0+${cut * DPR}`, '+repage', crop)
        const total = WIDTH * DPR * height * DPR
        const share = (fuzz) => ((100 * differing(crop, file, fuzz)) / total).toFixed(3)
        const diff = path.join(out, `${name}-difference.png`)
        differing(crop, file, '4%', diff)
        im(crop, file, '-define', 'compose:args=50,50', '-compose', 'blend', '-composite', path.join(out, `${name}-overlay.png`))
        execFileSync('convert', [crop, file, path.join(out, `${name}-overlay.png`), diff, '+append', '-resize', `${100 / DPR}%`, path.join(out, `${name}-sheet.png`)])

        // The two boxes that are meant to differ keep the check clear of the
        // words; where the words start is the same, and that is what counts.
        say(
          `${name}: worst box ${worst.off.toFixed(2)}px (${worst.what}); pixels differing >1% ${share('1%')}%, >4% ${share('4%')}%, >10% ${share('10%')}%; MAE ${meanError(crop, file)}`
        )
        for (const line of lines) say(line)
        if (publish) {
          execFileSync('convert', [path.join(out, `${name}-sheet.png`), '-quality', '86', path.join(publish, `${name}.jpg`)])
        }
      }
      await scene.close()
    }
  } finally {
    await browser.close()
  }
}
if (publish) {
  writeFileSync(
    path.join(publish, 'measurements.txt'),
    [
      `scripts/reference/compare.mjs, DPR ${DPR}. Offsets are scene minus reference in CSS px, lower edges aligned.`,
      'Only boxes more than 0.5px apart are listed. The two paper widths differ on purpose: the scene keeps',
      'the words clear of the check.',
      '',
      ...said,
      '',
    ].join('\n')
  )
}
