# Browser tests

Real engines (Chromium and WebKit) against the **production build**, served by
`vite preview` on a local origin. See `playwright.config.ts` for why it is never
the dev server.

```bash
npx playwright install chromium webkit   # once per machine
npm run e2e                              # builds, then runs every spec
npx playwright test --project=webkit     # one engine, against an existing dist/
```

Everything here uses synthetic fixtures in a throwaway browser profile and a
clock owned by the test. Nothing opens the owner's data repository, and nothing
in `src/` knows these fixtures exist.
