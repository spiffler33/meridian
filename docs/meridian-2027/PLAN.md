# Meridian 2027 · Implementation brief

**Approved for implementation on `meridian-2027`** · 31 December 2026 · first review Friday 1 January 2027, Singapore time

[Visual decisions and interactive reference](DESIGN.md) · [Approved lake painting](../../src/assets/lakeside/lake.webp) · [Test scenarios and morning delivery](ACCEPTANCE.md)

Start from the branch containing these files. The app baseline is `0a0fbd3181fdcd3bbe9c04a051d040dd92852667`. This is an implementation assignment. Read the three documents and inspect the live source on this branch before splitting work. Keep these references as a record of intent. Record the actual outcome separately in `docs/meridian-2027/review/REPORT.md`.

## Artwork lock · owner confirmed

Both approved previews used **one identical WebP**. The Field Journal reveals a different area of the same painting. The truck, cabin, sky, trees and reflections are baked into it. Use [the original asset](../../src/assets/lakeside/lake.webp) at `src/assets/lakeside/lake.webp` unchanged in both states. Import it directly from that path. Leave the file, encoding, colour, dimensions, aspect ratio, framing and existing overlays unchanged. No redraw, generation, substitution, filter, extra tint, destructive crop, optimisation pass, alternate night art or second image. Match the reference viewport and move the existing single layer continuously. On a different screen accommodate insets and extra space around the art while retaining both landmarks and the original composition. Do not bake type, light controls, dates or phone hardware into it.

**Required release check.** [The asset manifest](ASSETS.sha256) covers the exact bytes extracted from the approved previews including all three original fonts. Run `shasum -a 256 -c docs/meridian-2027/ASSETS.sha256` from the root before work and again after the build. Fail the visual acceptance gate on a mismatch. Verify the actual served and offline bytes against this same hash and test that the painted layer stays mounted. Never update the expected values to make a failing test pass. Reuse bundled fonts and preserve the notices described in [Design](DESIGN.md).

## 1. What the owner opens Meridian for

A pocket compass. A person whose attention has wandered opens the app. Within a few seconds they can tell what deserves attention, when the next fixed thing happens, and whether they have room to do something else. They can say what changed and close it. The app is quiet the rest of the time.

The decisive case is the third day after two days without an update. The lake is just as beautiful. There is no debt to settle, no red score, no missing-day dialogue, no request to reconstruct the week. A single note about today is a complete interaction. Treat a tenth day away identically. Preserve older facts and genuine obligations. Absence of logging says nothing about what the person did.

- **One direction, one next anchor.** The priority in the sky and the next scheduled item on the water can be different. Do not fill all free time. Give a broad heading when only a broad intention exists. Use a specific decision only when a real commitment warrants it.
- **Show the day plainly.** No avatar, greeting, affirmation, coaching monologue, streak, badge, confetti, productivity grade, random question, forced check-in, automatic push or inbox. Explanations live one tap away. A quiet evening is a good result in its own right.
- **Boundaries.** The external personal assistant owns logistics, bookings, email, expense collection, reminders and follow-ups. Meridian owns direction, capture, reflection and intentional return. Calendar is a read-only source. Deeper discussion belongs in the user's chosen conversational tool. No new finance, memories or newsletter product here.
- **What must feel exceptional in the morning.** Open the real PWA. See the approved art immediately. Expand the next event into the day without leaving the lake. Act once. Watch both positions agree. Speak or type once. Close, reopen offline and see the result. Deliver this before advanced inference or extra integrations.

## 2. Authority, scope and safety

Read [CLAUDE.md](../../CLAUDE.md), [the previous design principles](../DESIGN_PRINCIPLES.md), [README](../../README.md) and any applicable repository instructions. Preserve their engineering invariants. This branch brief makes the following specific product decisions.

| Earlier direction | Branch decision |
|---|---|
| Night-first terminal aesthetic, no illustration, shadows, pills or long movement | Daylight Lakeside is the default. The supplied art, expressive five lights, vanilla tags, round microphone, softly elevated paper and the specified continuous gesture are approved exceptions. Carry its colours and typography through the new surfaces. Preserve restraint, accessibility, honest numbers and quiet language. Retain an intentional legacy theme preference where applicable. |
| Tower leads the rail | Now becomes the default for a plain launch. Keep explicit routes, shortcuts, data, backup and deep links functional. Do not require a first-run choice of view. |
| AI work parked | A focused Pulse capture and suggestion path is in scope. Leave unrelated model logic and historical coding alone. No live inference is required for the core loop. |
| Browser and GitHub only | Keep this the shipping default. Scope any Cloudflare work to an optional, disabled, separately tested adapter and Worker proof using synthetic data. Preserve the existing production CSP and hosting. Live routing, paid calls, credentials, real assistant connections and infrastructure edits require a separate activation decision. |

