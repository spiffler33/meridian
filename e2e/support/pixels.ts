/**
 * Reading a screenshot.
 *
 * Playwright's screenshots are 8-bit, non-interlaced PNGs, which is the one
 * kind this decodes: inflate, undo the row filters, and hand back RGBA. Enough
 * to ask how dark a frame is and whether two frames differ, without a
 * dependency and without shelling out once per frame.
 */

import { inflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'

export interface Picture {
  width: number
  height: number
  /** RGBA, row by row. */
  data: Uint8Array
}

function paeth(left: number, up: number, corner: number): number {
  const guess = left + up - corner
  const toLeft = Math.abs(guess - left)
  const toUp = Math.abs(guess - up)
  const toCorner = Math.abs(guess - corner)
  if (toLeft <= toUp && toLeft <= toCorner) return left
  return toUp <= toCorner ? up : corner
}

export function decodePng(file: Buffer): Picture {
  let width = 0
  let height = 0
  let channels = 0
  const parts: Buffer[] = []

  // Eight bytes of signature, then length-prefixed chunks.
  for (let at = 8; at < file.length; ) {
    const size = file.readUInt32BE(at)
    const kind = file.toString('ascii', at + 4, at + 8)
    const body = file.subarray(at + 8, at + 8 + size)
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      if (body[8] !== 8 || body[12] !== 0 || (body[9] !== 2 && body[9] !== 6)) {
        throw new Error('only 8-bit, non-interlaced RGB and RGBA pictures are read here')
      }
      channels = body[9] === 6 ? 4 : 3
    }
    if (kind === 'IDAT') parts.push(body)
    at += size + 12
  }

  const raw = inflateSync(Buffer.concat(parts))
  const stride = width * channels
  const data = new Uint8Array(width * height * 4)
  let previous = new Uint8Array(stride)
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1)
    const filter = raw[start]
    const line = new Uint8Array(stride)
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? line[x - channels] : 0
      const up = previous[x]
      const corner = x >= channels ? previous[x - channels] : 0
      const predicted =
        filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, corner) : 0
      line[x] = raw[start + 1 + x] + predicted
    }
    for (let x = 0; x < width; x += 1) {
      const from = x * channels
      const to = (y * width + x) * 4
      data[to] = line[from]
      data[to + 1] = line[from + 1]
      data[to + 2] = line[from + 2]
      data[to + 3] = channels === 4 ? line[from + 3] : 255
    }
    previous = line
  }
  return { width, height, data }
}

/**
 * The page as it is this instant, finished loading or not.
 *
 * Playwright's own screenshot first waits for `document.fonts.ready`. WebKit
 * holds that back until the whole document has loaded, so a page deliberately
 * kept half loaded could never be photographed there. The switch is
 * Playwright's (undocumented, 1.63); it only skips that wait.
 */
export async function photograph(page: Page): Promise<Picture> {
  const before = process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY
  process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = '1'
  try {
    return decodePng(await page.screenshot())
  } finally {
    if (before === undefined) delete process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY
    else process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = before
  }
}

/** WCAG relative luminance, 0 black to 1 white. */
export function luminance(r: number, g: number, b: number): number {
  const linear = (value: number) => {
    const part = value / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

export interface Light {
  /** Mean luminance of the whole frame. */
  mean: number
  /** Share of the frame that is darker than a night palette's paper would make it. */
  dark: number
}

/**
 * How light a frame is. `dark` counts pixels under 0.05, which the night
 * palette's background (about 0.004) is far below and the painting's own
 * shadows mostly are not.
 */
export function lightOf(picture: Picture): Light {
  let sum = 0
  let dark = 0
  const pixels = picture.width * picture.height
  for (let at = 0; at < picture.data.length; at += 4) {
    const value = luminance(picture.data[at], picture.data[at + 1], picture.data[at + 2])
    sum += value
    if (value < 0.05) dark += 1
  }
  return { mean: sum / pixels, dark: dark / pixels }
}

/** The colour at a point given as fractions of the frame, `[r, g, b]`. */
export function colorAt(picture: Picture, x: number, y: number): [number, number, number] {
  const column = Math.min(picture.width - 1, Math.round(x * picture.width))
  const row = Math.min(picture.height - 1, Math.round(y * picture.height))
  const at = (row * picture.width + column) * 4
  return [picture.data[at], picture.data[at + 1], picture.data[at + 2]]
}

/** Share of pixels that differ by more than `tolerance` in any channel. */
export function changedShare(a: Picture, b: Picture, tolerance = 6): number {
  if (a.width !== b.width || a.height !== b.height) return 1
  let changed = 0
  for (let at = 0; at < a.data.length; at += 4) {
    if (
      Math.abs(a.data[at] - b.data[at]) > tolerance ||
      Math.abs(a.data[at + 1] - b.data[at + 1]) > tolerance ||
      Math.abs(a.data[at + 2] - b.data[at + 2]) > tolerance
    ) {
      changed += 1
    }
  }
  return changed / (a.width * a.height)
}
