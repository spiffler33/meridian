import type { PlaywrightTestConfig } from '@playwright/test'

import base from '../../playwright.config'

/**
 * The ten rows on a small phone and on a large one.
 *
 *   npx playwright test -c e2e/compass/playwright.sizes.config.ts
 *
 * The whole suite runs at 393 x 852. This is the same specs, the same build and
 * the same rules, and only the screen is another.
 */
const SIZES = { small: { width: 375, height: 667 }, large: { width: 430, height: 932 } }

const config: PlaywrightTestConfig = {
  ...base,
  testDir: '.',
  globalSetup: '../support/identity.ts',
  outputDir: '../../test-results',
  projects: (['chromium', 'webkit'] as const).flatMap(browserName =>
    Object.entries(SIZES).map(([name, viewport]) => ({ name: `${browserName}-${name}`, use: { browserName, viewport } }))
  ),
}

export default config