The source repository is public. Keep personal context, identities, workplace details, actual routines, health and financial data, contacts, messages, voice recordings, secrets and real calendar entries out of docs, code, fixtures, screenshots, tests, commit messages and logs. Use only synthetic inputs during development. Never open the owner's private repositories to build a demo. Leave prior exports untouched. Use local disposable stores for tests. No resets of an existing profile, history rewrite, force push or deployment. The GitHub Pages workflow deploys on pushes to main and manual dispatch. Leave both alone.

## 3. Run the work

Use one integration lead and agents with separate file ownership. Use isolated worktrees or explicit non-overlapping ownership. Pick the smallest group that can run effectively. The lead owns final quality, integration, push and report. If an agent is unavailable run its work sequentially. Commit a working increment before widening scope.

| Owner | Deliverables | Boundary |
|---|---|---|
| Lead | Baseline and shared types, route shell, theme, provider wiring, dependency and lockfile changes, service worker, end-to-end integration, report | Own shared entry points and resolve conflicts once |
| UI agent | Now, scene composition, gesture, lights and accessible journal components, visual comparisons | Use the agreed projection and actions. No second app store |
| Domain agent | Pure clock-aware priority selection, evidence windows, overlapping contexts, explanations, table-driven fixtures | No DOM, network, storage or language parsing |
| Capture agent | Pulse recorder, transcript, corrections, typed parity and recovery, integration with existing data API | Coordinate changes to shared hooks and entity definitions with lead |
| Review agent | Black-box exercises, regression tests and independent mobile pass. Then optional exchange and Worker contract if capacity permits | Test the integrated product. Use disposable fixtures only |

**Build order**

1. Establish a clean baseline on Node 22. Capture pre-existing failures. Audit existing tests, route grammar, head metadata, calendar availability, Pulse billing guards and durable writes. Agree the view model, commands and synthetic scenarios below. Get the image and fonts rendering before any speculative refactor.
2. **P0 · ship a coherent first slice.** Now as default, journal motion, one real source-backed action plus undo, live clock, existing read-only calendar with unavailable state, five tappable lights, typed Pulse, accessible routes and daylight first paint. Verify a reload and an offline reload. Push a checkpoint.
3. **P0 · make it personal and repeatable.** Direction with editable goals and contexts, honest evidence and explainable choice, voice and text fallback, corrections, new-year and return behaviours, theme continuity and thumb reach. Test the actual integrated flow. Push again.
4. **P1 · deepen only after P0 works.** Add private manual exchange and a separately testable Cloudflare / external-assistant bridge. Tighten supporting screens, Year and evidence views. Never block the core on accounts or unavailable services. Defer new Read generation, health-device import and chess connections until an actual source and consent exist.
5. Reserve the final pass for real browser exercise, mobile screenshots, interruptions, data recovery and a clean build. Leave enough time for a usable pushed result and review materials. If a limit approaches, save verified progress and a precise next step. Finish early if the acceptance bar is met. Do not burn usage waiting for a clock.

## 4. Product journeys

### Now and the Field Journal

