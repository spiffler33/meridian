# Meridian 2027 · what was built

<img src="lakeside.png" width="393" alt="Lakeside at rest. Tuesday 12 January. Project sign-off in the sky, 20 min, due by 17:00. Five lights on the water. 16:00 Gym, in 1h 45m, in the cream control. A microphone below it.">

The real production build, in WebKit, at an iPhone's 393 × 852. Every name, time and task on this page is invented.

## Tap the control and the same scene opens

<img src="transition.gif" width="393" alt="The painting lifts, the words in the sky fade, the five lights travel up with the water, and cream paper rises from below with the same decision and three things later today. Then it folds back.">

One painting, one view, two positions. The image is never swapped or remounted: it moves. Open is 425 ms and close 375 ms, with the easing and the drag thresholds from DESIGN.md. Fitted from the frames Chromium actually drew: 429 ms and 376 ms.

**How that was filmed.** These are the app's own frames from the production build, photographed every 20 ms of the page's clock and played back at that rate. It shows the true path and timing of the motion. It does not show a phone's frame rate: no phone was in the room.

<img src="field-journal.png" width="393" alt="The Field Journal open: the date, Project sign-off with its check, 20 min due by 17:00, then Later today: 16:00 Gym in 1h 45m, 17:30 Team call, 19:00 Home, and the dock.">

## One minute with it

<img src="walkthrough.gif" width="393" alt="Open the journal, check the sign-off, the sky says Open until 16:00, fold, reopen from the truck, undo, and the sign-off is back.">

1. **One direction, one next anchor.** The sky holds the one thing that matters now. The water holds the next scheduled thing. They are allowed to differ.
2. **Tap the control.** The same decision, and the next three anchors, on paper.
3. **Check it once.** "Open until 16:00". Fold, reopen from the truck, Undo: the item is back, exactly once. The gym was a plan on a calendar and nothing has turned it into something that happened.
4. **Say something.** The microphone opens a note. Type or speak, save, and accept a change if one is offered. Nothing is done to your day because of words in a note: the offers come from what is on screen, and each one is yours to tap.

A real-time recording of the same build, so it drops frames where the machine was busy. The film above is the one to judge the motion by.

## The first morning of the year

<img src="new-year-morning.jpg" width="393" alt="Friday 1 January. Time together, Winter break. Five quiet lights. The control says Today.">

A break is a context you set, with a last day. While it holds, no work agenda and no list of resolutions. If something real is due inside it, that comes through, takes its twenty minutes, and the break returns.

## After ten days away

<img src="ten-days-away.jpg" width="393" alt="Friday 22 January after ten silent days. A calm direction, five lights at rest, nothing red, nothing to catch up on.">

Nothing to reconstruct. No streak, no count of missed days, no backlog, no reset. A light with nothing behind it says "nothing recorded yet", which is not the same as nothing done. Something you gave a real due time is still owed and says so in one line; a day you merely hoped for and missed says nothing at all.

## The rest of it

| | |
|---|---|
| <img src="light-detail.jpg" width="190" alt="A light opened: Build, this week, needs attention, why, seven days, sources."> | **Tap a light.** What it is going by, the last seven days (28 one tap further), where each fact came from, and where to correct it. No score. |
| <img src="direction.png" width="190" alt="Direction: this week, why now, the five areas, contexts."> | **Direction.** What enough means for each area, contexts that can overlap, an optional work morning, this year, and why Meridian is pointing where it is. |
| <img src="commitment.jpg" width="190" alt="The commitment sheet on a Tower item: due, at, takes in minutes, areas."> | **A commitment is recorded, not guessed.** In Tower an item asks `when?`. A time, the minutes, the areas. That is what lets it take the sky. |
| <img src="pulse-saved.jpg" width="190" alt="A saved note with offers: mark Project sign-off done, and five area chips."> | **Pulse.** Saved on the device first, with the minute it was said. What it offers afterwards is yours to accept. |
| <img src="earlier-undo.jpg" width="190" alt="A second commitment in the sky, with a quiet Undo for the first under it."> | **Undo stays.** When the next thing takes the check, the undo for the last one is still there. |
| <img src="lakeside-installed-393x793.jpg" width="190" alt="Lakeside at the installed app's 393 by 793."> | **Installed.** An app on the home screen gets 393 × 793. The scene is composed for that as well. |

More pictures: [Direction, section by section](direction/) and [the scene beside the approved specimen](compare/), with [the measurements](compare/measurements.txt). At rest and open, in both engines, at 393 × 852 and 393 × 793, every compared element sits within 0.03 px of the specimen in DESIGN.md. Two boxes are narrower on purpose, the headline and its caption on paper, so the words stay clear of the check.

