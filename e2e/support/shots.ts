/**
 * The screens the acceptance protocol names, and a way to photograph them.
 *
 * Pictures go to `e2e/.artifacts/shots`, which is never committed. Set
 * `QA_EVIDENCE=1` to write the reduced copies that belong in
 * docs/meridian-2027/review/qa instead: phone width, JPEG, synthetic content.
 *
 * These are browser windows of a given size. None of them is a phone: there is
 * no notch, no home indicator, and `env(safe-area-inset-*)` is zero.
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'

import { REPO_ROOT } from './origin'

export interface Screen {
  name: string
  width: number
  height: number
  note: string
}

export const SCREENS: readonly Screen[] = [
  { name: 'reference', width: 393, height: 852, note: 'the measuring frame' },
  { name: 'installed', width: 393, height: 793, note: 'an installed iPhone app under the default status bar' },
  { name: 'small', width: 375, height: 667, note: 'the shortest iPhone still in use' },
  { name: 'browser', width: 393, height: 659, note: 'Safari with both toolbars showing' },
  { name: 'common', width: 390, height: 844, note: '' },
  { name: 'large', width: 430, height: 932, note: '' },
  { name: 'landscape', width: 852, height: 393, note: 'a phone on its side' },
  { name: 'laptop', width: 1280, height: 800, note: '' },
]

export const SHOTS = path.join(REPO_ROOT, 'e2e/.artifacts/shots')
export const EVIDENCE = path.join(REPO_ROOT, 'docs/meridian-2027/review/qa')

/** Photograph what is showing. Returns the full-size file. */
export async function shoot(page: Page, name: string): Promise<string> {
  mkdirSync(SHOTS, { recursive: true })
  const file = path.join(SHOTS, `${name}.png`)
  await page.screenshot({ path: file })
  if (process.env.QA_EVIDENCE === '1') {
    mkdirSync(EVIDENCE, { recursive: true })
    execFileSync('convert', [file, '-resize', '50%', '-strip', '-quality', '86', path.join(EVIDENCE, `${name}.jpg`)])
  }
  return file
}
