# Meridian 2027 · implementation progress

A working log, so the build can be picked up cleanly after an interruption.
`REPORT.md` beside this file is the review; this is the lab notebook.

Synthetic data only. No personal details belong in this file.

## Where things stand

Finished. `REPORT.md` beside this file is the review; `QA.md` is the browser pass in detail.

| Stage | State |
|---|---|
| Baseline at `91771e8` — 716 tests, tsc, lint, build, asset hashes | clean, recorded below |
| Foundation: routes, layers, Lakeside tokens, locked assets in the build | done |
| Lakeside + Field Journal scene, gestures, sheets, the earlier undo | done |
| Direction logic (projection, contexts, evidence, lights) | done |
| Voice-first Pulse (typed, kept recordings, opt-in browser recogniser) | done |
| Persistence, settings import, exchange, disabled Worker proof | done |
| Direction screen, ten sections, live gateway | done |
| Assistant exchange wired by hand into Direction | done |
| A commitment recorded on a Tower item (`when?`) | done |
| Browser QA, both engines, production build | done — see `QA.md` |
| Review folder: REPORT, screenshots, motion recording | done |
| Final gates on a quiet machine | done — recorded in `REPORT.md` |

## What review found, and what was done about it

Found by the independent browser pass against the production build, in two engines:

| | What | State |
|---|---|---|
| Q1 | Back from an address the owner arrived on was a trap | fixed, regression test |
| Q3 | The day did not roll over at midnight while the app was open | fixed, regression test |
| Q7 | Arrow keys stepped a date that was not on screen | fixed |
| Q9 | The page reloaded onto a new build seconds after launch, whatever was in hand | fixed: the reload waits for quiet |
| Q12 | A Tower row doubled after a completion from Now | fixed, regression test |
| Q13 | A natural double tap completed and then undid | fixed: 700 ms settle |
| Q14 | "now" in the last minute before something starts | fixed: time left rounds up |
| Q15 | **Data loss**: a sentence sent while an update was waiting could vanish | fixed: no reload while any write is queued or a field is mid-save |
| Q16 | Sheets drawn at twice the size on a phone held sideways | fixed |
| Q17 | Forward could start a recording nobody asked for | fixed at the root: only the owner's own tap starts the recorder |
| Q18 | A note given an area did not move its light until the next minute | fixed: the clock is read when the projection is built |
| Q4 | Tower said "tomorrow" for today until 08:00 in Singapore (older than tonight) | fixed |
| Q8 | A letter typed in a drop-down changed the view (older than tonight) | fixed |
| Q10 | The installed worker answered a licence's address with the app | fixed |

Found by the lead while integrating:

- Nothing in the app let the owner record a due time on one of his own items, so the sky could only ever hold a
  fixture's commitment. Tower now asks `when?`.
- Tower's hoped-for day (`expects_by`) came back after an absence as something that "was due" and raised a light.
  It is now carried only while that day is today or ahead.
- The undo for one completion vanished when the next priority took the check. It stays, as a quiet line.
- The main database's version had been raised for capture, which would have made a deploy impossible to roll back
  on a device. Capture's records now live in a database of their own, and `meridian` is at version 3 as before.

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