## Open it yourself

- **This page:** `https://github.com/spiffler33/meridian/blob/meridian-2027/docs/meridian-2027/review/REPORT.md`
- **The branch:** `https://github.com/spiffler33/meridian/tree/meridian-2027` · **everything that changed:** `https://github.com/spiffler33/meridian/compare/main...meridian-2027`
- **On a laptop:**

  ```sh
  git fetch origin && git switch meridian-2027
  npm ci && npm run build && npm run preview
  ```

  then open `http://localhost:4173` and narrow the window to a phone's width. A fresh browser shows the honest blank frame: today's date, "Today", five lights with nothing recorded. To see a full day, import the fictional profile at `docs/meridian-2027/examples/settings.example.json` in Direction, add an item in Tower and tap `when?`.
- **There is no preview link.** None was authorised, and ACCEPTANCE.md rules out public hosting or an unapproved deployment for one. `main` and the live site are untouched.
- **A phone on your Wi-Fi** can load the laptop's preview with `npm run preview -- --host`, but only as a picture of itself: phones give offline storage, installation and the microphone to `https` pages only.

## What was run

Commit tested: `2b0d530` on `meridian-2027`. Node 22.24.0, in a Linux container, with nothing else running. Every gate below was run on that commit, in this order, by the lead. The commits after it add this report and nothing else.

| Gate | Result |
|---|---|
| `shasum -a 256 -c docs/meridian-2027/ASSETS.sha256` before and after the build | 4 of 4 OK, both times |
| `npm ci` | clean |
| `npm test -- --run` | 91 files, 1,924 tests, all passing |
| `npx tsc -b` (app, node, browser tests, worker) | clean |
| `npm run lint` | clean |
| `npm run build` | clean |
| `npm run assets:check` | the emitted painting and three fonts are the locked bytes, referenced by the CSS and precached |
| `npm run e2e` — Chromium and WebKit against the production build | 469 passed, 1 failed, 16 skipped, in 17 minutes. The failure is not the product: WebKit reported its own "internal error" while the test harness was opening a blank page, before the test had begun. That file was then run eleven more times: nine clean, two with the same error, on a different test each time. The independent run of this suite an hour earlier, on the same source but for two small fixes, was 470 passed and none failed. The 16 skipped are WebKit only: voice, real touches and iPhone insets, which it cannot simulate here |
| The scene's own suites — motion, touch, layout at sixteen sizes, access | 128 passed, 7 skipped, and 1 that passed on its second try: a touch-drag timing test in Chromium. The skipped are WebKit touch tests |
| `git diff --check` · `grep -rn localStorage src/` | clean · 0 |

Before any change, at `91771e8`: 716 unit tests, all passing. None of them was deleted. One expectation changed with the behaviour it describes: a plain launch now lands on Now, where it used to land on Tower.

**The browser pass** was written and run by a separate worker who saw the product only from outside: [QA.md](QA.md). What it covers, in tests passed:

| | Chromium | WebKit |
|---|---|---|
| The walkthrough, steps 1 to 4 | 25 | 25 |
| Motion and gestures | 20 | 17 |
| Screens at eight sizes, 375 to 1280 wide | 31 | 28 |
| A Tower item to the sky and back | 14 | 14 |
| The regression table in ACCEPTANCE.md | 29 | 29 |
| Offline, a new build arriving, sync and restore | 24 | 24 |
| The painting, the fonts and first paint | 13 | 13 |
| Privacy: nothing leaves without a token | 7 | 7 |
| The exchange, by hand | 10 | 10 |
| Voice, with a fake microphone | 10 | not possible |

It found eighteen defects over the night. Sixteen are fixed and kept as regression tests, among them one that lost data: a sentence sent while an update was waiting could vanish, because the page reloaded onto the new build before the write had landed. The reload now waits until nothing is being written and nothing is in hand.

## The painting and the fonts

| File | Source hash | In the build | Served | Served offline |
|---|---|---|---|---|
| `lake.webp` | matches | same bytes, referenced, precached | same bytes, both engines | same bytes, both engines |
| DM Sans 400 · DM Sans 700 · Fraunces 400 | match | same bytes, referenced, precached | same bytes, both engines | same bytes, both engines |

The painting is imported from `src/assets/lakeside/lake.webp` and used as it is in both positions and in the paint that shows before the app has started. Nothing was regenerated, recoloured, cropped, re-encoded or replaced. The only things laid over it are the ones in DESIGN.md.

## What is real, what is stood in for, and what nobody has checked

**Real and exercised in two browser engines, on the production build**

