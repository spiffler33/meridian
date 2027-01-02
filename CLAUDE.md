# Meridian

Single-user pocket compass: iPhone home-screen PWA + laptop browser. React 19 · TS · Vite 5 · Tailwind. No backend.

A plain launch opens **Now** — Lakeside at rest, the Field Journal when expanded: one view, one painting, two positions. `docs/meridian-2027/` is the brief (PLAN, DESIGN, ACCEPTANCE) and its review; the section "Meridian 2027" below is what it added to this file's rules.

**GitHub is the durable store; IndexedDB is the working copy.** Every state change is an append-only journal event in the private repo `spiffler33/meridian-data`; the app folds them locally, opens instantly offline, and syncs in the background.

Code: `src/lib/` — `journal.ts` (event model + fold, pure) · `db.ts` · `github.ts` · `entities.ts` · `sync.ts`. `src/services/data.ts` is the app data API.

## Event shape

One JSON object per line. Seven fields:

| field | type | notes |
|---|---|---|
| `id` | string (UUID) | dedupe key, and the final tiebreak in the fold order |
| `device` | string | short id minted on first run, editable in Settings |
| `seq` | number | per-device monotonic counter, committed before it is handed out |
| `ts` | number | epoch ms at write time (`Date.now()`) |
| `type` | `'upsert' \| 'delete'` | discriminant |
| `entity` | string | one of nineteen, see `ENTITY` |
| `entityId` | string | |
| `fields` | object | **required on an upsert, forbidden on a delete** |

`JournalEvent` is discriminated on `type`: an upsert without `fields` is a compile error, not a runtime drop. In `fields`, an explicit `undefined` means **no write** (skipped — `JSON.stringify` erases it, so the record would not round-trip); `null` is a real value meaning **clear**.

Nineteen entities. The original twelve: profile · habit · dailyEntry · habitCompletion · task · yearTheme · towerItem · pack · packSession · readItem · pulse · pulseVocab — the last three grown here, with no export behind them: `readItem` is read-state, its entity id **being** the natural key `<surface>:<itemKey>`; `pulse` is the capture primitive, one utterance; `pulseVocab` is the coder's vocabulary, a singleton under one fixed id. No `user_id` — no owner concept locally. Three were keyed in Postgres by a composite unique constraint, so locally the entity id **is** that natural key (dailyEntry: date; habitCompletion: habit+date; yearTheme: year); `resolveEntityId` adopts a seeded row's id when one already holds the key.

