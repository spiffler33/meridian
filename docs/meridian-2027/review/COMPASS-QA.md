# Compass · Browser QA

Black-box checks of the **production build** in Chromium and WebKit (Playwright 1.63), written and run by a worker who changes no application code.
Everybody in here is invented. "WebKit" is a Linux build of the engine, not Safari and not an iPhone.

[The brief](../NEXT.md) · [The first build's QA](QA.md) · [Pictures: a personal profile](compass/personal/INDEX.md) · [Before](compass/before/) · [The first increment](compass/after/) (taken before the five lights had their own look)

## Where it stands

**The gate**, both engines side by side on the build of `10d8302`:

| | Passed | Failed | Skipped |
|---|---|---|---|
| Chromium, 377 tests | 371 | 6 | 0 |
| WebKit, 377 tests | 342 | 8 | 27 |
| The scene alone, both engines | 177 | 0 | 7 |

It was not clean. The fourteen failures were ten tests, and each was looked at:

| Test | What it was |
|---|---|
| `privacy`, three tests | the test: the work morning and the settings file had moved to Settings. No secret was on any page |
| `walkthrough`, "Complete once" | the test: the commitments now lie over the lake, so one title is there more than once |
| `scenarios`, an open hour | **the app, and it stays:** the first point under "For the owner to know" |
| `scenarios`, "rest is a fact" (WebKit) | the test: it looked while the editor was still closing |
| `motion`, reduced motion (WebKit) | the test: a busy machine saw one frame where it wanted two |
| `rollback`, a goal edited in the live build (Chromium) | the test: the live build reloaded itself under it |
| `upgrade`, two tests (WebKit) | the tests: one chose an address before the page was drawn; the other met WebKit's own "internal error" |

After those tests were put right every one passed in the engine it had failed in, on the final application code (`22a0fb6`). In Chromium: `privacy`, `scenarios`, `walkthrough`, `motion`, `rollback` and `one-fact`, 72 of 72, and `upgrade` and `rollback` again, 4 of 4. In WebKit: `privacy`, `scenarios`, `walkthrough`, `motion`, `upgrade`, `rollback` and `previousbuild`, 69 passed and 3 skipped. **The whole suite was not run again from the start.** Between the gate's build and the final one the application changed in one place, a timer that is now cancelled when its page goes.

Unit tests on `22a0fb6`, run by the lead: 3,001 of 3,001.

| Asked | Answer |
|---|---|
| A whole personal profile, brought in and used | 13 of 13 steps, both engines |
| The ten rows of the brief | ten of ten |
| The seven old faults under the floor | all mended |
| Upgrade from the live build, back to it, and forward again | nothing lost at any step |
| Anything known that loses data | nothing open. Four were found and mended: S1, B3, P1, C1 |
| Open | Q4, and Q6 from the first build. Neither loses anything. Q3 was mended after this report was written (see its row) |

**What none of this shows.** No iPhone, no Safari, no real microphone, no real GitHub, no real service reading a note, and not the owner's own journal or settings file, which are private. Real money was never spent: every outside request was counted, and every one ended on this machine.

## A personal profile, all the way through

`e2e/compass/personal.spec.ts`, **13 of 13** in Chromium and in WebKit. The profile is [settings-complete.example.json](../examples/settings-complete.example.json): five intentions, twelve habits across four areas, and a fifth area with an intention and nothing to tick. It is read from the document, never copied. The device it arrives on already has two months of the old app on it, a habit of its own, and three of the twelve as version 1 knew them.

| Step | Proves |
|---|---|
| The preview | every goal is said in words before anything happens; nothing in the file is left unread; looking writes nothing |
| A field it does not know, and a bad value | the first is named by its path; the second is refused by its own, and nothing can be applied |
| As the screen offers it | twelve habits and five intentions, once each, after a restart; the same file again: "Nothing in this file would change anything." |
| This device only, instead | the three it will leave alone are named before, left alone, and named on the receipt. The file again, into the journal, brings them too, and nothing comes twice |
| A device with nothing on it | "All 17 would be added" |
| What was there before | three older days read word for word as they did, but for the clock on a note, which follows the file's time zone; commitments still there; only goals and preferences were written, and nothing deleted |
| Each habit's own terms | two late suppers on one evening are **one day** of two; a weekend walk is off on a Tuesday, a working day's plan on a Saturday; nothing is asked before its first day; a habit with no number has a circle and no invented one |
| Year | the five intentions in their order, habits folded under their area, and a habit's December opens on December |
| Direction | each goal once; saving one untouched loses nothing; the export has every field the file had, with the limit still in days and its cap |
| One tick | made in the journal; the same single fact in the light, the month and Year, after a restart |
| A note about four of them | each lands once; one taken back leaves three; "five hours, not three" makes it five and not eight |
| Weights | 6, 3 and 1 come back out of the export, and the lights are drawn differently for them |
| No network | the lights, a tick and Year, with the server gone |

**P1, what this was for.** The first time through, twelve became nine. With "This device only", then the default, three goals already in the journal were promised a change, were not changed, and "Imported" was shown. Now the screen opens on the journal when goals are already there and says why, counts separately what it will add and what it will leave, and names those on the receipt.

One sentence there is still hard to read: "If one of these is also in the file under another id, it would be here twice."

Pictures: [personal/INDEX.md](compass/personal/INDEX.md).

## The ten rows

One file a row in `e2e/compass/`, on real components and real storage, with an injected clock.

| Row of the brief | File | Tests |
|---|---|---|
| 1 Contexts under any name, and none | `contexts` | 3 |
| 2 Arriving: new, emptied on purpose, long used, ten days away | `arrivals` | 8 |
| 3 One thing done, said twice and put right | `one-fact` | 3 |
| 4 Two sentences, two effects | `two-sentences` | 12 |
| 5 Twenty-three days and a gap | `runs` | 8 |
| 6 Weights and light | `glow` | 8 |
| 7 A ceiling | `ceiling` | 4 |
| 8 A covered morning | `morning` | 5 |
| 9 One shell | `one-shell` | 7 |
| 10 Trouble: offline, conflict, a kill part way, a service that misbehaves | `trouble` | 24 |

All pass in both engines at 393 × 852. At 375 × 667 and 430 × 932 the nine rows a screen can matter to were run in Chromium on an earlier build (`79763d1`): 48 and 46 passed, the larger stopped two tests short, and the one failure at each size was Q1, since mended. **WebKit at those two sizes, and both sizes on the final build, were not run.**

Beside them: `personal`; `upgrade`, `rollback` and `before` (below); `floor`; `nutrition`.

## The live build, this one, and back

Against `3cd21c2`, which is what is live.

- **`upgrade`.** A device lives on the live build with two months of records, a version-1 settings file imported there, notes, commitments and a backup. This build takes over: every screen is opened and **not one event is written**. Only the one old habit the owner had mapped lights anything. A file of the new kind goes in, a habit is ticked, it is backed up. Every older line in the backup is where it was, unchanged, and every older record says what it said. Then back: the live build opens, shows its notes, takes an edit and backs it up over ours. Then forward: the tick and the edit are both there.
- **`rollback`.** A number changed in the live build is taken here, and the unit, the month and the name it cannot see all survive.
- **`before`.** A blank device restores every month from the first file on, in the shape the old database exported, and sends nothing back.

One thing cannot be protected: moving a goal between "this device" and "journal" *in the live build* copies only what that build knows.

## Defects

Every one found, by what it would have cost.

| | Cost | What happened | Now |
|---|---|---|---|
| S1 | high; **the live app has it** | What was just backed up vanished from the phone until the next pull: reopen with no signal and the tick and the note were gone, under "backed up 3 seconds ago" | **Mended.** What GitHub took is kept here first. `trouble`, with a new device that writes before it has ever read |
| B3 | high; **mended on the live app too** | A day older than a fortnight opened blank, and one letter replaced its note | **Mended.** `floor`, `notes` |
| P1 | high | An import promised three changes and silently did not make them | **Mended.** `personal` |
| C1 | high | Of two commitments typed quickly, the second was never sent, without a word, and was thrown away with the sheet | **Mended.** It waits its turn and is sent even if the sheet is closed. `reload`, "two Tower items" |
| Q1 | medium | Starting again hid the run before it | **Mended.** "5 days in a row · 5 before that". `runs` |
| Q5 | medium | Pulse's history could open empty just after a backup, and stay so | **Mended.** It reads again when the records change. Not held by a browser test of its own |
| Q4 | medium | While Pulse's history is open, a new build can never take over: its day picker always holds a day, and the guard takes that for unsaved words | **Open, safe to ship.** Nothing is lost, and leaving the page lets the update in. `reload`, expected to fail |
| Q3 | medium | A ceiling's circle does not say what a tap means. "Late suppers ○" reads like "I had one", and a tap records the opposite | **Better, still open.** In its light it now stands under "Kept clear". In the journal's list nothing says so. Safe: one more tap takes it back **Mended after this report was written (lead):** before it is answered, the row in the journal's list now reads "clear today?" after its area; picture 08 of the personal set was retaken. |
| Q2 | low | A square outline over the painting after Escape | **Mended** by the worker who owns it. Measured here before, not again after |
| P2 | low | The editor did not show a limit's cap | **Mended**, in the editor's "Enough is". Held by unit tests; here only that saving and exporting keep the cap |
| Q6 | low | Two open tabs can write one line twice in the backup. From the first build | **Open, harmless:** the record is folded by id, so it counts once. `defects`, expected to fail |

## For the owner to know

- **An older goal with a number can be the headline of an open hour**, until it is ticked or the old habit is mapped to it. Where the lake used to say "Open" it may now say, for instance, "Move a little, most days". A number speaks while it is not met, and an old tick no longer meets one by itself: it counts only for the goal the owner gives it to.
- **A settings file can move old notes to another day.** The file says which time zone its owner's days are counted in. If that is not the zone the device was using, every clock on an old note reads another hour, and a note made near midnight can fall on the day before or after. Nothing stored is changed, and a file with the right zone puts it back.
- **Saving a goal untouched in the editor** writes one line saying where it was last saved. No field of it changes.

## The clip

[check-undo-and-simulated-speech.mp4](compass/check-undo-and-simulated-speech.mp4), 21 seconds, silent: a swim checked in Health, the check taken back, and a simulated spoken note whose two facts are checked off and whose plan for tomorrow is not.

## For the owner, later

Not defects of this build. Pulse's food line was asked for as one number in August 2026 and stays exactly as it is; `nutrition` holds it still.

- **A guess is printed like a fact.** The `+` stands for food that has no number, not for an estimate, so 640 kcal that the coder guessed reads "640 kcal · of 2,100". "About 640 kcal" would say so without a second figure.
- **A day whose only meal has no number** reads "0+ kcal · of 2,100".

An empty day says nothing, a stated number gets no comment, and none of it is on the lake.

## Skipped, or expected to fail

Nothing in the suite waits for a feature any more: there is no `fixme`. In the gate Chromium skipped none, WebKit 27 in the suite and 7 in the scene.

| | Where | Why |
|---|---|---|
| Expected to fail | `defects`, Q6 | the two tabs above |
| Expected to fail | `reload`, "a line typed on the Pulse page" | Q4, above |
| Skipped in WebKit | `acceptance/voice`, `acceptance/voice-words` | only Chromium can be given a pretend microphone |
| Skipped in WebKit | `acceptance/motion`, the touches; `scene/touch` | only Chromium can send a moving finger |
| Skipped in WebKit | `acceptance/devices`, the safe areas | only Chromium can be given an iPhone's insets |
| Skipped in WebKit | `scene/access`, "each thing is said once" | it is read from Chromium's own accessibility tree |
| Skipped if it must be | `scene/motion`, one frame part way | only when the machine was too slow to show that frame |
| Skipped if it must be | `previousbuild`, `rollback`, `upgrade`, two of `before` | only on a clone whose history does not reach the live build. They ran here |

An expected failure counts as a pass in the totals, and turns the suite red the day it is mended.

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

Every place the old Meridian showed, as it was on the live app, and what became of it. Checked at the end against the source, the pictures and `one-shell`, which looks for the old words on every screen.

### A second way around

- [x] **The six-item rail** `now · tower · pulse · habits · year · read`, across the top of six screens. *`components/Layout.tsx` `RAIL`, `NavItem`.* → Gone. One dock, five places, under every page.
- [x] **The mark as a hidden door to Settings**, `◐` at the left of the rail. *`Layout.tsx`.* → Gone. Settings is a named link on Direction.
- [x] **Direction's More**: the same six again as a list. *`views/direction/More.tsx` `ROUTES`.* → Gone.
- [x] **"← today"** under the rail on a past date. *`Layout.tsx` `showTodayButton`.* → Gone.
- [x] **The crash page's ways out** name Tower and Habits. *`components/ViewBoundary.tsx` `WAYS_OUT`.* → Now the five, and Settings.
- [x] **The key list** describes the old app: "set your three most important things each day", "seven days at a glance, which held together and which fell apart". *`views/SettingsView.tsx` `SHORTCUTS`; `hooks/useKeyboardShortcuts.ts` `t` `h` `w`.* → Rewritten for the five. `t`, `h` and `w` do nothing.
- [x] **Two typefaces, two papers.** Six screens in lower-case monospace beside three in the Lakeside hand. *`index.css`, `tailwind.config.js`.* → One paper and one pair of faces on every page. The clock beside a note in Pulse's history is still monospace.

### Tower

- [x] **A second "Now"** that disagrees with the first. On the fictional Tuesday the lake says *Project sign-off, due 17:00*; Tower's Now says *Order lantern paper*. *`views/TowerView.tsx` `NowItem`; `utils/tower.ts` `sortByUrgency`.* → Gone.
- [x] **The queue**: two more, then `[+n more]`. *`TowerView.tsx` `QueueList`.* → A commitments sheet over the lake, from the journal.
- [x] **The two-minute timer**, and the full screen asking "keep going?". *`components/TwoMinuteTimer.tsx`.* → Gone.
- [x] **"Day shape"**, the journal's own agenda a second time. *`components/DayShape.tsx`.* → Gone.
- [x] **Follow Up and Someday** drawers. *`TowerView.tsx` `Drawer`.* → Waiting is a group in the commitments sheet. Someday and done are under its "Older records", and can be brought back.
- [x] **A second capture box**, "what needs doing?", fixed to the foot. *`TowerView.tsx` `CaptureInput`.* → One line at the head of the commitments sheet. Due, minutes, areas and pin moved with it.

### The Habits checklist

- [x] **The page itself**, and every link that lands on it: the rail, `h`, a cell in Year, a card in Week. *`views/HabitsView.tsx`, `components/HabitGrid.tsx`; `App.tsx` `handleHabitsDateSelect`.* → Gone. A dated address opens that day in Year; without a date, Older records.
- [x] **"0/10 habits completed"**, said twice on one screen. *`HabitsView.tsx`, `HabitGrid.tsx`.* → Gone.
- [x] **A daily quotation**, and another set for rest days. *`components/DailyInspiration.tsx`, `data/navalQuotes.ts`, `data/restQuotes.ts`.* → Gone.
- [x] **"353 days left this year".** *`DailyInspiration.tsx`, `utils/dates.ts` `getDaysUntilEndOfYear`; also sent to the model in `services/claude.ts`.* → Gone.
- [x] **"+ rest day"**, a switch for the whole day that also bends every streak. *`HabitsView.tsx`; `AppContext.tsx` `toggleHoliday`, `getHabitStreak`.* → Gone. An old rest day is still said in its day's sheet.
- [x] **Statistics over every elapsed day**: "this year 5/12 42%". *`components/HabitStatsPopover.tsx`, `utils/habitStats.ts` `PeriodStats`.* → Gone. Days in the month and a run.
- [x] **"what's on your mind?"** on every date. *`components/Reflection.tsx`.* → Gone. What was written is in the day's sheet, and is edited only once it has been read.
- [x] **Packs**, with "no active packs" on a device that has none. *`components/PacksSection.tsx`.* → Under Older records, and only where there are any.

### Year and Week

- [x] **"consistency"**: current streak, longest streak, perfect days, active days, a percentage, all for the whole app. *`views/YearView.tsx` `yearStats`.* → Gone. Year begins with the five intentions.
- [x] **A year of cells graded by the share of all habits done**, titled "12 Jan: 0/3". *`YearView.tsx` `getHeatLevel`, `DayCell`.* → Gone. Months, with what is on each date said in words.
- [x] **"tasks 0/1 · notes 0/7"** on the closed week, and again inside it, and "tasks 0/0, habits 0/3" on each of seven cards. *`utils/weekTotals.ts`, `views/WeekView.tsx` `DayCard`.* → Gone.
- [x] **"AI insight"**, "Want better insights?", and what it sends: best and worst day, correlations, trends, streaks, days left. *`components/AiInsight.tsx`, `utils/analytics.ts`, `services/claude.ts` `generateEnhancedInsight`.* → Gone, with what it sent.
- [x] **Energy's five charts**, above the year itself. *`components/EnergySection.tsx`.* → Under Older records.

### Direction

- [x] **The same absence said five ways** on a fresh device: "Nothing is recorded for this moment.", "None. A context is anything that…", "Off. It keeps part of…", "No intentions written for 2027.", "backup not set up yet". *`views/direction/ThisWeek.tsx`, `Contexts.tsx`, `WorkMorning.tsx`, `ThisYear.tsx`; `components/BackupStatus.tsx`.* → Mostly gone. "Nothing is recorded for this moment" is still said once, in the reason, when there is nothing.
- [x] **Configuration on the everyday page**: setting up the work morning, the settings file, the assistant's hand-off, when a context fades. *`WorkMorning.tsx` `LensEditor`, `SettingsFile.tsx`, `Assistant.tsx`, `Contexts.tsx` `Fading`.* → In Settings.

### Settings

- [x] **Three personalities**: stoic, friendly, wise. *`SettingsView.tsx` `AI_TONES`; `claude.ts` `TONE_INSTRUCTIONS`.* → Gone. The old field stays on record, unread.
- [x] **"personal context"**, kept only for the insight. *`SettingsView.tsx`; `profile.personal_context`.* → Gone from view. Kept in the journal.
- [x] **The habit list with "reset"**, which offers the ten again. *`SettingsView.tsx` `updateHabits(DEFAULT_HABITS)`.* → Gone. Old habits are put away or brought back one at a time, under Older records, and given to a goal in its editor.
- [x] **Diagnostics among the choices**: device id, storage, "10 pulses · 4 still catching up". *`SettingsView.tsx`.* → Last, under "This device".

### The ten

- [x] **Smoke-free, No salt, No bread, No sugar, Protein, Greens, Slept 7+, Strength, Read, Shipped**, on any device with no habit of its own. *`types/index.ts` `DEFAULT_HABITS`; brought back by `AppContext.tsx` `loadLocalData` when the list is empty and again when anything fails to read; offered by Settings' reset; relied on by `services/directionInput.ts` `habitEvidence`.* → Never offered and never filled in. The names are kept only to label what was really ticked.

### Pulse

- [x] **The same chips whatever is said.** "I swam yesterday, walked today and might swim tomorrow" is offered *Mark Project sign-off done* and all five areas. *`now/suggestions.ts`; `App.tsx` `capture`.* → With a reader switched on, what is offered comes from the words, and the chips are behind "Choose by hand". With none, they are what there is.
- [x] **A page of its own look**, with a second capture box, and today only. *`views/PulseView.tsx`, `hooks/usePulses.ts`.* → On the same paper, with a date to choose and lines that can be corrected.
- [x] **"310+ kcal · of 2,100"** over the box. *`PulseView.tsx` `NutritionLine`.* → Kept as it is, on the owner's word.

### Everywhere

- [x] **"backup not set up yet — add a github token in settings."** at the foot of every old screen and of Direction, on a device that was never asked to have one. *`components/BackupStatus.tsx`; `Layout.tsx`; `DirectionView.tsx`.* → Said in Settings only. A failed backup is still said on every page, with its retry.
- [x] **README and CLAUDE.md** describe the rail, Tower, `w` and the old keys. → Brought up to date.

## Under the floor

Faults on the baseline that the new screens would inherit. Each was watched happening in the browser.

**All seven are mended**, and `e2e/compass/floor.spec.ts` keeps each from coming back.

| | What happened | How it is now |
|---|---|---|
| B1 | The start of the week was forgotten on every restart | Kept in the journal, and agreed on by the grid and the weekly run. Monday until the owner says otherwise. The old profile's field is not believed: nobody has lived by it for months |
| B2 | Year knew nothing older than a fortnight | It reads the whole record |
| B3 | An older day opened blank and could be written over | No field until the day has been read. Notes already written over are listed under Older records, with a way to put them back |
| B4 | A tick on the built-in ten had no name of its own | The names are kept, to label old ticks and nothing else |
| B5 | Putting the last habit away brought the ten back | An empty list stays empty |
| B6 | An old tick lit an area nobody had given it to | Only the owner's own mapping counts |
| B7 | The ten could be neither edited nor removed | They are no longer there |