- Now from the app's own state: the clock, Tower, Pulse, habits, the calendar mirror, contexts, goals. One projection feeds both positions, and it is recomputed, never stored.
- The five lights, each explainable. Missing is unknown and unknown is not zero. A calendar entry is a plan before, during and after its time.
- Completing from the sky with the item's own action, once, with undo; a double tap, a reload and a failed sync do not repeat it.
- Direction, the commitment sheet, the settings file (preview, apply to this device or the journal, undo), contexts that overlap.
- Capture: typed, with offers; saved offline and uploaded once later; a recording kept on the device when it cannot be turned into words.
- Offline open from the installed service worker; backup state that says what is true.
- Layers in history: Back closes the top thing, a reload keeps your place, Escape works everywhere.

**Stood in for**

- **GitHub.** Every browser test talks to a local stand-in. No test read or wrote your data repositories, and no real token was used anywhere.
- **The microphone and speech.** Recording was exercised in Chromium with a fake audio device. No real voice has been heard by this build. Turning speech into words uses only what the browser itself offers, is off until you turn it on in Settings, and says plainly that the browser may send audio to its maker. No paid transcription was added and no runtime AI call was made tonight.
- **The assistant.** The exchange is a contract, tested against made-up counterparts. You paste a list in; you share or copy a summary out. No message has gone to or come from a real assistant, and nothing was assumed about a ChatGPT connector.
- **The share sheet and the clipboard** were stubbed.

**Not checked by anyone**

- A physical iPhone. Installed, standalone mode on iOS. Safari's real status bar and safe areas.
- VoiceOver, and any real screen reader. Names, roles, focus order and reduced motion were tested in automation only.
- A real microphone, real dictation, real speech recognition.
- Your real calendar's names and shapes. Your real journal.
- The Cloudflare relay. It is a disabled proof: never deployed, never run, imported by nothing in the app.

## Known limits

**The phone itself.** Everything above was seen in desktop builds of Chromium and WebKit at a phone's size. How the drag feels under a thumb, whether the motion is smooth in Safari, the on-screen keyboard over a sheet, the status bar and the home indicator: unknown until it is on your iPhone. That is the largest risk in this work.

**The scene**

- A phone held sideways works, but its launch changes visibly: the paint that shows before the app starts is composed for portrait.
- Type was tested at normal size and at 1.3. Nothing yet ties the scene's scale to the text size set in iOS. At 1.3 with long words, short screens show fewer than three rows before scrolling.
- 320 px wide was never tried; 360 is the narrowest tested. A laptop gets the phone's portrait, centred, and no wider layout.
- Contrast of words over the painting was not measured. On short screens with the journal open, the mark sits over foliage and reads weakly.
- On a journal page long enough to scroll, a closing drag needs 10 px before it takes hold rather than DESIGN.md's 6, so a scroll is not mistaken for a close.

**The logic**

- A clash is noticed between two things, not among three that only fail as a set.
- A window that runs past midnight covers nothing.
- A limit ("at most…") is shown as your sentence and is never counted against you. A goal with no number is never counted at all. Both on purpose.
- With no calendar connected, a goal or a leaning context does not change the headline, and the screen does not yet say that the missing calendar is why.
- The calendar mirror carries no "cancelled" flag, so a cancelled entry cannot be told from a live one.

**Capture**

- Correcting a note gives it a new identity, so an area you gave the original does not follow it.
- After a reload with the capture sheet open, a saved note offers no chips.
- A crash can lose about the last second of a recording, and a recording under a second can be lost whole.
- The record button is offered only while the field is empty.

**Older than tonight, unchanged**

- Tower's ordering still does its day arithmetic from midnight UTC, so before 08:00 in Singapore an item expected today can sort as "soon" rather than "today". The label beside it was fixed tonight; the ordering was left alone.
- The four sync limits in `CLAUDE.md` (clock skew, a 1 MB month, row-granular merges, two tabs).
- Two timing tests in `src/lib/entities.test.ts` assert a 100 ms budget and fail on a busy machine. Both passed in the final run, on a quiet machine.

**Open, from the browser pass.** All low. Detail in [QA.md](QA.md).

- Leaving the app during a backup can replace the true failure reason with "no connection" until the next backup. Seen in WebKit, not on every run.
- Two open tabs can write the same line to the journal twice. It is shown once, and it is there for good.
- One sync test failed once in Chromium with no cause found, and has passed every time since.
- The date on the lake measures 4.25:1 against the sky, a little under the 4.5 asked of small text. It is the approved colour.
- One occasion that sits on two calendars under two ids shows as two rows.
- A flick is judged on its last movement, as in the design's own code. One that slows at the end may not open the journal.

## New dependencies

Development only. The app still ships React and nothing else.

