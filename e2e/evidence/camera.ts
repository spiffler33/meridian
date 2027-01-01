/**
 * Where a picture goes, and what size it is when it gets there.
 *
 * Every picture is the production build at an iPhone's 393 x 852, twice that in
 * pixels, as the engine drew it, then saved as JPEG. None of them is a phone.
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'

import { facesSettled } from '../support/assets'
import { REPO_ROOT } from '../support/origin'

export const COMPASS = path.join(REPO_ROOT, 'docs/meridian-2027/review/compass')

export interface Shot {
  /** The whole length of the page rather than what fits on the screen. */
  whole?: boolean
}

/** `camera('before', 'webkit')` answers with a function that photographs the page under a plain name. */
export function camera(album: string, engine: string) {
  const directory = path.join(COMPASS, album)
  mkdirSync(directory, { recursive: true })
  return async (page: Page, name: string, { whole = false }: Shot = {}): Promise<string> => {
    await facesSettled(page)
    // This WebKit draws a desktop's scrollbars, which come out as a black edge. A phone has none to draw.
    await page.addStyleTag({ content: '::-webkit-scrollbar { display: none }' })
    // A sheet takes 180 ms to rise and a shade less to leave.
    await page.waitForTimeout(400)
    const file = path.join(directory, `${name}-${engine}.jpg`)
    const full = `${file}.png`
    await page.screenshot({ path: full, fullPage: whole })
    execFileSync('convert', [full, '-strip', '-interlace', 'Plane', '-sampling-factor', '4:2:0', '-quality', '80', file])
    rmSync(full)
    return file
  }
}
