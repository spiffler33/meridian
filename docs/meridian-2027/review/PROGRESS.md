# Meridian 2027 · implementation progress

A working log, so the build can be picked up cleanly after an interruption.
`REPORT.md` beside this file is the review; this is the lab notebook.

Synthetic data only. No personal details belong in this file.

## Where things stand

| Stage | State |
|---|---|
| Baseline at `91771e8` — 716 tests, tsc, lint, build, asset hashes | clean, recorded below |
| Foundation: routes, layers, Lakeside tokens, locked assets in the build | done |
| Lakeside + Field Journal scene | in progress |
| Direction logic (projection, contexts, evidence, lights) | in progress |
| Voice-first Pulse | in progress |
| Persistence, config import, exchange, Worker proof | in progress |
| Browser QA harness | in progress |
| Integration: real state into Now, Direction screen | pending |
| Review folder: REPORT, screenshots, motion recording | pending |

## Baseline (before any change)

- `sha256sum -c docs/meridian-2027/ASSETS.sha256` — 4/4 OK
- `npm ci` — ok, Node 22.24.0
- `npm test -- --run` — 33 files, 716 tests, all passing
- `npx tsc -b` — clean · `npm run lint` — clean · `npm run build` — clean
- `grep -rn "localStorage" src/` — 0

## Decisions taken (and why)

- **Plain launch lands on Now.** `#view=tower` and every other explicit route
  still name the view they always named. `0` returns to Now.
- **The journal is a layer, not a route.** `history.state` records what is open
  (`src/lib/layers.ts`): one history entry per open, Back closes the top thing,
  a reload keeps the owner's place.
- **Lakeside is the default palette; Now is always daylight.** A device that
  deliberately chose `night` or `day` keeps it for the older views. A stored
  `system` was never evidence of a choice, so it takes the new default.
- **Six additive entities**, no change to the event envelope or the fold:
  `directionPrefs`, `goal`, `context`, `areaLink`, `areaReport`, `exchange`
  (`src/lib/directionRows.ts`). A commitment's due time and estimate live on
  its `areaLink`; Tower's own shape is untouched.
- **Icons are vendored**, not depended on: 39 Lucide glyphs (ISC) in
  `src/components/lake/icons.tsx`. The app still ships React and nothing else.
- **The coder is untouched.** `CODER_REV`, the model, the prompt and the
  billing guards are exactly as they were.

## New dev dependencies

- `@playwright/test` — browser tests against the production build (`npm run e2e`)
- `lucide` — only to render the DESIGN.md reference locally and as the source
  the vendored icons were copied from; not in the app bundle

## Restart point

If this is being resumed: `git log --oneline origin/meridian-2027` shows the
last pushed checkpoint. Run the gates in ACCEPTANCE.md ("Automated gates"),
then continue from the first row above that is not `done`.
