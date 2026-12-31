import { defineConfig } from '@playwright/test'

/**
 * The Now scene on its own: gestures, motion, layout and the accessibility
 * tree, in real engines, against the development harness.
 *
 *   npx playwright test -c e2e/scene/playwright.scene.config.ts
 *
 * Separate from the repository's browser suite on purpose. That one runs
 * against the production build; the harness is a development page that the
 * production build does not contain. The files here end in `.scene.ts` so that
 * suite does not collect them.
 */

const PORT = Number(process.env.SCENE_PORT ?? 5211)
const ORIGIN = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.scene.ts',
  outputDir: '../.artifacts/scene',
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  // Gestures are judged in real milliseconds, and this may not be the only
  // thing the machine is doing.
  retries: 1,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
  use: {
    baseURL: ORIGIN,
    viewport: { width: 393, height: 793 },
    deviceScaleFactor: 2,
    timezoneId: 'Asia/Singapore',
    locale: 'en-SG',
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort --host 127.0.0.1`,
    cwd: '../..',
    url: `${ORIGIN}/dev/now-harness.html`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
