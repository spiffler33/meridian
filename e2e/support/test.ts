/**
 * The `test` every spec here imports.
 *
 * Playwright's own, with three things added that no test should have to ask
 * for: a browser context that cannot reach the network (`wire`), a failed test
 * when the page threw something nobody caught, and a failed test when the
 * Content-Security-Policy refused something. The context is Playwright's
 * per-test one, so storage, workers and history are always new.
 */

import { expect, test as base } from '@playwright/test'
import type { ConsoleMessage } from '@playwright/test'

import { Origin } from './origin'
import { Wire } from './wire'

/** What went wrong in any page of the context, whether or not a test looks. */
export interface Problems {
  /** Uncaught exceptions and unhandled rejections. */
  uncaught: string[]
  /** Refusals by the page's own Content-Security-Policy. */
  policy: string[]
  /** Everything written to console.error, including the browser's own network complaints. */
  console: string[]
}

interface Fixtures {
  wire: Wire
  /** A production preview of this test's own, which can be stopped. */
  origin: Origin
  problems: Problems
}

export const test = base.extend<Fixtures>({
  // Playwright requires the pattern; this fixture depends on nothing.
  // eslint-disable-next-line no-empty-pattern
  wire: async ({}, provide) => {
    const wire = new Wire()
    await wire.open()
    await provide(wire)
    await wire.close()
  },

  proxy: async ({ wire }, provide) => {
    await provide({ server: wire.server, bypass: '127.0.0.1' })
  },

  // The stand-in's certificate is self-signed. Nothing real is behind it.
  ignoreHTTPSErrors: true,

  // eslint-disable-next-line no-empty-pattern
  origin: async ({}, provide) => {
    const origin = new Origin()
    await origin.start()
    await provide(origin)
    await origin.stop()
  },

  problems: [
    async ({ context }, provide) => {
      const problems: Problems = { uncaught: [], policy: [], console: [] }
      context.on('weberror', error => {
        const text = String(error.error())
        // WebKit words a request cut short by the page going away as a refusal,
        // and Playwright hands it over as an exception. Nothing was thrown.
        if (text.includes('due to access control checks')) problems.console.push(text)
        else problems.uncaught.push(text)
      })
      context.on('console', (message: ConsoleMessage) => {
        if (message.type() !== 'error') return
        const text = message.text()
        problems.console.push(text)
        if (text.includes('Content Security Policy') || text.includes('Content-Security-Policy')) {
          problems.policy.push(text)
        }
      })
      await provide(problems)
      expect(problems.uncaught, 'uncaught errors in the page').toEqual([])
      expect(problems.policy, 'refusals by the content security policy').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
