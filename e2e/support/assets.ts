/**
 * The locked bytes, and a way to recognise them on the wire.
 *
 * The manifest is read, never written. Files are identified by the SHA-256 of
 * what the browser received, so nothing here knows or cares what the bundler
 * called them.
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { BrowserContext, Page, Response } from '@playwright/test'

import { REPO_ROOT } from './origin'

export interface LockedAsset {
  /** The source path the manifest names. */
  file: string
  hash: string
}

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** `<hash>  <path>` per line: a machine-defined format, split on its separator. */
export function lockedAssets(): LockedAsset[] {
  return readFileSync(path.join(REPO_ROOT, 'docs/meridian-2027/ASSETS.sha256'), 'utf8')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .map(line => {
      const gap = line.indexOf('  ')
      return { hash: line.slice(0, gap), file: line.slice(gap + 2) }
    })
}

export interface Received {
  /** Path on the app's origin. */
  path: string
  hash: string
  size: number
  type: string
  fromServiceWorker: boolean
}

/**
 * Record every response the pages of a context receive, by content.
 *
 * Responses the service worker fetches for itself while it installs are left
 * out: a file that is only ever precached is a file the page does not use.
 */
export function recordResponses(context: BrowserContext): { received: () => Promise<Received[]>; clear: () => void } {
  let pending: Promise<Received | null>[] = []
  const describe = async (response: Response): Promise<Received | null> => {
    if (response.request().serviceWorker() !== null) return null
    try {
      const body = await response.body()
      return {
        path: new URL(response.url()).pathname,
        hash: sha256(body),
        size: body.length,
        type: response.headers()['content-type'] ?? '',
        fromServiceWorker: response.fromServiceWorker(),
      }
    } catch {
      // A body the engine did not keep — a redirect, or a page that has gone.
      return null
    }
  }
  context.on('response', response => pending.push(describe(response)))
  return {
    received: async () => (await Promise.all(pending)).filter(entry => entry !== null),
    clear: () => {
      pending = []
    },
  }
}

/** Wait until every face the page has asked for has finished loading. */
export async function facesSettled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready
  })
}

/** Ask the page to fetch a URL and hash what it gets, so the answer takes the page's own path — worker included. */
export async function hashThroughPage(page: Page, url: string): Promise<{ hash: string; size: number }> {
  return page.evaluate(async target => {
    // `no-store` keeps the browser's own HTTP cache out of the answer.
    const response = await fetch(target, { cache: 'no-store' })
    if (!response.ok) throw new Error(`${target} answered ${response.status}`)
    const bytes = await response.arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    return { hash, size: bytes.byteLength }
  }, url)
}

/** Wait for the service worker to have installed, activated and taken over this page. */
export async function workerInControl(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    const worker = registration.active
    if (worker !== null && worker.state !== 'activated') {
      await new Promise<void>(resolve => {
        worker.addEventListener('statechange', () => {
          if (worker.state === 'activated') resolve()
        })
      })
    }
    if (navigator.serviceWorker.controller === null) {
      await new Promise<void>(resolve => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true })
      })
    }
  })
}