- Plain launch lands on Lakeside. The Meridian mark opens Direction. The sky shows the actual local date, one direction and at most one useful supporting line. Tap the heading for the reason and evidence. The discreet Today pin over the truck and the next-event pill both open the same Field Journal. The cabin opens existing Read. A round mic starts Pulse. The five labelled water lights stay visible and tappable in both positions.
- The pill shows the earliest relevant timed anchor and a calm relative interval, e.g. **16:00 Gym · in 1h 45m** at 14:15. Show an ongoing event accurately. Ignore cancelled instances. Place all-day context outside the timed countdown. Hide an expired countdown immediately. No anchor still gives a clear **Today** control. Distinguish an empty current calendar from one that is stale, disconnected or unreadable. Never claim the day is free from an unavailable source.
- The paper rises through the same scene. It contains the date, return affordance, the same priority and reason, one valid action, and a short chronological view of what follows. Show up to three items initially, then let the paper scroll or reveal the rest. Keep any further items discoverable. No agenda maintenance. No tap on a scheduled event can assert attendance by itself.
- A single completion is available for a real editable item. Use the existing action for the source item. Update the heading, reason, related light and journal from one state. Keep an **Undo** for that exact action even if the next priority has already surfaced. Undo restores prior status safely. A free interval or an observation has no completion button. If two devices disagree, show current truth and do not blindly undo another edit.
- The expanded dock is **Now · Direction · Pulse · Read · Year**. Now collapses in place. Provide direct access from Direction to existing Tower, Habits and Settings and from capture to Pulse history. Keep backup failure and retry reachable on every surface. Preserve all current keyboard shortcuts outside text entry, including the week lens. Honour explicit hash destinations, forward/back and the user's place when closing a detail. Don't push one history item per gesture frame.

### Direction, lights and Year

- Five stable internal areas in this order — **Health, Work, Family, Build, Self**. Labels can be renamed locally. Keep colour and identity stable across renames. Build covers both consequential projects and making something for fun. Work can have a protected morning and later scheduled calls. Time with family, curiosity, enjoyment, play and quiet rest stand on their own.
- Tap one light to see a plain account of this week, one dated reason, one relevant direction and a route to the source or correction. Show a short 7-day view and a 28-day view on demand. Link to the relevant yearly intention and existing Year view. No chart of five quotas. A single activity can support multiple areas without double-counting elapsed time or food.
- Let the owner record what **enough** means by area in plain language, optionally with a structured cadence, window or limit. Separate protected commitments from optional wishes and limits from targets. No obligatory setup. Keep metrics in detail and distinguish stated, observed, estimated and missing. Health detail can draw on recorded sleep, movement, nutrition, and user-defined boundaries. Do not infer wellbeing, physiological states or compliance from silence. An explicit report of ease or strain can qualify several areas. Never award points for being busy.
- Use a small number of discreet visual states, e.g. **unknown**, **some evidence**, **enough for now**, **explicitly needs attention**. No percentages or five-way score. Unknown still has a beautiful visible light. The reference beam heights are illustrative. Stable height bands and accessible names communicate state without a failure colour. A planned workout can appear in the explanation without becoming completed evidence.
- Year remains the longer view. Preserve existing themes, daily entries and week lens. Allow an intention per area to inform Direction. Blank dates stay blank. No cleanup flow. Read opens today's existing reading surface with preserved citations and return path. No new queue, unread counter or generation pipeline tonight.

### Contexts instead of a season picker

A season is an editable time-bounded influence. The user can express it in Pulse or create it directly in Direction. There is no hard-coded list of season names, no mutually exclusive mode, and no mandatory ordinary season. Without active context the person's normal preferences apply.

- Support any free label, start, optional end, local zone, affected areas or times, desired emphasis or protection, provenance and active/ended state. Use exclusive end instants. “Through Monday” includes Monday in the selected local zone. Keep original local dates for display. For an open-ended context, offer a visible, editable review horizon. A sensible initial assumption is fading soft influence over seven local days after its last explicit affirmation. Never silently expire a dated commitment. Document this tuning choice.
- Apply each context only to its scope. Combine independent influences. Resolve overlapping soft wishes by user pin, specificity, then recency with a deterministic tie break. Preserve fixed commitments. If two incompatible commitments really overlap, show the conflict and a single short choice. Never silently reschedule or cancel anything.
- Example fixture — a break with guests overlaps a project release. Protect the break, surface only a confirmed short sign-off when it matters, then return to the break. An evening study window can coexist untouched. Removing one influence leaves the others intact. Show active influences and their source under **Why now?** with edit, end and undo. No daily banner or recurring prompt.
- Voice-derived changes are reviewable proposals. One tap confirms or corrects. Without language services a compact structured chip or inline editor must supply the identical action. Never guess dates or meaning from keywords.

## 5. From facts to a direction

Use a small deterministic function and typed adapters. Reserve language interpretation for the existing authorised coding path. A network or LLM round trip must never sit between opening the app and seeing the current day. Suggested shapes below describe the boundary between workers. Keep the existing persistence format.

