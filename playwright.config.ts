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

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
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
