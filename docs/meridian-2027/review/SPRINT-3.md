# Sprint 3 · Settings and Pulse

2 January 2027 · [Previous build](https://github.com/spiffler33/meridian/tree/7aedb6670bcf42b207d08214d5c2f158e3e9f343) · [Settings](https://meridian.spiffler.xyz/#view=settings)

Open Settings to see the day, the selected Pulse provider and the state of this device’s journal. A setup form only appears after a choice. The day row uses the actual area name, days and cutoff. Calendar, reading, assistant exchange, display and device preferences live in Advanced.

| Previous Settings | New Settings | Pulse with one key |
| --- | --- | --- |
| ![Previous long form](sprint-3/before.png) | ![New short list](sprint-3/settings.png) | ![Pulse detail](sprint-3/pulse.png) |

These are production browser renders at 393 × 852 CSS pixels, with a synthetic key, no connected journal and no saved work window. A connected device shows different summaries.

## A recording stays one note

- OpenAI handles audio and the saved text with a single device key. With Claude selected, Pulse takes typed notes. A sole saved key is selected automatically unless AI was paused. With both, choose once. No provider substitution on failure.
- After recording, use **More → Retry transcription** to send the same clip again. Compare it with the current draft. **Keep my edits** leaves the draft untouched. **Use new transcript** replaces the draft. Both leave saving to the owner. A repeat request can incur a new API charge.
- The same choice works for recordings kept in history. Opening the editor cancels a pending transcription. Setting up a key beside an existing recording leaves it local until the owner requests words.
- Saving comes before interpretation. Existing rules for manual checks, direct entries, confirmation and undo still apply. A missed day can stay blank. No re-import or credential migration is required.

## Backup and recovery

Sync & backup shows the last successful push, pending changes and the latest failure. Saving a token alone never establishes a successful backup. Retry handles a failed push. **Sync now** checks for remote entries and flushes local changes. A device that first saw an empty remote now fetches older files missing locally. A successful upload checks for edits queued while it was waiting. A failed batch stays queued. The failure and its reason are stored together so a reload cannot separate them.

## Evidence

The release uses the project lockfile, the Node 22 build, TypeScript, ESLint, the locked-asset check and a whitespace check. The lake painting, all three fonts, service worker precaching and network policy are preserved. No new runtime dependency or journal schema.

- The recorder tests deliver the final piece 1,999, 2,001 and 2,500 ms after Stop. A stalled recorder keeps the available audio with an incomplete warning. The app does not automatically send an uncertain ending.
- Chromium used a fake microphone, the browser recorder and intercepted HTTP responses. A single synthetic recording stayed open for six seconds, uploaded only on Stop and produced one saved entry. After the two proposed changes were confirmed, the habit had one confirmed day, its light brightened, Year showed the day, and a work window ending at 14:00 opened up while the 18:30 call remained.
- Settings was exercised in Chromium and WebKit at 320, 393 and 430 CSS pixels, including larger text, reduced motion, keyboard, Back, cold reload and a saved key. Offline writes and recovery used a disposable journal.
- The broader run covered ten Playwright suites. The full historical browser matrix was outside this run. An earlier version missed a historical file in the new-device case. The regression passed on both engines after the sync change. The sync tests include a second edit while the first upload is pending and wait for the local acknowledgement after the mock server observes a PUT. No production timing threshold was relaxed.
- See [the browser flow](../../../e2e/acceptance/voice-words.spec.ts), [phone and sync tests](../../../e2e/acceptance/sprint3.spec.ts), [queued recording tests](../../../src/pulse/KeptRecordings.test.tsx) and [sync regressions](../../../src/lib/sync.test.ts).

### Physical iPhone check still open

No live provider, real key, personal data or physical device was used. Browser tests establish app behavior only. In Safari and again in the Home Screen app, try a short clip, a longer ramble and a phrase with a five-second pause. A fictional sample is “I read for fifteen minutes … actually fifty. I didn’t swim. I might cycle tomorrow.” Stop immediately after the last word. Also try an invented name and a language switch.

Compare playback with the editable words. Check the first and last phrase, number, correction and negation. If the sound is complete and the text is wrong, retry it under More. Discard fictional clips. On a true entry, check what Save offers before accepting it. A plan for tomorrow should stay a plan. Record results separately for each iPhone surface without committing a recording, transcript or key.

## Cloudflare decision

The optional text reader in [worker/interpret.ts](../../../worker/interpret.ts) and the separate exchange proof in [worker/relay.ts](../../../worker/relay.ts) have no audio route. This sprint leaves both alone. A future managed setup would need an authenticated same-origin [route](https://developers.cloudflare.com/workers/configuration/routing/routes/) on a proxied hostname and a [Worker secret](https://developers.cloudflare.com/workers/configuration/secrets/) for the upstream key. Authenticate the caller, bound size and duration, disable payload logging and provide an off switch. Enforce a separate spend limit because the [rate limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) is approximate and local to a Cloudflare location. Keep journal sync independent. No Worker, DNS, credential or account changes were made here.

## Rollback

Revert the Sprint 3 commit on the app branch and let Pages publish the previous app. Keep the device data, pending audio and private journal intact. Verify the earlier asset manifest and reopen when idle. There is no data conversion to reverse.
