# Compass · Browser QA

Black-box checks of the **production build** in Chromium and WebKit (Playwright 1.63), written and run by a worker who changes no application code.
Everybody in here is invented. "WebKit" is a Linux build of the engine, not Safari and not an iPhone.

[The brief](../NEXT.md) · [The first build's QA](QA.md) · [Before pictures](compass/before/)

## Where this started

Commit `9cc68cd`: the live app (`af06ec7`) plus a file of types. Node 22.24.0. Four other workers were using the same two cores while this ran.

| Gate | Result |
|---|---|
| `npm test -- --run` | 2,042 tests in 95 files: **2,041 passed, 1 failed**. The one is a stopwatch: "commits one write against 20,000 events well inside a frame budget" took 125 ms against 100 with the machine fully loaded. Its file alone: 59 of 59, three times out of three |
| `npx tsc -b` | clean |
| `npm run lint` | clean |
| `npm run build` | clean, 18 s. 674.85 kB of script (209 kB gzipped), 13 files and 1,140 KiB precached |
| `npm run assets:check` | painting and three faces: same bytes in the build, referenced, precached |
| `sha256sum -c docs/meridian-2027/ASSETS.sha256` | 4 of 4 |
| `npx playwright test`, whole suite, both engines | 508 runs in 17.4 min: **478 passed, 27 skipped, 3 failed**. All three explained below; none is the app |
| the scene suite | 136 runs in 7.9 min: **129 passed, 7 skipped** (WebKit cannot simulate touches) |

- Two of the 478 are *expected* failures: Q6, two open tabs writing a line twice, once in each engine. Known, low, unchanged.
- The 27 skipped are WebKit: voice, real touches, iPhone insets. It cannot simulate those.
- **Two failures were WebKit's own "internal error"** on opening a blank page, before the test had begun. The first build's runs met it too, on some days and not others. The harness now tries that one step once more, for that one message, and writes down that it did.
- **One was a fault in a test** (`capture`, "two taps on what is offered"). The chip is drawn again at once after an undo, switched off until the write lands; the test read the outbox when it could see the chip and not when it could be pressed. Corrected, and it still checks the same thing.

- Two more races in old tests turned up in WebKit once the suite ran under load: one pressed Back before the microphone had been asked for (Q17), one left the cursor in Tower's box and then expected the reload that rightly waits for it. Both tests now wait for what they mean. Neither was the app.

After the harness was rewritten the whole suite was begun again on the same build and **stopped on purpose** 243 tests into Chromium's 343, to leave the machine to others: 168 passed (nine of them expected failures: Q6, and eight for the faults below), 75 waiting for their feature, none failed unexpectedly. WebKit has not had a complete run on the final harness. That is owed on the first integrated build.

Found on the way: two checkouts on one machine share a port, and Playwright will happily test the other one's build. The suite now refuses to start unless the page being served is the page that was built here (`e2e/support/identity.ts`, proven by pointing it at another server).

## The ghosts

Every place the old Meridian shows, walked on the running app and then found in the source. To be walked again at the end, box by box.

### A second way around

- [ ] **The six-item rail** `now · tower · pulse · habits · year · read`, across the top of six screens. *`components/Layout.tsx` `RAIL`, `NavItem`.* → one dock, five places, on every screen.
- [ ] **The mark as a hidden door to Settings**, `◐` at the left of the rail. *`Layout.tsx`.* → Settings is discreet, and can be found.
- [ ] **Direction's More**: the same six again as a list. *`views/direction/More.tsx` `ROUTES`.* → gone.
- [ ] **"← today"** under the rail on a past date. *`Layout.tsx` `showTodayButton`.* → goes with the checklist.
- [ ] **The crash page's ways out** name Tower and Habits. *`components/ViewBoundary.tsx` `WAYS_OUT`.* → keep the escape, point it at the five.
- [ ] **The key list** describes the old app: "set your three most important things each day", "seven days at a glance, which held together and which fell apart". *`views/SettingsView.tsx` `SHORTCUTS`; `hooks/useKeyboardShortcuts.ts` `t` `h` `w`.* → keys go to the modern view, and say so.
- [ ] **Two typefaces, two papers.** Six screens in lower-case monospace beside three in the Lakeside hand. *`index.css`, `tailwind.config.js`.* → one visual shell.

### Tower

- [ ] **A second "Now"** that disagrees with the first. On the fictional Tuesday the lake says *Project sign-off, due 17:00*; Tower's Now says *Order lantern paper*. *`views/TowerView.tsx` `NowItem`; `utils/tower.ts` `sortByUrgency`.* → retired. One thing says what is now.
- [ ] **The queue**: two more, then `[+n more]`. *`TowerView.tsx` `QueueList`.* → a small commitments sheet from the journal.
- [ ] **The two-minute timer**, and the full screen asking "keep going?". *`components/TwoMinuteTimer.tsx`.* → gone.
- [ ] **"Day shape"**, the journal's own agenda a second time. *`components/DayShape.tsx`.* → gone from everyday use.
- [ ] **Follow Up and Someday** drawers. *`TowerView.tsx` `Drawer`.* → the waiting status and the records stay, by a route to older ones.
- [ ] **A second capture box**, "what needs doing?", fixed to the foot. *`TowerView.tsx` `CaptureInput`.* → add and edit from the journal. `when?` (due, minutes, areas, pin) has to survive the move: *`views/tower/CommitSheet.tsx`*.

### The Habits checklist

- [ ] **The page itself**, and every link that lands on it: the rail, `h`, a cell in Year, a card in Week. *`views/HabitsView.tsx`, `components/HabitGrid.tsx`; `App.tsx` `handleHabitsDateSelect`.* → a date opens a neutral sheet about that day.
- [ ] **"0/10 habits completed"**, said twice on one screen. *`HabitsView.tsx`, `HabitGrid.tsx`.* → no fraction across all habits.
- [ ] **A daily quotation**, and another set for rest days. *`components/DailyInspiration.tsx`, `data/navalQuotes.ts`, `data/restQuotes.ts`.* → gone.
- [ ] **"353 days left this year".** *`DailyInspiration.tsx`, `utils/dates.ts` `getDaysUntilEndOfYear`; also sent to the model in `services/claude.ts`.* → gone.
- [ ] **"+ rest day"**, a switch for the whole day that also bends every streak. *`HabitsView.tsx`; `AppContext.tsx` `toggleHoliday`, `getHabitStreak`.* → contexts and scheduled days off do this. Old rest days stay readable.
- [ ] **Statistics over every elapsed day**: "this year 5/12 42%". *`components/HabitStatsPopover.tsx`, `utils/habitStats.ts` `PeriodStats`.* → days done this month and a run, no denominator, no percentage.
- [ ] **"what's on your mind?"** on every date. *`components/Reflection.tsx`.* → nothing asks for a reflection. What was written is shown.
- [ ] **Packs**, with "no active packs" on a device that has none. *`components/PacksSection.tsx`.* → old packs on demand.

### Year and Week

- [ ] **"consistency"**: current streak, longest streak, perfect days, active days, a percentage, all for the whole app. *`views/YearView.tsx` `yearStats`.* → gone. Year begins with intentions by area, then months.
- [ ] **A year of cells graded by the share of all habits done**, titled "12 Jan: 0/3". *`YearView.tsx` `getHeatLevel`, `DayCell`.* → monthly history.
- [ ] **"tasks 0/1 · notes 0/7"** on the closed week, and again inside it, and "tasks 0/0, habits 0/3" on each of seven cards. *`utils/weekTotals.ts`, `views/WeekView.tsx` `DayCard`.* → no zero counters.
- [ ] **"AI insight"**, "Want better insights?", and what it sends: best and worst day, correlations, trends, streaks, days left. *`components/AiInsight.tsx`, `utils/analytics.ts`, `services/claude.ts` `generateEnhancedInsight`.* → out of the active experience.
- [ ] **Energy's five charts**, above the year itself. *`components/EnergySection.tsx`.* → detailed history, on demand.

### Direction

- [ ] **The same absence said five ways** on a fresh device: "Nothing is recorded for this moment.", "None. A context is anything that…", "Off. It keeps part of…", "No intentions written for 2027.", "backup not set up yet". *`views/direction/ThisWeek.tsx`, `Contexts.tsx`, `WorkMorning.tsx`, `ThisYear.tsx`; `components/BackupStatus.tsx`.* → an absence is not a sentence.
- [ ] **Configuration on the everyday page**: setting up the work morning, the settings file, the assistant's hand-off, when a context fades. *`WorkMorning.tsx` `LensEditor`, `SettingsFile.tsx`, `Assistant.tsx`, `Contexts.tsx` `Fading`.* → Settings. Direction is one reason, the contexts in force and five areas.

### Settings

- [ ] **Three personalities**: stoic, friendly, wise. *`SettingsView.tsx` `AI_TONES`; `claude.ts` `TONE_INSTRUCTIONS`.* → gone. `profile.ai_tone` stays on record.
- [ ] **"personal context"**, kept only for the insight. *`SettingsView.tsx`; `profile.personal_context`.* → gone from view, not from the journal.
- [ ] **The habit list with "reset"**, which offers the ten again. *`SettingsView.tsx` `updateHabits(DEFAULT_HABITS)`.* → mapping and archiving of old habits, one at a time.
- [ ] **Diagnostics among the choices**: device id, storage, "10 pulses · 4 still catching up". *`SettingsView.tsx`.* → last, and quiet.

### The ten

- [ ] **Smoke-free, No salt, No bread, No sugar, Protein, Greens, Slept 7+, Strength, Read, Shipped**, on any device with no habit of its own. *`types/index.ts` `DEFAULT_HABITS`; brought back by `AppContext.tsx` `loadLocalData` when the list is empty and again when anything fails to read; offered by Settings' reset; relied on by `services/directionInput.ts` `habitEvidence`.* → never revived. Loading, unreadable, uninitialised and empty told apart.

### Pulse

- [ ] **The same chips whatever is said.** "I swam yesterday, walked today and might swim tomorrow" is offered *Mark Project sign-off done* and all five areas. *`now/suggestions.ts`; `App.tsx` `capture`.* → a manual fallback. What is offered comes from the words.
- [ ] **A page of its own look**, with a second capture box, and today only. *`views/PulseView.tsx`, `hooks/usePulses.ts`.* → a matching sheet, a date to choose, transcripts that can be put right, recordings that wait.
- [ ] **"310+ kcal · of 2,100"** over the box. *`PulseView.tsx` `NutritionLine`.* → kept: the owner's own measure beside their own number, on the page they open for it. Left exactly as it is.

### Everywhere

- [ ] **"backup not set up yet — add a github token in settings."** at the foot of every old screen and of Direction, on a device that was never asked to have one. *`components/BackupStatus.tsx`; `Layout.tsx`; `DirectionView.tsx`.* → say it once in Settings. A real failure is still said everywhere, with its retry.
- [ ] **README and CLAUDE.md** describe the rail, Tower, `w` and the old keys. → to match.

## Under the floor

Faults on the baseline that the new screens would inherit. Each was watched happening in the browser.

| | What happens | How | Mends it | Held closed by, in `e2e/compass/` |
|---|---|---|---|---|
| B1 | The start of the week is forgotten | Settings → sunday → reload → monday. Nothing is written. `profile.week_starts_on` is in the journal and nothing reads it | engine stores and reads, shell asks | `floor`: Monday by default whatever the old profile says (live); a choice survives a restart; another device, the grid's first column and the weekly run agree |
| B2 | Anything older than 14 days is invisible to Year | A journal with ticks on 37 days of 2026 shows 3 of them, and "consistency: 1%". `AppContext` loads a fortnight | shell | `floor` |
| **B3** | **An older day opens empty and can be written over** | `#view=habits&date=2026-11-24`, a day with a note: the box is blank, and one letter typed in it replaces the note. **The live app does this today** | shell | `floor`. The old words stay in the journal's history, but no screen shows them |
| B4 | A tick on the built-in ten leaves a completion nobody defines | `habitCompletion smoke-free:2027-01-12` and no `habit`. Take the list away and its name is gone from history | shell keeps the names, read only; engine uses them | `floor` |
| B5 | Archiving the last habit brings the ten back | At once, and after every restart | shell | `floor`, and `arrivals` for a profile emptied on purpose |
| B6 | An old tick lights a light it was never given to | An old journal, nothing mapped: Health, Work and Self all say "some evidence this week", by category | engine | `floor`, and `arrivals` for an old journal |
| B7 | The ten cannot be edited or removed | The save throws and is swallowed; a removed one is back after a reload | shell | `floor` |

Each test fails today for the fault it names and is marked as expected to. The day it is mended the suite goes red and asks for the mark to be taken off.

**B1, decided:** the choice lives in `directionPrefs.weekStart` (1 to 7, absent is Monday). The old profile field stays in the journal and stays unread: nobody has been living by it, and believing it now would move their week.

## For the owner, later

Not defects of this build. Pulse's food line was asked for as one number in August 2026 and stays exactly as it is; `nutrition` holds it still.

- **A guess is printed like a fact.** The `+` stands for food that has no number, not for an estimate, so 640 kcal that the coder guessed reads "640 kcal · of 2,100". "About 640 kcal" would say so without a second figure.
- **A day whose only meal has no number** reads "0+ kcal · of 2,100".

An empty day says nothing, a stated number gets no comment, and none of it is on the lake.

## The ten rows

One file a row in `e2e/compass/`. **Live** means it passes on the baseline in both engines today. The rest is written and marked `fixme` with what it waits for.

| Row | File | Live now | Waits for |
|---|---|---|---|
| 1 Contexts | `contexts` | no mode, picker or setup wall; three overlapping under arbitrary names, a decision through them, end, undo, edit, expiry | silence where there is none |
| 2 Arriving | `arrivals` | a fresh device and ten silent days: five usable lights, nothing owed, nothing written | the ten gone, emptied stays empty, unreadable says so, old records reached and lighting nothing |
| 3 One fact | `one-fact` | | checks, a note reconciled with a check, offline replay, correction, undo |
| 4 Two sentences | `two-sentences` | | the reading of a note; also what is sent, a no against an earlier yes, an amount that falls short |
| 5 A run of 23 | `runs` | | runs, the month, a report over several days |
| 6 Weights | `glow` | | brightness, drawn; a habit with no number stays in the middle |
| 7 A ceiling | `ceiling` | | ceilings: the circle says a day was clear, "it happened" is a control of its own and is never rewarded |
| 8 A covered morning | `morning` | covered by hand: open until the call all afternoon, the call stays, nothing found to fill it | the same from one note and one tap; hours that earn nothing |
| 9 One shell | `one-shell` | | the dock everywhere, a day's sheet, old addresses |
| 10 Trouble | `trouble` | sync, conflict, restart and reload are already held by `sync`, `offline` and `reload` | the same for checks and readings; late, wrong and refused answers; slow storage |

Beside the rows: `floor` (the seven above), `nutrition` (Pulse's food line, held as it is), and `rollback` (the build before this one, `af06ec7`, opening a journal this one wrote; written, never yet run).

**Simulated, and said so:** nobody spoke, no service read anything, GitHub is in memory. The service that reads notes is scripted word for word. It answers over a real request at the app's own address, under the app's own policy and service worker, and was checked against the app's own validator on the Pulse branch. The helpers for lights and months were tried on the lights branch's real components in both engines. The scenarios themselves have not met a finished build.

The kit: `fixtures/compass.ts` (the fictional owner and one builder a row), `support/compass.ts` (goals and observations as journal events), `support/habits.ts` (a light, a row, a circle, a month, by name), `support/interpreter.ts` (the service that reads a note, scripted word for word, counting every request), `support/edits.ts` (the one place that knows how to make an edit). There is no scenario switch in the app, and none may be added.

## Old tests that lean on the old screens

None is to be deleted for that. Tests of the journal's guarantees typed into Tower's box; they now go through `support/edits.ts`, so moving the box is one change in one file.

| | Needs |
|---|---|
| `sync`, `offline`, `reload`, `defects`, `regressions` Q9 and Q12 | only `support/edits.ts`, and the last two of `sync` a new place to look |
| `routes`, `regressions` Q1 Q3 Q7, `seed`, `shell` | the new map of addresses and keys, as a stronger table |
| `commitment`, `regressions` Q4 | the commitments sheet |
| `scenarios` Work, Context, Consent, Returning | wherever Direction's sections and a light's 28 days end up |
| `capture`, `voice`, `voice-words` | the new history page |
| `devices`, `firstpaint` | the same checks on the new screens |
