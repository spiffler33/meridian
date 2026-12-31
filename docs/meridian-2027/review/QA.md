# Meridian 2027 · Browser QA

Black-box checks of the **production build** in Chromium and WebKit (Playwright 1.63).
All data is invented. "WebKit" here is a Linux build of the engine, not Safari and not an iPhone.

## Totals

| Run | Commit | Result |
|---|---|---|
| `npm run e2e`, whole suite, both engines | `0cead0d` (app source of `a97148d`) | 20 files, 243 tests, 486 runs: **470 passed, 0 failed, 16 skipped**, 17.8 min |
| Targeted, after Q8 and Q10 were fixed: those two, Q6, assets, offline | `5ccb342` (app source of `b92e0af`) | **28 of 28** as expected |

- Six of the 470 are *expected failures*: Q6, Q8 and Q10 as they stood, once per engine. Q8 and Q10 have since been fixed, checked only by the targeted run.
- The 16 skipped are all WebKit: ten voice, three with touches, three with iPhone insets. It cannot simulate those.
- An earlier full run on the same app source (`6d5b2d5`) had 7 failures: four were faults in the tests, now corrected; two were WebKit's own "internal error"; one is unexplained (below).

## Artwork, as delivered

Hashed in the page and compared with `ASSETS.sha256`: the painting and all three fonts.

| | Chromium | WebKit |
|---|---|---|
| Served by the production preview | yes, 4 of 4 match | yes, 4 of 4 match |
| Served by the service worker, server stopped | yes, 4 of 4 match | yes, 4 of 4 match |

## Matrix

C = Chromium, W = WebKit. Numbers are tests passed. 393x852 unless a size is given.

| Area | C | W | File |
|---|---|---|---|
| Walkthrough 1 to 3 | 11 | 11 | walkthrough |
| Walkthrough 4, typed | 14 | 14 | capture |
| Voice, fake microphone | 10 | not run | voice |
| Motion and gestures | 20 | 17 | motion |
| Screens (sizes below) | 31 | 28 | devices |
| Tower item to the sky and back | 14 | 14 | commitment |
| Regression table | 29 | 29 | scenarios |
| Exchange by hand | 10 | 10 | exchange |
| Privacy | 7 | 7 | privacy |
| Routes, Back, shell | 24 | 24 | routes, shell |
| Sync and restore | 11 | 11 | sync |
| Offline, new build | 13 | 13 | offline, reload |
| Artwork, first paint | 13 | 13 | assets, firstpaint |
| Previous build reads the journal | 1 | 1 | previousbuild |
| Fixed findings | 23 | 23 | regressions |
| The harness itself | 9 | 9 | seed |

**Sizes:** 393x852, 393x793, 375x667, 393x659, 390x844, 430x932, 852x393, 1280x800. At each: the lake, the journal, sheets, capture and Direction, looked over for controls under about 44 px, covered or out of reach, and words cut off, overprinted or under 11 px.

## Regression table

| Row | Result | Not run in a browser |
|---|---|---|
| Returning, 2 and 10 days | pass | |
| Day change | pass: New Year asleep and awake; opened in three zone set-ups | zone changing while the app is open |
| Work | pass: open, part covered, covered, past cutoff, weekend | |
| Context | pass: exception, end, undo, new last day, Tuesday | |
| Scope | pass: choice survives a reload; vague phrase changes nothing | |
| Evidence | pass: two areas, one hour in two places, past plan, partial meal, correction | |
| Consent | pass: a need, rest, a limit | |
| Calendar | pass: nine states | cancelled entries |
| Pulse | pass typed (C, W); voice C only | full storage; the ten-recording limit |
| Capture billing | pass: refusal asked once, late answer after an edit | invalid answer; prior coding revision |
| Sync | pass, except Q6 | |
| Privacy | pass: nothing leaves without a token; no secret in an export | invalid or unknown import fields |
| Navigation | pass | |
| Exchange | pass: repeat, cancel, replay, unreadable, no share target | expired, stale correction, relay |

"Not run" may still be covered by unit tests; that is not claimed here.

**Previous build.** The journal code of `91771e8` folds a journal this build has written to. Its original twelve entities come out byte for byte the same, with no new warnings. This does not cover opening the old app on a device this one has used; the capture engineer tried that by hand, in Chromium only.

## Open

| | Severity | What |
|---|---|---|
| Q2 | low | Leaving during a backup can replace the true failure reason with "no connection". Corrects itself at the next backup. Seen in WebKit, not on every run |
| Q6 | low | Two open tabs can write the same line to the journal twice. Shown once, but there for good |
| Tower sort | low | Its order counts days from UTC midnight, so it can be off before 08:00 in Singapore. Read in the code, no browser test |
| Sync row | unknown | "Something deleted does not come back" failed once in Chromium: the second journal file had not arrived in 10 s. Then passed 5 of 5 in each engine, and in the last full run. **No cause found** |
| WebKit | environment | "Internal error" on opening a page, twice in one run, never in the next |

Worth knowing:

- The date on the lake measures 4.25:1, a little under the 4.5 asked of small text. It is the approved colour. The supporting line is about 4.2 on the two shortest screens.
- One occasion on two calendars under two ids shows as two rows.
- At launch the lake can shift by up to half a pixel at 393x793. A launch held sideways changes visibly.
- A flick is judged on its last movement only, as in the design's own code. One that slows at the end may not open the journal.
- "Larger text" has no control, and was not tested.

## Stood in for, or unverified

- **No iPhone.** Not tested: installed app, notch and home bar (Chromium's stand-in only), on-screen keyboard, dictation, iOS storage eviction.
- **No VoiceOver.** Controls are found by role and name, which is not the same as listening.
- **No real microphone, call or headset.** Chromium recorded a fake device; the recogniser was a stand-in.
- **GitHub and the language service are stand-ins** on this machine. No request reached a real one.
- **The share sheet is a stand-in**, and no assistant has been contacted.
- **Not done here:** a performance trace, and the overlay against the design specimen.

## Run it

`npm run e2e` builds and runs everything. One file: `npx playwright test e2e/sync.spec.ts --project=webkit`.
Browsers are given no way onto the network (`e2e/support/wire.ts`): once the service worker is in control, WebKit ignores Playwright's own request blocking.
