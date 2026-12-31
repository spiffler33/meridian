import { configDefaults, defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

// Reuses the app's vite config (react plugin, base) and adds the test env.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      // `e2e/` is Playwright's: real browsers against the production build,
      // run by `npm run e2e`. Its specs must not be collected here.
      exclude: [...configDefaults.exclude, 'e2e/**'],
    },
  })
)