- `@playwright/test` — browser tests against the production build.
- `lucide` — the source the 39 vendored icons were copied from (ISC, notice in `public/licenses/`). Not in the bundle.

The bundle grew from 411 kB to 660 kB of script (205 kB gzipped) and the offline cache from 443 KiB to 1,126 KiB, most of that the painting and three fonts.

## Going back

- Nothing is merged. `main`, the deploy workflow, DNS and the live site are as they were. To drop all of this, delete the branch.
- Your data is safe in both directions. Every new record is one of six additive kinds in the same journal, and the current live build folds them into buckets it never reads. Nothing existing was rewritten, renamed or compacted.
- A device can go back too. The local database the current build uses is untouched: still version 3, the same five stores. What capture keeps lives in a database of its own, which the current build never opens. Checked two ways: an automated test runs the journal code from `91771e8` over a journal this build has written to and gets the same state for all twelve original kinds, with no warnings; and by hand in Chromium, on one profile and one address, this build, then the build at `91771e8`, then this build again, with the notes and a kept recording all surviving.
- A settings import kept "on this device only" writes nothing to the journal, and can be undone from the same screen.

## What needs you

1. **Look at it** here and on a laptop. Then decide whether it goes to `main`, which is what deploys it.
2. **Your own profile.** It is not in this repository and never should be. It was sent to you privately as a file. Direction → Settings file → Import settings → "This device only".
3. **Your calendars.** The file cannot name them, because nobody here has seen them. Settings shows their names; say which area each belongs to.
4. **The microphone.** Allow it when asked. If you want speech turned into words by the browser, turn that on in Settings and read what it says first.
5. **The assistant.** `docs/meridian-2027/EXCHANGE.md` has the format an assistant must answer in. Until one does, the two buttons in Direction are a careful way to copy and paste.

## After the review: 1 January 2027

Everything above describes the branch as it was reviewed. Three things happened after, on the owner's instruction, and each makes a line above out of date.

**It went live.** `meridian-2027` was merged to `main` as one commit (`39eca4d`) and deployed. Checked on the live site afterwards: the script it serves is byte-for-byte the one that was tested, the painting and the three fonts match `ASSETS.sha256`, and the live service worker precaches all four. So "Nothing is merged" under *Going back* is no longer true; going back is now reverting that one commit, and the rest of that section stands.

**A crashed view offers its own way out.** Now and Direction draw their own frame with no rail around them, and Now is what a plain launch opens. The error boundary's fallback offered only "reload" there, so a crash in the home view on real data would have been a phone with no way to any other view. The fallback now links to every other view, as addresses the router already answers.

**A recording can be sent for its words.** "No paid transcription was added" was true of the review night and is not true now. Settings → Voice has a third choice beside the two that were there: OpenAI's `gpt-transcribe`, with the owner's own API key, kept in the device's `meta` store and never journalled. The page's `connect-src` gained `https://api.openai.com` for it, and CLAUDE.md's fences were changed to say so.

- It is off until switched on, and cannot be switched on without a key.
- A recording is sent once: when the owner stops it with the sheet still open, or taps "turn into words" on one that is waiting. Never on a timer, on opening the app, on a sync, for a recording that ended by itself, or after turning to the keyboard.
- Nothing is tried again by itself. The one exception costs nothing: a file the service refused as sound was not charged for, and is offered once more as 16 kHz mono WAV, decoded by the browser.
- What comes back is a draft beside its recording, labelled "Heard by OpenAI". It is a note only when the owner saves it, and the recording is never removed for having been sent.
- A failure says which kind it was — no connection, key refused, no credit, busy, failed — and keeps the recording. No words are made up.

What was run on it: 2,042 unit tests in 95 files, which count `fetch` because a request is what is charged for; type-check, lint and build; and in the browser suite, the full suite in Chromium and WebKit — 479 passed, 27 skipped, 2 failed. Both failures were the one test that pins the page's policy to the baseline's, once in each engine: that test doing its job on a policy that had changed on purpose. It now allows exactly the one added host and nothing else, and passes with the thirteen beside it. The scene suite: 129 passed, 7 skipped. The new browser spec is Chromium only (it needs a fake microphone): Chromium's own recorder, the real request through the production policy, and a local stand-in answering as the service. It includes the WAV path, with Chromium decoding its own recording.

**Not checked by anyone, in addition to the list above**

- The real service. No test has ever sent it a request, and none may: whether it accepts what an iPhone records, how well it hears, and what it costs are all unknown from here.
- A real key and a real account: the key check, the out-of-credit answer and the refused-key answer were each exercised against a stand-in only.
- Safari's recorder and decoder. The WAV fallback was run in Chromium; WebKit in this harness has no microphone to record with.
