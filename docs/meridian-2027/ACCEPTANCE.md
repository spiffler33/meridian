# Meridian 2027 · Review protocol

[Plan](PLAN.md) · [Design reference](DESIGN.md) · [Required asset hashes](ASSETS.sha256)

Use synthetic fixtures, an injected clock and a clean disposable browser profile. Run the existing suite before changes and again on the integrated result. Record what actually ran. A unit test, a WebKit simulation and a physical iPhone test are different evidence. Label each honestly.

## Morning walkthrough

The first four checks should fit inside a minute. Show this flow as a brief, silent screen recording or an animated GIF made from the integrated app. A screen recording made from the design specimen fails this check.

1. **Friday 1 January 2027, 08:15 Asia/Singapore.** With a fictional break active through Monday and no immediate obligation, open to the bright lake, correct local day and a low-pressure direction such as “Time together”. No first-run form, routine work agenda, unread badge, midnight achievement or catch-up. Without these fixtures, a real blank profile must show the honest neutral frame. A real owner with a verified commitment must still see it.
2. **Tuesday 12 January 2027, 14:15 Asia/Singapore.** Switch the test clock and fixture outside production UI. A project sign-off due 17:00 has an explicitly recorded 20-minute estimate. Calendar has Gym 16:00, Team call 17:30 and Home 19:00. See “Project sign-off” in the sky and “16:00 Gym · in 1h 45m” on the water. Tap the pill. The original sky lifts, lights remain, the same decision and three anchors are visible. No route flash.
3. **Complete once.** Check the sign-off using the real source action. With no other pressure, see “Open until 16:00”. Collapse, reopen via the truck, then undo. The same item reappears exactly once. No calendar entry has become a fact of attendance. Double taps, reload and failed sync do not duplicate the command. A real retry remains available.
4. **Capture once.** Record a short synthetic note and approve a relevant proposed change, or use text when speech is unavailable. Reopen offline. The note and accepted change are present exactly once, with correct local time and honest backup state. Confirm an unavailable provider did not stop the user from finishing.

## Automated gates

Use the repository's lockfile and Node 22 as used by CI. Run from the repo root. Capture test counts, warnings, exit codes and added regressions. Use local project tools only. If a command cannot run, capture why, try available safe alternatives and continue independently.

```sh
shasum -a 256 -c docs/meridian-2027/ASSETS.sha256
npm ci
npm test -- --run
npx tsc -b
npm run lint
npm run build
shasum -a 256 -c docs/meridian-2027/ASSETS.sha256
git diff --check
git status --short
```

The equivalent on Linux is `sha256sum -c docs/meridian-2027/ASSETS.sha256`. Run `grep -rn "localStorage" src/` and require zero matches. Inspect the branch diff against the handoff commit for secrets, generated bundles, screenshots with real data, stray provider calls, CNAME, deployment workflow, CSP and storage regressions.

### Artwork is a release gate

- The source is [lake.webp](../../src/assets/lakeside/lake.webp), 852 × 1846, 356,676 bytes. SHA-256 is `65848cf37d7531bf7e60e1a5924608e77a6c4cc027ddf8832b7e460197240130`. The three WOFF files are equally locked. Use those bytes. Never regenerate a baseline to excuse changed art.
- Add an automated check of the real build output. Find the emitted WebP and fonts by content, inspect the resources the production preview actually loads, and compare their decoded HTTP response bodies to the locked byte hashes. Verify the same resources load through the installed service worker while offline. Check the CSS actually uses them. A matching unused file does not pass.
- At 393 × 852, compare the app's content rectangle with the reference from DESIGN.md at rest and at full expansion. Use identical text and time. Exclude simulated phone hardware. Compare landmarks at the shoreline, truck, cabin and tree line. Inspect side-by-side and with a translucent overlay during QA. Do not bake that overlay into the product. Preserve colour, scale, fade masks, exact aspect ratio, framing and final 17.86% pan. There should be one mounted backdrop across both states, no replacement or zoom. The pin stems must still point to the correct landmarks. Confirm the five water reflections, their colour order and labels. Inspect an intermediate frame for a paper/scene gap.
- Test tap, drag, reverse and click after drag in a real browser. Confirm the journal settles fully in either direction. Measure elapsed duration and inspect a performance trace for forced layout, long tasks, extra image decodes, flashes, oscillation or duplicate navigation. Respect reduced motion. Fix issues and recapture.

## Required regression scenarios

