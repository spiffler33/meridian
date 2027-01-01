import { defineConfig } from '@playwright/test'

import base from '../../playwright.config'

/**
 * Pictures and clips of the real build, for somebody to look at.
 *
 *   npm run build
 *   npx playwright test -c e2e/evidence/playwright.evidence.config.ts before
 *
 * Not tests: nothing here is asserted beyond what it takes to be on the right
 * screen. Separate from the suite so that a picture is taken when somebody asks
 * for one and never as a side effect of a run. Same build, same engines, same
 * wall around the network as the suite itself.
 */
export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: '**/*.evidence.ts',
  outputDir: '../.artifacts/evidence',
  globalSetup: '../support/identity.ts',
  timeout: 120_000,
})