```ts
type Area = 'health' | 'work' | 'family' | 'build' | 'self'
type Evidence = {
  ref: string                    // stable source kind + source ID
  areas: Area[]
  observedAt: number             // source time in ms
  kind: 'confirmed' | 'reported' | 'planned' | 'estimated' | 'corrected'
  supersedes?: string
}
type Anchor = { ref: string, title: string, startMs: number, endMs?: number }
type Direction = {
  kind: 'commitment' | 'intention' | 'open' | 'conflict' | 'unknown'
  title: string
  detail?: string
  areas: Area[]
  reasonRefs: string[]           // dated, local, inspectable inputs
  actionRef?: string             // absent for a pure observation
}
type NowProjection = {
  localDay: string
  direction: Direction
  anchor?: Anchor
  later: Anchor[]
  calendar: 'current' | 'stale' | 'unavailable'
  lights: Record<Area, { state: 'unknown' | 'some' | 'enough' | 'attention', refs: string[] }>
  reevaluateAtMs: number
}
```

One projection feeds both views. Derive it from the active timezone, injected clock, preferences, goals, contexts, confirmed local evidence, relevant Tower items and the calendar mirror. Derive optional undo metadata from the last successful command. Keep the projection ephemeral. Re-evaluate on relevant source edits, sync completion, accepted corrections, local midnight, context boundary, foreground and minute ticks. Use local day boundaries rather than 24-hour subtraction. A fixed test clock belongs to the test harness only.

1. **Normalise.** Deduplicate by source identity, linked events and explicit supersession. Count observed facts once. Respect dismissals, tombstones and pending writes. A diary note about a future plan is never attendance. A scheduled meeting does not prove a workout, a meal or a productive morning. A missing calendar is unknown. Use a user-chosen timezone, initially the existing profile or device local zone.
2. **Separate horizon from urgency.** Resolve active time windows and the next scheduled anchor first. A real collision, explicit pin or time-sensitive confirmed obligation gets attention. Keep the next anchor visible independently. An item due later can fit now if its known duration and buffer fit before the next anchor. Never manufacture a due time, effort duration, opening or buffer. If it will not fit, surface the actual trade-off when necessary.
3. **Apply preferences.** Protect scoped contexts and the relevant part of the day. The optional work-morning lens covers consequential replies, team direction and one substantive piece of work. Let one brief Pulse or explicit action cover them together or separately. No mandatory checklist. A finished morning releases the afternoon. A cutoff ends routine suggestions. Keep verified obligations and later calls. No automatic blanket rollover.
4. **Compare like with like.** Use seven local dates including today and the preceding 21 within the same 28-day window. Compare like units and normalise for different durations only when evidence coverage warrants it. For example, compare weekly rates over complete observed periods, label partial coverage and omit sparse comparisons. Do not treat a blank day as zero. An explicit unmet preference can gently steer a free interval. Do not rank the least logged light as most deprived.
5. **Choose one result.** In a genuine open interval, respect the stated desire to rest, make, learn or be together. Give a broad direction when useful. If nothing warrants one, leave room. “Open until 16:00” requires reliable evidence of the next known anchor and sufficient calendar coverage. A neutral first frame with no source can say “Today” with the date and no invented event. A new or opaque day must never demand account linking or show fake achievement.
6. **Be able to explain it.** One short reason, source date and route to correction on tap. Explanations describe real evidence and confidence. Use stable ordering by explicit priority, known deadline and stable ID to avoid churn. Do not mutate source records or call a service during selection.

## 6. Pulse is the fast way in

**The default action is voice.** Use the same capture affordance from the lake and paper. One tap begins on a user gesture, another stops, with clear active state, cancel and accessible text alternate. Use a small recording sheet, no full conversation or personality. A person may also type, use keyboard dictation or tap one explicit action. No mandatory classification or review for every ordinary text note.

