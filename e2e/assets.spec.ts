/**
 * The artwork gate, in a browser.
 *
 * `scripts/check-assets.mjs` answers the same question of the files on disk.
 * This asks it of what a page receives: the painting and the three faces are
 * recognised by the SHA-256 of the bytes the browser was handed, whatever the
 * bundler called them, and compared with docs/meridian-2027/ASSETS.sha256.
 *
 * Proves: the production build serves the locked bytes; the page asks for them;
 * the stylesheet points at them; the service worker hands back the same bytes
 * with no server left running.
 * Does not prove: that the painting is framed, coloured or positioned as
 * approved. That is a comparison of pixels, and it lives elsewhere.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'

import {
  facesSettled,
  hashThroughPage,
  lockedAssets,
  recordResponses,
  sha256,
  workerInControl,
} from './support/assets'
import type { Received } from './support/assets'
import { REPO_ROOT } from './support/origin'
import { appReady } from './support/seed'
import { expect, test } from './support/test'

const locked = lockedAssets()
const painting = locked.find(asset => asset.file.endsWith('.webp'))!
const faces = locked.filter(asset => asset.file.endsWith('.woff'))

/** Which locked file each declared face has to be. */
const FACE_FILES: Record<string, string> = {
  'Fraunces 400': 'Fraunces_400Regular.woff',
  'DM Sans 400': 'DMSans_400Regular.woff',
  'DM Sans 700': 'DMSans_700Bold.woff',
}

/** The home-screen icons are the only other pictures the app has, and they are not artwork. */
function isAppIcon(entry: Received): boolean {
  return entry.type.startsWith('image/png')
}

function receivedPath(received: readonly Received[], hash: string): string {
  const entry = received.find(candidate => candidate.hash === hash)
  if (entry === undefined) throw new Error(`the page received no response with the bytes ${hash}`)
  return entry.path
}

/**
 * Every picture the document paints: `background-image` on any element or its
 * pseudo-elements, and any <img>. The scene may use either.
 */
async function paintedPictures(page: Page): Promise<{ path: string; width: number; height: number }[]> {
  return page.evaluate(() => {
    const painted: { path: string; width: number; height: number }[] = []
    const add = (url: string, box: DOMRect) =>
      painted.push({ path: new URL(url, location.href).pathname, width: box.width, height: box.height })
    for (const element of document.querySelectorAll('*')) {
      const box = element.getBoundingClientRect()
      if (element instanceof HTMLImageElement && element.currentSrc) add(element.currentSrc, box)
      for (const part of [null, '::before', '::after']) {
        for (const layer of getComputedStyle(element, part).backgroundImage.split('url("').slice(1)) {
          add(layer.slice(0, layer.indexOf('")')), box)
        }
      }
    }
    return painted
  })
}

/** The faces the stylesheet declares, each with the file it points at. */
async function declaredFaces(page: Page): Promise<{ face: string; path: string }[]> {
  return page.evaluate(() => {
    const declared: { face: string; path: string }[] = []
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (!(rule instanceof CSSFontFaceRule)) continue
        const family = rule.style.getPropertyValue('font-family').replaceAll('"', '').replaceAll("'", '')
        const source = rule.style.getPropertyValue('src')
        const url = source.slice(source.indexOf('url("') + 5, source.indexOf('")'))
        declared.push({
          face: `${family} ${rule.style.getPropertyValue('font-weight')}`,
          path: new URL(url, sheet.href ?? location.href).pathname,
        })
      }
    }
    return declared
  })
}

test('the locked sources are the approved bytes', () => {
  expect(locked).toHaveLength(4)
  for (const { file, hash } of locked) {
    expect(sha256(readFileSync(path.join(REPO_ROOT, file))), file).toBe(hash)
  }
})

test('the page receives the locked painting and faces, and nothing in their place', async ({ context, page }) => {
  const responses = recordResponses(context)
  await page.goto('/')
  await appReady(page)
  await facesSettled(page)
  // Direction is where the regular weight is set on this build. Now will need
  // all three on its own once the scene has replaced the placeholder.
  await page.goto('/#view=direction')
  await appReady(page)
  await facesSettled(page)

  const received = await responses.received()
  for (const { file, hash } of locked) {
    expect(received.map(entry => entry.hash), `${file} reached the page`).toContain(hash)
  }

  const strangers = received.filter(
    entry =>
      (entry.type.startsWith('image/') || entry.type.startsWith('font/')) &&
      !isAppIcon(entry) &&
      !locked.some(asset => asset.hash === entry.hash)
  )
  expect(strangers, 'pictures or faces that are not the locked ones').toEqual([])
})

