import { defineConfig } from '@playwright/test'

/**
 * Browser tests: real engines against the PRODUCTION build, served by
 * `vite preview` on its own local origin.
 *
 * Not the dev server, on purpose. The service worker, the precache manifest,
 * the hashed asset names and the Content-Security-Policy are all properties of
 * the build, and those are exactly the things docs/meridian-2027/ACCEPTANCE.md
 * asks to be verified. `npm run e2e` builds first.
 *
 * Fixtures are synthetic and are written into a throwaway browser profile;
 * nothing here opens the owner's data repository or carries a token. The clock
 * is the test's (`page.clock`), never the app's.
 *
 * The measuring frame is 393 × 852 CSS pixels (DESIGN.md), in Asia/Singapore
 * — the zone the acceptance walkthrough is written in.
 */

const PORT = Number(process.env.E2E_PORT ?? 4317)
const ORIGIN = `http://127.0.0.1:${PORT}`

/**
 * The browser has no way out of this machine.
 *
 * Its proxy is a loopback port nothing listens on, so any request that is not
 * for the app's own origin is refused where it starts, whoever sent it and
 * whether or not a test remembered to intercept it. The browser is also started
 * without the shell's proxy variables: a proxy that adds credentials to
 * outgoing requests would turn one forgotten mock and a fake token into a real
 * write to a real repository.
 *
 * `e2e/support/test.ts` replaces the dead port with a stand-in that answers and
 * keeps a log. This is what holds for a spec that does not use it.
 */
const NOWHERE = { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' }

const environment: Record<string, string> = {}
for (const [name, value] of Object.entries(process.env)) {
  if (value !== undefined && !name.toLowerCase().includes('proxy')) environment[name] = value
}

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // Generated and throwaway: a copied build, recordings, a spec being tried out.
  testIgnore: '**/.artifacts/**',
  // Before anything else: is the server on this port serving the build made here?
  globalSetup: './e2e/support/identity.ts',
  outputDir: 'test-results',
  // One at a time: every test owns the origin's IndexedDB and service worker.
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: ORIGIN,
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    timezoneId: 'Asia/Singapore',
    locale: 'en-SG',
    serviceWorkers: 'allow',
    trace: 'retain-on-failure',
    launchOptions: { proxy: NOWHERE, env: environment },
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: `npm run preview -- --port ${PORT} --strictPort --host 127.0.0.1`,
    url: ORIGIN,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