- Detect secure context, audio capabilities, supported MIME and permission at use time. Never request mic access at startup. Test iOS audio types and interruptions. Stop tracks and release handles on completion, cancel and unmount. No ambient recording. If a genuinely available transcription path can operate with the owner's permission, use it and show a correctable transcript. Never assume browser recognition is local or silently send audio to a provider.
- Where a safe recogniser is unavailable, let the user choose keyboard dictation immediately or retain a short local recording for replay, transcription or explicit discard. Be truthful about the state. A recording is not a transcript. Handle blocked permission, offline, zero-length audio, storage exhaustion, calls, backgrounding and retry. Do not display a successful save before the corresponding local write is durable.
- Keep any pending audio only in device IndexedDB, bounded by duration, size and retention, with a recovery surface. Provide a way to delete it. Keep it out of the journal, Git, caches, analytics, errors and logs. Discard after durable accepted transcript or explicit discard. Never discard a failed pending note silently. Persist a pending ID and reconcile it after a crash to prevent duplicates. Avoid uploading audio when typed input suffices.
- Use the current Pulse write and coding path for the final text. Keep original capture time across retries, show the new note immediately after durable local enqueue, and let corrections supersede stale interpretation. Preserve the text if enrichment fails. A confirmed text note never waits for AI. Do not convert arbitrary content into executable commands.
- Existing coding can suggest a fact, context, completion, claim, vocabulary item or change. Validate a strict structured response. Bind the suggestion to a source revision. Reject stale replies. Explicitly accept consequential actions, including closing a Tower item, changing a goal, creating an external handoff or confirming attendance. Retry, dismiss, adjust and undo must work without double-writing. Never write a second fact for the same accepted proposal.
- Preserve nutrition handling, corrections, unknown quantities, stated versus estimated values and partial totals. Keep one glanceable number where appropriate, with detail and provenance one step deeper. Do not replace uncounted food with zero. Avoid retroactive coding charges. Configure any runtime model independently of the coding agent. No account or monthly allowance is assumed.

## 7. Integrate with this repository

Prefer small focused modules and the existing conventions. Concrete file names for new work are suggestions. Inspect actual signatures on this branch. Do not rewrite the app, rebuild its storage layer, create a competing task system or add another router.

| Inspect | Implementation responsibility |
|---|---|
| `src/App.tsx`, `src/hooks/useNavigation.ts`, `src/hooks/useKeyboardShortcuts.ts`, `src/components/Layout.tsx`, `src/types/` | Add Now and Direction through existing types and hash handling. Preserve explicit Tower, Pulse, Habits, Year, Settings, Read path grammar and citation landing. Keep ViewBoundary and backup status. Handle in-place journal state, sheet precedence and Back without trapping the user. |
| `src/index.css`, `tailwind.config.js`, `src/store/ThemeContext.tsx`, `index.html`, `vite.config.ts`, `src/main.tsx` | Apply daylight tokens before paint. Reconcile installed-app splash, theme-colour, icon and default background. Import the locked WebP and fonts from src/assets/lakeside without conversion. Current precache globs miss webp and woff/woff2. Verify the production manifest and offline assets. Keep the explicit worker registration, existing base path and update policy. Never cache private API responses in the service worker. |
| `src/hooks/useCalendar.ts`, `src/lib/calendar.ts`, `src/lib/calendarSync.ts`, `src/lib/ledger.ts` | Use the existing mirror and freshness information. Reuse time-zone helpers, span closing, event claims, dayNutrition and weekly calculations. Prevent double counting across sources. Never block journal sync with a calendar refresh. |
| `src/views/TowerView.tsx`, `src/store/AppContext.tsx`, `src/services/data.ts` | Reuse manual item transitions, undo semantics and provider refreshes. Preserve waiting, held, archived and existing task behaviour. An expected reply or effort category alone does not establish a hard due time or exact minutes. Keep new commitments explicit. |
| `src/views/PulseView.tsx`, `src/hooks/usePulses.ts`, `src/lib/pulse.ts`, `src/services/coder.ts`, `src/services/claude.ts` | Use existing capture, read validation and enrichment boundaries. Review `readPulseRows`, revision checks, `SWEEP_MIN_INTERVAL_MS` and the `catchUpCoderRev` call in AppContext. Preserve billing and revision guards. No schema bump that causes an unrequested historical recode. Do not quietly change the runtime model. |
| `src/lib/entities.ts`, `src/lib/journal.ts`, `src/lib/db.ts`, `src/lib/sync.ts`, `src/lib/github.ts` | Extend only via the established validators, stable identifiers and data API. Test backward reads and unknown entity handling. Avoid schema changes where possible. New stores need a versioned additive upgrade, failure, rollback and old-tab tests. Keep working data in IndexedDB and durable owner changes in the existing journal. |
| `src/views/HabitsView.tsx`, `src/views/YearView.tsx`, `src/views/ReadView.tsx`, `src/views/SettingsView.tsx` | Preserve existing access and functionality. Use compatible theme and return navigation. Include simple area names, cutoffs and context editing. No mandatory wizard. Document new behaviour and the scoped exceptions in the app's active docs when implemented. |