| Area | Exercise | Expected result |
|---|---|---|
| Returning | Skip 2 days, then 10. Create a single note today. | No debt, reset or invented zero. Previous truth remains. Today works immediately. |
| Day change | 23:59 on 31 December to 00:01 on 1 January with the tab asleep and then visible. Repeat with a timezone change. | Correct date, calendar and year without reloading. No pressure from old routines. |
| Work | Protected morning incomplete, then covered early, then after cutoff with a scheduled late call. | Brief useful direction, release when covered, later call retained. No daily checklist. |
| Context | A break through Monday, release inside it and a separate evening study preference. End one, undo, edit end, then advance to Tuesday. | Only the relevant window changes. The urgent exception is brief. Routine returns when appropriate. No mutually exclusive season setting. |
| Scope | Two simultaneous commitments conflict. Vague unconfirmed phrase arrives. | Short choice for the actual conflict. No silent prioritisation, schedule edits or inference from words. |
| Evidence | Same event observed in two places, future exercise, one family walk in two areas, sparse days, partial food totals and a correction. | No duplicate time, no completed future event, multi-area credit, missing days stay unknown, corrected total and estimate provenance survive. |
| Consent | User reports rest, an active issue or an explicit limit. | A need can surface without guilt. Silence never asserts a breach or compliance. Limits never become quotas. |
| Calendar | Current but empty, stale, missing, all-day, ongoing, cancelled, overlapping, new day, past and duplicate entries. | No lying about availability. No negative timers. Stable ordering, honest freshness, Today remains operable. |
| Pulse | Allow, deny, dismiss, error, interrupted mic, empty clip, retry, crash after enqueue, offline capture, failed enrichment, delayed response after edit and duplicate submit. | Release tracks, preserve pending work, text access, no invented transcript, single final fact, no loss or surprise calls. |
| Capture billing | No keys, invalid response, pending revision, repeated open, late response and a prior coding revision. | No retries that multiply cost, historical sweep, unprompted backfill, fabricated observations or API dependency for first paint. |
| Sync | Cold multi-month restore, warm pull, simultaneous tabs, queued change followed by close, 409 conflict, failed push, reconnect, delete then replay. | No lost entries, double actions or resurrection from stale data. Visible pending/retry state. Existing fold, ordering and backup tests pass. |
| Privacy | Fresh origin, test profile, imported preferences, invalid schema, unknown fields, cancel, undo and export preview. | No production writes or data pollution. No secrets in assets, response errors, bundle, logs or export. No executable imported instructions. |
| Navigation | Old links including Read citations, keyboard shortcuts in and out of fields, Tower, Settings, Habits, week lens, Year, backup failure, native Back and Escape. | Prior tools and text entry still work. Return to the original position. No dead control or history loop. |
| Exchange | Same ID retransmitted, stale correction, cancellation replay, expired input, echo, rejected auth, offline Worker and no share target. | Explicit approval, idempotence, narrow payload, honest copy fallback and an unaffected app. Keep optional integrations labelled by test level. |

## Device pass

- Test a 393 × 852 portrait first, then 375 × 667, 390 × 844 and 430 × 932, a short landscape and a laptop. Include browser chrome, standalone safe areas, large text, keyboard display and slow font or image loading. Confirm no clipped headline, hidden tap target or home-bar collision. Preserve touch target size, zoom, focus rings and accessibility labels.
- Exercise pointer cancellation, quick flick, very short drag, reversal mid-flight, horizontal intent, reduced motion, keyboard-only navigation, screen reader order, top sheet dismissal, long agenda scroll and two successive open/close cycles. No hidden focus, duplicate announcements, accidental check or stranded pointer state.
- Use a production build on a separate local origin. First install online, reload offline with the browser cache disabled where practical, then test a service-worker update with a pending outbox. Ensure no dark startup flash, global spinner, stale artwork or dependency on live API access. Do not claim that an uncached first-ever visit can work offline.
- Prefer WebKit plus Chromium automation. State precisely when iOS standalone, VoiceOver, real microphone or device hardware is still untested. No public hosting, tunnelling, production keys, private inputs or unapproved deployment for a preview.

## Leave this on the branch

Use `docs/meridian-2027/review/`. Push early enough that a partial result is useful even under a session limit.

1. **REPORT.md** starts with an embedded, phone-width, synthetic screenshot of the real build. Follow with the open journal and a short silent GIF or a link to a small local motion recording. Provide a direct review link, local start commands and, only if an existing authorised private preview is available, a verified URL. Never manufacture a URL. If capture is blocked, state the exact reason and leave reproducible steps.
2. Give a 60-second walkthrough, the tested code SHA, final verification table, asset hash results, what is live locally, what is simulated or unverified, remaining decisions, new dependencies and any private setup needed. Keep all personal details in the owner's session. Link to the actual evidence. The final chat response should report the remote tip including the report commit.
3. State a safe rollback path using the old routes and a code revert after review. Preserve data and pending writes. Keep progress and a precise restart point when incomplete. Report the impact of any failed checks. No claims of release, backup, approval, live integration or iPhone testing without proof.