test('the painting on screen is the locked file, decoded at its own size', async ({ context, page }) => {
  const responses = recordResponses(context)
  await page.goto('/')
  await appReady(page)

  const file = receivedPath(await responses.received(), painting.hash)
  const pictures = (await paintedPictures(page)).filter(picture => picture.width > 0 && picture.height > 0)
  expect(pictures.length, 'something paints a picture').toBeGreaterThan(0)
  expect([...new Set(pictures.map(picture => picture.path))], 'one painting, and it is the locked one').toEqual([file])

  const size = await page.evaluate(async source => {
    const image = new Image()
    image.src = source
    await image.decode()
    return { width: image.naturalWidth, height: image.naturalHeight }
  }, file)
  expect(size).toEqual({ width: 852, height: 1846 })
})

test('the stylesheet sets its type in the locked faces', async ({ context, page }) => {
  const responses = recordResponses(context)
  await page.goto('/')
  await appReady(page)
  await page.goto('/#view=direction')
  await appReady(page)
  await facesSettled(page)
  const received = await responses.received()

  const declared = await declaredFaces(page)
  expect(declared.map(entry => entry.face).sort()).toEqual(Object.keys(FACE_FILES).sort())
  for (const { face, path: file } of declared) {
    const asset = faces.find(candidate => candidate.file.endsWith(FACE_FILES[face]))!
    expect(received.find(entry => entry.path === file)?.hash, `${face} is ${asset.file}`).toBe(asset.hash)
  }

  // Loaded, not merely declared, and first in line for the heading.
  const loaded = await page.evaluate(() =>
    [...document.fonts]
      .filter(face => face.status === 'loaded')
      .map(face => `${face.family.replaceAll('"', '')} ${face.weight}`)
      .sort()
  )
  expect(loaded).toEqual(Object.keys(FACE_FILES).sort())
  const heading = await page.getByRole('heading', { level: 1 }).evaluate(node => getComputedStyle(node).fontFamily)
  expect(heading.replaceAll('"', '').split(',')[0]).toBe('Fraunces')
})

test('text is measured in the loaded face, not a fallback', async ({ page }) => {
  await page.goto('/#view=direction')
  await appReady(page)
  await facesSettled(page)
  // Computed style names the wanted face even when the glyphs come from the
  // next one in the list. Widths cannot: the same words set with and without
  // the face at the head of the list differ only if it is really in use.
  const widths = await page.evaluate(() => {
    const measure = (font: string) => {
      const line = document.createElement('span')
      line.style.cssText = `position:absolute;white-space:nowrap;visibility:hidden;font:${font}`
      line.textContent = 'Project sign-off, Tuesday 12 January'
      document.body.append(line)
      const { width } = line.getBoundingClientRect()
      line.remove()
      return Math.round(width * 100) / 100
    }
    return {
      fraunces: measure('400 36px Fraunces, monospace'),
      sans: measure('400 36px "DM Sans", monospace'),
      bold: measure('700 36px "DM Sans", monospace'),
      fallback: measure('400 36px monospace'),
      fallbackBold: measure('700 36px monospace'),
    }
  })
  expect(widths.fraunces).not.toBe(widths.fallback)
  expect(widths.sans).not.toBe(widths.fallback)
  expect(widths.bold).not.toBe(widths.fallbackBold)
  expect(new Set([widths.fraunces, widths.sans, widths.bold]).size, 'three distinct faces').toBe(3)
})

test('the same bytes come back from the service worker with the server gone', async ({ context, page, origin }) => {
  const online = recordResponses(context)
  await page.goto(`${origin.url}/`)
  await appReady(page)
  await workerInControl(page)
  const files = new Map<string, string>()
  await page.goto(`${origin.url}/#view=direction`)
  await facesSettled(page)
  for (const { file, hash } of locked) files.set(file, receivedPath(await online.received(), hash))

  await origin.stop()
  const servedBefore = origin.served.length

  // What the page itself loads when it is opened with nothing behind it.
  const offline = recordResponses(context)
  await page.goto(`${origin.url}/boot.js`)
  await page.goto(`${origin.url}/`)
  await appReady(page)
  await facesSettled(page)
  const received = await offline.received()
  expect(received.map(entry => entry.hash)).toContain(painting.hash)
  expect(received.filter(entry => entry.type.startsWith('font/') || entry.path.endsWith('.woff')).length).toBeGreaterThan(0)
  for (const entry of received.filter(candidate => candidate.path.endsWith('.woff'))) {
    expect(faces.map(face => face.hash), entry.path).toContain(entry.hash)
  }

  // And every one of the four, asked for outright. The HTTP cache is ruled out
  // by `no-store` and the server by being stopped, which leaves the worker.
  for (const { file, hash } of locked) {
    expect((await hashThroughPage(page, files.get(file)!)).hash, file).toBe(hash)
  }
  expect(origin.served.length, 'requests that reached a server').toBe(servedBefore)
})