**Persistence contract**

- Preserve the seven-field event envelope, ordering by `(ts, device, seq, id)` using code-unit order, field-wise last-writer wins and tombstone semantics. No locale sort for IDs, snapshot authority, destructive import, journal compaction, silent dedupe of distinct reports or change to fold semantics.
- Enqueue before touching the live session. Keep pushes before pulls in the same serial queue. Preserve Web Locks, conditional writes and conflict retries, pending outbox on failure, cold restore of all months, warm current and previous months, post-fetch session reset and a truthful last backup status. Never falsely imply local-only state is backed up.
- Keep persistent intentions, manual area associations and context edits in additive entities with stable IDs and typed validation only where the existing shapes are insufficient. Store references and minimise duplicate private payloads. Device configuration and secrets stay local in their existing approved stores. No browser localStorage anywhere in src, even comments. Keep TypeScript erasable syntax, strict validation and the repository rule against regex, vocabulary matching and natural-language heuristics. Bundle dependencies locally, no external scripts, fonts or CSS. No telemetry.
- The user's real configuration belongs outside the public tree. Offer a validated, versioned, preview-before-apply settings import for area aliases, time windows, local goals and temporary contexts. Display only changed settings, support cancel and undo, exclude secrets and arbitrary actions. Test with a fictional file. Keep a device-only profile device-only unless the owner explicitly saves information as durable intentions. No silently seeded personal values. Distinguish profile data, demo data and the actual owner's records.

## 8. Boundaries for external tools and Cloudflare

First deliver a useful disconnected experience. Then implement the smallest actual exchange that works without inventing an endpoint. A live integration is complete only after an authorised end-to-end round trip. Mark an adapter or local test honestly.

1. **Manual handoff.** Offer a compact human-readable day or week summary on explicit request in Direction. Preview the included areas, date range, known commitments, uncertainties and optional question. Omit raw private notes, work content, recipients and calendar titles by default. Let the owner remove lines. Use native Share or Copy with a fallback. The owner chooses the assistant. Capture cancellation accurately. No invisible export or fake “sent”.
2. **Two-way contract.** The assistant can supply confirmed anchors, deadlines, corrections and temporary constraints. Meridian can offer an approved summary or a follow-up request. The assistant remains responsible for execution and receipts. Define a versioned envelope with stable origin ID, source revision, type, occurrence time, zone, expiry, correlation ID and minimal typed payload. Validate size and allowed fields. Inbound preview, explicit approval and idempotent apply. Ignore duplicates, older revisions, expired items and echoes. Preserve an explicit cancellation across a replay. On ambiguity show one choice. Exercise with synthetic adapters and offline replay. Never ingest raw mail, spend or a full calendar.
3. **Cloudflare proof.** If capacity permits, add a separate, disabled Worker and contract tests outside the browser runtime. Use mocks locally, the same envelope, explicit identity checks, strict allowed origins, scope and size, replay handling, bounded retries, rate/cost limits and redacted errors. Document configuration names only, required secrets, retention, rollback and the exact CSP and routing change that future activation would require. No plaintext long-lived credential in client code, no new permanent database of personal data, no public unauthenticated relay. No provisioning, paid AI calls, deployment, DNS edits or accounts. Keep production functional when the Worker is absent.
4. **Later.** New one-minute Read pieces with voluntary continuation into ChatGPT or Claude, richer coaching, activity imports and connected chess history can use these seams after review. Do not build a new subscription or memory system. No screen pretending a connector is live.

## 9. Stop condition

Run [all acceptance checks](ACCEPTANCE.md). Prioritise verified core journeys and repair defects over speculative extras. Commit and push only the reviewed branch, verify its remote SHA and leave a phone-readable morning report at `docs/meridian-2027/review/REPORT.md` with genuine screenshots or specific reasons for unavailable evidence. The report is produced during implementation. Keep a reversible escape to the existing Tower and a documented code rollback that never erases user data. No merge, release or live infrastructure change is part of this assignment.