Six more arrived with Meridian 2027, all additive, shapes and readers in `src/lib/directionRows.ts`: **directionPrefs** (singleton, fixed id `direction`: area labels, machine-label → area mappings, the work-morning lens) · **goal** (what "enough" means for an area) · **context** (an editable, time-bounded influence) · **areaLink** (areas — and for a commitment an explicit due time and estimate — attached to another record; its id **is** that record's ref, `tower:<id>` / `pulse:<id>`) · **areaReport** (one explicit report from the owner) · **exchange** (the receipt for one item accepted or declined from an external assistant; id `<origin>:<originId>`, which is what makes a replay a no-op). camelCase fields, ISO instants, explicit `null` for a cleared optional.

A nineteenth arrived with the compass build, `observation`: one assertion about one goal on one local day. Its id is its identity — `m:<goalId>:<day>` a tap, `p:<pulseId>:<goalId>:<day>` a note, `l:<habitId>:<day>` an old checklist tick (stored only when the owner said it is wrong) — so a retry, a replay and two devices are one record. `n:<pulseId>` in the same bucket says a note has been read. Written only by `src/services/habits.ts`. Old builds ignore it, and `meridian` stays at v3.

## Fold rule

Order key: **`(ts, device, seq, id)`** — four parts, ascending, plain code-unit comparison (never locale-aware; every replica must agree).

**Never reduce it to three.** `(ts, device, seq)` is not a total order: a seq reset (Safari evicts site data after 7 idle days), a restored backup, or a reused device id all produce real ties, and a tie resolved by array position makes the winner depend on fetch order. Review found two devices diverging permanently, and an entity surviving its own delete. `id` makes it total.

- **Field-level last-writer-wins** per `(entity, entityId)`. Different fields from two devices both survive, merged.
- **A delete is a tombstone**: it clears every field written before it.
- **An upsert newer than a delete resurrects the entity**, carrying only the fields written after that delete. Intended: deletes are compared per field, not as a whole-record flag.
- **Dedupe by event id.** Identical re-delivery from overlapping fetches is silent — the normal path. The same id with *different* content warns; the first in event order wins.
- Field values are **deep-copied**. Folded state shares no leaf with the events or with another fold; mutate it freely.
- **An entity bucket is ABSENT, not empty, when nothing survives.** A fresh device folds to `{}`. Read defensively via `bucket()` (entities.ts), the one place `?? {}` lives; unguarded `Object.values(state.habit)` throws on the airplane-mode cold open.
- Bad input never throws: `parseJournalLines` and `fold` skip the line and return `warnings[]`. A crash on one bad line would take all state with it.
- The two last-writer guards inside `fold` are unreachable given the pre-sort plus a total order, kept as belt and braces. They go live if an event is ever applied **incrementally** to folded state — then go through `fold`, never hand-assign a field.

## Repo layout

`spiffler33/meridian-data`, private:

| path | what |
|---|---|
| `journal/YYYY-MM.<device>.jsonl` | the journal — one JSON event per line |
| `journal/2026-01.seed.jsonl` | 303-event origin seed, device `seed`, dated to its source data |
| `exports/supabase-2026-08/` | one-time origin export, 11 table JSONs. Reference only. |
| `snapshot.json` | spec allows a non-authoritative restore cache. **Not implemented** — nothing reads or writes one; never make it authoritative. |

- **NO COMPACTION, EVER.** Never rewrite, merge, or prune a journal file.
- A device appends **only to its own current-month file**, at a path taken from **append time**, not the event's `ts` (`journalPathFor(device, appendedAt)`): a backlog draining weeks late would otherwise land in a month no warm device fetches again. The line carries its own `ts` and the fold orders by that, so history is right wherever it sits. Months are UTC.
- App repo: work lands on `local-first`; **pushing `main` deploys the live site** (meridian.spiffler.xyz via Pages).

## Read paths

| open | fetches |
|---|---|
| **COLD** — no cached state, or no cached files | **every file `listJournal` returns** |
| **WARM** — state already cached | current + previous month for every device, plus any older path missing locally |

Cold takes everything because `snapshot.json` is never authoritative, so the warm window alone would silently lose everything older than two months on a fresh device — the mandatory restore drill, and the only reason the January seed is reachable. Warm devices keep the older files they hold and fetch newly listed older paths once. Unchanged files cost nothing — the sha is in the listing.

After fetched files land in the cache, `resetSession()` must run or the pre-fetch fold serves that tab for life. `syncDown` does it on both paths.

## Flush triggers

Push = drain the outbox into the journal.

1. **~5 s debounce after the last edit** — `FLUSH_DEBOUNCE_MS = 5000`, `scheduleFlush()`; a burst collapses into one request.
2. **`visibilitychange`** — push always, plus a pull when becoming visible.
3. **`pagehide`** — best effort; what misses stays queued.
4. **foreground (`focus`)** — push, then pull.

The outbox is what makes an app kill safe: events are enqueued **before** the in-memory session is touched, and a failed push leaves the outbox intact minus only what GitHub accepted, never advancing `lastBackupAt`.

**Push runs before pull, and never concurrently** — both go through one queue in `sync.ts`. Concurrently, a pull reads the remote file before the push appends, then writes that stale text into the cache and drops the session: the edit just made vanishes until the next foreground.

Writes are SHA-conditional, retried on a 409 (3 attempts, jittered backoff, capped at 5 s), serialized across tabs under one Web Locks name (`meridian-github-push`; promise chain as fallback), idempotent because the fold dedupes by id, and aborted at 30 s. Branch on `GitHubError.kind` (`auth | ratelimit | conflict | network | http`), **never on `status`** — 502/413/400 are synthetic statuses GitHub never sent. On `ratelimit` the red state must not tell the owner to revoke the PAT; the token is fine.

Failure is always visible: "Last backed up <relative time> from this device", and a failed push becomes a persistent red state with retry. Silent failure is a bug.

## Token handling

A **fine-grained PAT**: single repo `meridian-data`, **Contents: read and write**, no expiration. Entered in Settings.

- It lives **only** in the IndexedDB `meta` store under `token`. Never in source, a bundle, an env file, a commit, a log, a URL, or an error message. `github.ts` takes it as a parameter and stores nothing.
- `verifyAccess` proves write access by attempting a write that cannot land: `PUT journal/.gitkeep` carrying a `sha` of forty zeros. **409 = writable** (GitHub reached the sha check, and the sha guarantees nothing was committed), **403 = not writable**, any other status = could not confirm. Status code only, never the message text. It takes no push lock: a failed verify is not a failed backup.
- Never "simplify" that back to reading `permissions.push` off the repo body. Measured against the owner's real PAT: `permissions` reports the authenticated **user's role on the repo**, not the token's grant, so it returns `push: true` for a Contents:read-only PAT on a repo the owner owns. The check then cannot fail, and that is exactly the token the button exists to catch.
- The Claude API key is a separate device-local `meta` key (`claudeApiKey`), and the OpenAI API key another (`openaiApiKey`, `src/pulse/voiceKey.ts`). `meta` is never journalled, which is why secrets may live there. `src/lib/openai.ts` takes its key as a parameter and stores nothing, exactly as `github.ts` does; an `OpenAIError` is a `kind` and fixed words, never the response's text.

## Local layer

IndexedDB `meridian` v3, five stores (v2 added `contentCache`, v3 namespaced its keys by repo):

| store | holds |
|---|---|
| `state` | folded state under key `current` — a read shortcut, not the record |
| `journalCache` | fetched journal files by path (`text`, `sha`, `fetchedAt`) |
| `outbox` | unpushed events, keyed by `id`, indexed `bySeq` |
| `meta` | deviceId · seq · token · claudeApiKey · openaiApiKey · newslettersToken · lastBackupAt · lastBackupError(+Kind) · lastStateError · theme · skippedContextPrompt · codedAtRev · `gitread:<repo>:*` · `direction:profile` · `direction:lastCommand` · `direction:lastImport` · `pulse:*` |
| `contentCache` | files of the read-only mirrors (newsletters, calendar), keyed `<repo>:<path>` |

Capture's records live in a database of their own, `meridian-capture` v1, one store `pendingAudio`: a capture that is not a pulse yet, its record under `['capture', id]` and its sound in pieces under `['audio', id, n]`; on this device only, never journalled, pushed or precached, and kept apart so that `meridian` stays at v3 and a release can be rolled back. **Never raise `meridian`'s version for a new feature**: a database cannot be opened at a lower version than it has, so the build before could not open it at all. Give the feature a database of its own.

`nextSeq()` commits the incremented counter in one strict transaction before returning it — two events sharing a seq corrupt the fold order. `getDeviceId()` reads and creates in one transaction for the same reason.

First paint reads IndexedDB and never awaits the network. `navigator.storage.persist()` runs at startup; its answer shows in Settings.

**Every durable write goes through a `queued()` queue** (`src/lib/async.ts`): the journal commit, the device-tier profile, the pulse write, pending audio. `queuedWork()` counts turns waiting or running across all of them, and `whenQueuesIdle()` resolves when that is zero. A new write path that bypasses the queues is invisible to the reload guard below.

## Known limitations — deliberately unfixed

1. **Device clock skew beats last-writer-wins.** `ts` is wall-clock and the fold orders by `ts` first, so a phone running 10 minutes slow silently loses a genuinely later edit to an older desktop one. Fix = a hybrid logical clock (`max(seenTs, now) + 1`), which changes the event contract — a decision, not a patch.
2. **A device-month journal over 1 MB stops syncing** until the month rolls over: above 1 MB the contents API returns `encoding: "none"` with no content, and `getFile` throws rather than return empty text an append would overwrite the file with. Do **not** "fix" it by returning `''`. Fix = the blobs read path; years away at the observed rate.
3. **The duplicate-natural-key merge is row-granular.** In a duplicate-key group an unrelated write to one record makes all its fields newer, so it can overwrite the other's. Fix needs the fold's per-field timestamps — same family as (1).
4. **Cross-tab staleness.** Each tab memoises its own session; a write in one is invisible to the other until it resets. Survivable (duplicates merge); a BroadcastChannel nudge calling `resetSession()` closes it.

## Meridian 2027

**Routes.** No hash is Now. What every other address means, old or new, is written in one place, `src/lib/routes.ts`, and asked as a table in its test: an address is never refused, keeps its day, year and item, and a Read item is never looked for on another surface. Go through it; never read or write a hash anywhere else.

**One navigation.** Now · Direction · Pulse · Read · Year (`src/components/Destinations.tsx`): the Field Journal's own dock, and the same one at the foot of every page. Pulse is the capture sheet over wherever the owner is, opened inside the tap, and its history is a link in that sheet. Settings hangs off Direction. The old pages are addresses, not places: `#view=tower` is Now with the commitments open over it (`sheet:commitments`), `#view=habits&date=D` and `#view=week&date=D` are Year with that day's sheet open (`sheet:day:<D>`), and what the checklist held is a record under "Older records" (`#view=records`), on no menu and with no key. The lake at rest has no navigation on it. Keys: `n` `d` `p` `r` `y`, `s` Settings, `0` back to Now, and the arrows step a day in the Pulse history. `t`, `h` and `w` do nothing.

**Year is the intentions and the record, never a grade.** Each area leads with its yearly intention (a goal with `intentionYear`), its habits sit under it behind a disclosure, and a habit's month opens its own sheet on that month (`openHabitOn`). Nothing there adds up across habits or areas: no percentage, no "perfect" day, no run of anything-at-all, no count out of the days gone by. A month with nothing recorded is blank, not zero.

**An empty list of habits is empty.** `LEGACY_HABITS` holds the names of the ten the app used to come with, for ticks that were never stored with one. They are read only as a record of what was ticked (`src/services/oldChecklist.ts`, under "Older records" and in a day's sheet). Nothing may offer them, and nothing may fill a list with them; a store that could not be read is not an empty one (`components/Records`).

**A day's note is replaced only by somebody who has seen it.** Every editor of one goes through `src/services/dayNote.ts`: no field until the day has been read, one field to a day, and a write that lands only over the words that were on the screen. Without that a note has been replaced by a blank one, and by another day's.

**Layers, not routes.** The Field Journal, a light's sheet, "Why now?", the Pulse capture sheet are *positions* of a view. `history.state.layers` records what is open (`src/lib/layers.ts`, `useLayer`): opening pushes exactly one entry — never one per gesture frame — Back closes the top one, closing from the interface is `history.back()`, and a reload or a Back-return finds the layer open. Never hold an overlay's open state in component state alone; never write `history.replaceState(null, …)` (it erases the layers).

**One projection.** `src/direction/` is pure: `project(input)` → `NowProjection`, with `nowMs` and the zone as inputs. No DOM, storage, network, wall clock or reading of natural language in it. `src/services/directionInput.ts` builds the input from stored rows; `src/now/useNow.ts` is the only place they meet the clock. The projection is ephemeral — recomputed on a session change, a minute tick, foreground, a calendar change — and never stored.

- **Missing is unknown, and unknown is not zero.** A blank day is not a day on which nothing happened. Nothing scores, ranks or grades.
- **A calendar entry is a plan, never proof** — before, during and after its time. An unavailable calendar is unknown, never a free day.
- **A due time and an estimate exist only where the owner recorded them** (on the item's `areaLink`). Tower's `expects_by` and `effort` never become one.
- **`attention` only from something explicit**: an owner report, or a real commitment due. Never from silence.
- The session announces every fold (`subscribeSession` in entities.ts); listeners re-read through the ordinary readers.

**Settings.** My day holds the work window, week start and nutrition. Pulse owns the one provider choice and key management. Sync & backup shows the last successful push and waiting changes and holds journal connection plus settings import and export. Advanced holds assistant exchange, calendar, reading and occasional maintenance. Keep the first screen free of technical forms. See [Sprint 3](docs/meridian-2027/review/SPRINT-3.md).

**Two tiers of profile.** A settings import lands on the device (`meta` key `direction:profile`, never journalled) unless the owner chooses the journal. The journal's copy of a record is the one that counts: a device copy never overlays it, so the import preview is worked out for the chosen place and never draws as a change something Apply will leave alone. The owner's real configuration never enters this repository — fixtures, tests and docs are fictional.

**The settings file carries a habit whole.** Every field of `HabitFields`, a unit and a cap inside a cadence or a limit, and the preference weights go through parse, preview, apply, the editor, the stored row and export (`docs/meridian-2027/SETTINGS_FORMAT.md`; `settingsImport.complete.test.ts` holds it to `examples/settings-complete.example.json`). A habit field left out of a file is one the file says nothing about; `null` takes it off. A field this build does not know is named to the owner before anything is applied. A limit in distinct days is never stored, shown or exported as a number of times.

**The artwork is locked.** `src/assets/lakeside/lake.webp` and the three WOFF files are pinned by `docs/meridian-2027/ASSETS.sha256`. Import them from those paths; never re-encode, optimise, recolour, crop or replace; never edit the manifest to make a check pass. `npm run assets:check` (after a build) proves the emitted bytes are the locked ones, referenced and precached.

**Scoped exceptions to DESIGN_PRINCIPLES.md**, for Lakeside surfaces only (`.lk`): the painting, DM Sans + Fraunces, soft elevation on paper, round-ended controls, the specified continuous gesture, and 39 vendored Lucide glyphs (`src/components/lake/icons.tsx`, ISC — still no icon *dependency*). Restraint, honest numbers and the quiet voice are not excepted. On this palette **red is the Self light and never means failure**; `error` is rust.

**The reload waits for quiet.** A new service worker means the page reloads onto its build, and a reload destroys whatever is not yet durable. `src/lib/quietReload.ts`: a calm second since the last key, tap, blur, layer change or visibility change; `queuedWork() === 0`; nothing in hand on the page (a focused field, any text field holding words, any DISABLED text field — a box that disables itself while it saves — a `pulse` or `sheet:*` layer, any `role="dialog"`); and after waiting for writes, a fresh calm second with all of it asked again. Hidden is not an exception. Review found a sentence lost exactly there: Tower's box disabled itself to save, lost focus, and the page reloaded on that `focusout` before the commit reached the outbox. Never "simplify" this back to "no field is focused".

**A commitment is recorded, never inferred.** `when?` in the commitments sheet (`src/views/tower/CommitSheet.tsx`, drawn over Now as `sheet:commitments`) is the one place the owner gives an item a due time, minutes and areas; it writes the item's `areaLink` and nothing else. Tower's `expects_by` is a day somebody hoped for: it reaches the projection as `dueDay` only while that day is today or ahead, and becomes nothing once it has gone by — otherwise ten days away would come back as a list of things that "were due". A due time on the link is untouched however old it is.

**Undo outlives the next priority.** `view.action` is the check beside the headline; `view.earlierUndo` (with `commands.undo`) is the last completion while the check belongs to something newer. Choosing between two things unpins the other first and then pins the chosen one, so a lost second write leaves the question standing rather than answered the wrong way round.

**The assistant exchange is manual.** `src/exchange/` is the contract; `src/services/exchangeBridge.ts` is the whole translation to the Direction screen. The owner pastes in and shares or copies out. Nothing inbound applies itself; acceptance is checked twice and is all-or-nothing before any write. `CloudflareAdapter` and `worker/` are a disabled proof: nothing in the app imports them (a test holds that), nothing is deployed, and no assistant has ever been spoken to.

**One Pulse provider per device.** The Jan 2 owner instruction supersedes the separate transcription, interpretation and coder switches. Resolve the existing device keys through `src/pulse/provider.ts`. A single nonblank key is used automatically. With both present the picker defaults to OpenAI and remembers the owner's choice. An explicit pause stops both. Never send to the other provider on a failure. A saved note has one combined reading for habit evidence and ledger fields. No legacy coder sweeps on app launch, focus, sync or save. Historical rows remain readable.

**A recording leaves the device only on the owner's stop or tap.** Only the OpenAI selection transcribes recordings, with the existing OpenAI key. Claude reads typed notes. No browser speech recognition. A missing final recorder event keeps a partial recording for review and never silently submits it. Sending is charged by the minute, so what may call `transcribe` is fixed: `capture.ts` when the owner stops a recording with the sheet still open on it (or it runs to its limit under their hand), and an explicit "turn into words" or "More → Retry transcription" in the sheet and on a waiting recording (`KeptRecordings.tsx`). Never on a timer, on opening the app, on a sync, for a recording that ended by itself (interrupted, hidden, closed), or after the owner turned to the keyboard. One request per tap and **no automatic retry** — not for a timeout, a busy service or a lost connection. The single exception costs nothing: a file the service *refused as sound* (400/415/422) was not charged for and is offered once more as 16 kHz mono WAV (`wav.ts`). What comes back is a draft beside its recording, labelled "Heard by OpenAI", and is a note only when the owner saves it; a recording is never removed for having been sent. A failure names its kind (offline, key, credit, busy, failed) and keeps the recording; no words are ever made up. Tests count `fetch`; nothing in any test has ever spoken to the real service, and none may.

## Compass

`docs/meridian-2027/NEXT.md` is the brief; this is what it added to the rules above.

**Habits.** A habit is a `Goal`; `isHabit` and `sourcesOf` (`src/direction/habits.ts`) are the one definition and everything else derives from them — rows, circles, what a note may be read for. Observations decide days, and nothing else does: area-wide evidence never makes a day, a month or a run. Unknown is not a miss, breaks no run and is never bridged; only an explicit "no" breaks one. Taking one assertion back leaves every other. A goal with no number is counted and ticked and never weighed. Old habits reach a light or a goal only through an explicit mapping, never through their category.

**Levels** (`src/direction/levels.ts`) are for drawing. Carry and drift are display only: never stored, never a fact, never part of a run. Nothing compares or sums two lights, `select.ts` never reads a level, and no level is shown as a number.

**The ports.** What is drawn is handed a `HabitsPort`, and a note's facts go through a `NoteFactsPort` (`src/now/habitPorts.ts`); the live pair is `liveHabits()` in `src/services/habits.ts`. A write resolves only once its event is in the outbox and the reads show it, and a rejected one has changed nothing.

**A circle says done only after the write has landed.** On the tap it looks pressed and says nothing new. The word, the count, the run, the month and the ring on the water wait for the port's promise; a rejection lets go and says so. The same for a line of a note's receipt.

**A ceiling's circle asks whether the day was clear.** The tap records an express none (`markMissed`) and shows the day kept; a second tap takes the owner's own word back. "It happened" is a separate, deliberate control. Nothing ever sets a count beside the limit or says what is left of it.

**The ring is asked for, never worked out.** `rippleArea` (`src/now/ripple.ts`) is called by the command that newly confirmed something, once it has landed: not on a sync, a remount, a replay or an undo, and not for an occurrence a ceiling counts.

**Read a note on save or explicit retry.** `src/interpret/` defines the reading contract. `src/services/interpretation.ts` checks identity, revision and answer shape before recording changes. Only goals eligible via `hearsNotes` may be included. `src/services/pulseAnalysis.ts` defines the combined schema for both direct providers. The signed-in device keeps the original note if the request fails. Tests use synthetic fixtures and stand-ins for every paid service.

**Everything in this repository is made up.** Fixtures, examples, screenshots and comments are fictional and stay away from health specifics and named people. The owner's configuration arrives as a settings file and never as a default.

## Hard fences

- **No regex, no keyword lists, no string-pattern heuristics in shipped logic.** `JSON.parse` and splitting a machine-defined filename are fine; rules over natural language never are.
- **No browser localStorage — IndexedDB only.** `grep -rn "localStorage" src/` must stay `0` — that counts comments and names.
- **No third-party CDN**, no external script, style, or font. Bundle everything. CSP `connect-src` is exactly `'self' https://api.github.com https://api.anthropic.com https://api.openai.com`; `script-src 'self'`. OpenAI handles recording transcription, note reading and explicit key checks.
- **No new services.** Pulse calls the chosen API directly with the existing device key. A previous explicit same-origin relay configuration can still read notes when neither direct key is present. No new backend or relay is required.
- **Secrets never reach source, a bundle, a committed env file, a log, or an error.** Data sits plaintext in a private repo — accepted; do not add encryption.
- `tsconfig.app.json` sets `erasableSyntaxOnly: true`: no TS parameter properties, no enums.
- **No implicit model calls.** Keep the standalone legacy coder out of the live capture and app lifecycle. A note is sent only to the selected reader. Provider keys never enter the journal or the note body.

## Commands

`npm test -- --run` · `npm run build` · `npx tsc -b` · `npm run lint` · `npm run assets:check` (after a build) · `npm run e2e` (builds, then Chromium + WebKit against the production build; `npx playwright install chromium webkit` once)

One that hangs forever right after an `npm install` is this machine's Node 25 `dlopen` deadlock on `node_modules/@rollup/rollup-darwin-arm64/rollup.darwin-arm64.node`, not a corrupt install: symlink that path to a renamed copy. No postinstall hook.

## History

Ran on Supabase (auth, Postgres, an edge function) until removed entirely in 2026-08; `exports/supabase-2026-08/` is the export it left behind.
