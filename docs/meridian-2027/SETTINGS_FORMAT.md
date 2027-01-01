# Meridian 2027 · Private settings file

What an area is called, when a morning is protected, what "enough" means and which break is running are
the owner's business. This repository is public. So that configuration lives in a file the owner keeps
somewhere private, and hands to the app through a preview.

- Fictional example: [examples/settings.example.json](examples/settings.example.json). A lantern maker
  who does not exist. Habits, one of each kind: [examples/settings-habits.example.json](examples/settings-habits.example.json).
  A whole profile, five yearly intentions and twelve habits with every field in use:
  [examples/settings-complete.example.json](examples/settings-complete.example.json). The tests read all three, so they cannot drift from the parser.
- Code: `src/services/settingsImport.ts`. Tests: `src/services/settingsImport.test.ts`.
- **Never commit a real one.** Not here, not in a fixture, not in an issue.

## What an import does

1. **Read.** `parseSettingsFile(text)` checks every value by type and range. One pass reports everything
   wrong, each by path: `goals[0].cadence.count must be a whole number from 1 to 1000`. A message names
   the rule and never repeats the value.
2. **Preview.** `previewSettings(settings, target)` lists only what would *change*, as finished text:
   path, label, before, after. Closing the preview is cancelling. Nothing has been written.
3. **Apply.** `applySettings(settings, target, selected?)` applies all of it, or the ticked paths.
   The way back is stored first. The journal side is one commit: it lands whole or not at all.
4. **Undo.** `undoLastImport()` puts back exactly what the last import replaced. Anything changed since,
   here or on another device, is left alone and named.

**It adds and updates. It never deletes.** A goal missing from the file is a goal the file says nothing
about. Records are matched by `id`, so importing the same file twice writes nothing the second time.

### Where it goes

| Target | What happens |
|---|---|
| `device` | Kept in this browser's IndexedDB only. Not one journal event, no backup, no other device. A preference here outranks the journal's, one entry at a time. |
| `journal` | Ordinary synced data. A record that was private until now moves across, and its row in the preview says so. This is the explicit save the private tier waits for. |

A goal or context already in the journal cannot be edited privately: the journal's copy wins an id both
places hold, so the edit would be stored and never seen. The planner marks that row `blocked`.

The screen previews the place that is chosen, and looks again when the choice changes. What the chosen place
cannot take is never drawn as a change: it is named under "Already in your journal", and the line after an
import names it again. Where the file would change anything the journal already holds, the screen opens on the
journal; otherwise it opens on this device. Importing the same file into the same place twice offers nothing.

Your other devices do not show device-only goals until the file is imported there too. Ticks are ordinary
journal events under each goal's id, so nothing recorded is lost, and it appears once the goal does.

A device-only profile is only as durable as the browser's storage. Clearing site data removes it. Keep the file.

## The file

```json
{ "format": "meridian.settings", "version": 1 }
```

Those two are required and exact. Everything else is optional. A field left out changes nothing.

| Field | Value |
|---|---|
| `timeZone` | An IANA zone this device knows, e.g. `"Pacific/Auckland"`. Every local day is computed in it. |
| `labels` | Names for any of `health`, `work`, `family`, `build`, `self`. Up to 60 characters. Colour and order never move. |
| `mappings` | Tables from a label a machine already produced to a list of areas. See below. |
| `workMorning` | The optional work-morning lens, or `null` for none. |
| `openContextFadeDays` | How many local days an open-ended soft context keeps influencing after it was last affirmed. 1–366. The app's default is 7, a tuning choice rather than a finding. |
| `weekStart` | The ISO weekday weeks start on, 1 = Monday to 7 = Sunday. Weekly targets, ceilings, runs and the calendar all use it. The app's default is 1. |
| `weights` | How much each importance counts for inside one area: any of `essential`, `important`, `nice`, each above 0 up to 100. The app's own are 5, 3 and 1. What is given is the whole table; one left out of it keeps the app's own. `null` goes back to the app's. Nobody needs this to start. |
| `goals` | A list. See below. |
| `contexts` | A list. See below. |

### `mappings`

`domains` and `activities` are the coder's own labels on a note. `calendars` are calendar names as the
mirror reports them. `habits` are habit ids. Each is matched **whole and case-sensitively**: these are
lookups in a table, never rules over what somebody wrote.

An activity outranks its domain. An empty list is an answer, "supports no area", and stops the search
there. Entries are merged one at a time, so an empty table changes nothing.

### `workMorning`

```json
{ "enabled": true, "window": { "startMin": 510, "endMin": 750, "days": [1, 2, 3, 4] },
  "parts": [{ "id": "orders", "label": "Answer lantern orders" }] }
```

`enabled` is `true` unless it says otherwise. `window` is minutes from local midnight, 0–1440, end exclusive and later than the start. `days` are ISO
weekdays, 1 = Monday to 7 = Sunday; leave them out for every day. The end is the cutoff: routine
suggestions stop there. Up to 12 `parts`, with distinct ids. None of them is a checklist.

### `goals[]`

| Field | Required | Value |
|---|---|---|
| `id` | yes | Yours to choose, up to 200 characters. Keep it stable. `work-morning` is taken: the app uses it for the row the work morning has in the Work light, and refuses a goal with that id. |
| `area` | yes | One of the five. |
| `kind` | yes | `commitment` (protected), `wish` (optional) or `limit` (a ceiling, never shown as a target). |
| `text` | yes | Plain language, up to 500 characters. Shown, never parsed. |
| `cadence` | | `{ "count": 3, "per": "week" }`, at least. `per` is `day`, `week` or `month`. May carry a `unit`, below. Not on a `limit`. |
| `limit` | | `{ "max": 2, "per": "week" }`, at most. `max` may be 0. May carry a `unit` and a `cap`, below. Only on a `limit`. |
| `window` | | As above. |
| `counts` | | What else counts toward it, by exact name: `activities` and `domains` as the coder labels them, and `habits`, the ids of old checklist habits. This is how an old habit's ticks become this goal's history. |
| `intentionYear` | | The year this is the area's yearly intention for, 1900–2200. |
| `active` | | `false` pauses it. |

#### What makes a goal a habit

All optional. A goal is a habit, with a circle, a month and a run, when it has a `cadence`, a `limit`, a `measure`, `days`, `outcome: true`,
or `sources` that allow something. A goal with none of these is a sentence, and is shown as one.

| Field | Value |
|---|---|
| `name` | A short name for its row, up to 60 characters. `text` stays the sentence. |
| `aliases` | Up to 12 other names the owner uses for it, each up to 60 characters. Given to whatever reads a note; never matched by the app. |
| `importance` | `essential`, `important` or `nice`. Counts inside its own area only. Left out, it is treated as `important`. |
| `days` | ISO weekdays it is asked on, `[1, 2, 3, 4, 5]`, in any order. Any other day is a day off. Not an empty list. |
| `measure` | What one day has to come to before it counts: `{ "unit": "metres", "atLeast": 2 }`, `{ "unit": "pages", "atMost": 40 }`, or both bounds. |
| `outcome` | `true`: doing it is the whole of it. Asked once, or on each of `days` where there are some. |
| `sources` | `{ "manual": true, "pulse": "direct" }`. Either one alone will do; the other is then `true` or `ask`. `manual` is the circle. `pulse` is what a note may do: `off`, `ask` (offer one confirmation) or `direct` (check it, with an undo). Left out of a habit, it is `true` and `ask`. |
| `startDay` | The first day it is asked, `YYYY-MM-DD`. |

**Units.** `unit` goes inside `cadence`, `limit` and `measure`, up to 24 characters.

- Left out, or `"times"`: occurrences. Two sessions in one day are two.
- `"days"`: different days. Two sessions in one day are one.
- Anything else (`"hours"`, `"pages"`) is an amount, and may have decimals. It is compared only with figures in exactly that unit. Nothing is
  converted. Three units can be filled from the coder's labels, for a goal whose `counts` names them: `"minutes"`, `"kcal"` and `"proteinG"`.

`times` and `days` are whole numbers from 1 to 1000 (`max` from 0). Amounts go up to 1,000,000. A `measure` takes amounts only.

**`cap`**, on a `limit` only, is a brightness from 0.3 to 1 the area's light may not go above while the limit is broken. It lets go when the day, week
or month ends. Off unless given.

**With no number at all**, a habit is counted when it happens: it has days, a month and a run, and is never weighed. To have that, give it
`sources` and nothing else:

```json
{ "id": "example-whistle", "area": "self", "kind": "wish", "text": "Practise the tin whistle", "name": "Whistle",
  "sources": { "manual": true, "pulse": "direct" } }
```

**None of something, each day**, is a limit of 0 a day. Its run is its clear days:

```json
{ "id": "example-glue", "area": "self", "kind": "limit", "text": "No glue pots left open", "name": "Open glue pots",
  "limit": { "max": 0, "per": "day" } }
```

### `contexts[]`

| Field | Required | Value |
|---|---|---|
| `id` | yes | As for a goal. |
| `label` | yes | Free text, up to 60 characters. There is no list of kinds. |
| `heading` | | A broad direction to show while this is what the moment is about. Your words. |
| `startDay` | yes | `YYYY-MM-DD`, included. |
| `endDay` | | The **last included** day. `2027-02-08` contains all of the 8th; the influence ends as the 9th opens in `zone`. `null` or absent is open-ended. |
| `zone` | | The zone those dates are meant in. Defaults to the one the context already has, then the file's `timeZone`, then the profile's. |
| `areas` | | What it touches. Empty is the whole day. |
| `window` | | Narrows it to part of the day or week. |
| `effect` | yes | `protect`, `emphasise` or `ease`. |
| `strength` | | `soft` (default) or `commitment`. |
| `pinned` | | Above other soft influences. |

Inside a goal or a context, a field left out is a field the record does not have. Remove `cadence` from
the file and the preview will show it going.

The habit fields are the exception, because older files have never heard of them: `name`, `aliases`, `importance`, `days`, `measure`, `outcome`,
`sources`, `startDay`, and `unit` and `cap` inside a cadence or a limit. **Left out, each stays as the goal has it. `null` takes it off.** So a
file from before they existed imports exactly as it did, and never turns ten hours into ten times. An export writes every one of them, as
`null` where there is none, so importing it puts the goal back exactly. Nothing is ever overwritten without its own line in the preview.

Two things are not in the file because they are not
settings: when a context was last affirmed, and whether it was ended. Importing never restarts a context
the owner ended.

## What happens to a field this build does not know

It is listed by its path at the top of the preview, above what would change, under "Not read". It is not stored, guessed at or acted on, and
the rest of the file is read as if it were not there. So a misspelt `importence` is seen before anything is applied. Every field on this page is
read; a test fails the build if one the app knows is ever missing from that list.

A value that is wrong is different. It stops the file: nothing is applied, and every wrong value is named with its path and what is allowed.

## What a file cannot do

- **Carry anything but settings.** A field this build does not know is listed back by path and dropped.
  It is not stored, shown as a setting, or acted on.
- **Make the app act.** There is no field for code, an address to fetch, a token, a command, a
  completion or a message.
- **Say something happened.** Nothing here becomes evidence.
- **Be enormous.** 100,000 characters, 200 goals, 200 contexts, 500 entries a table.

## Export

`exportSettings()` returns the current profile in this format, both tiers together. It is built field by
field from the tables above, so it cannot carry a token, an API key, a note or a calendar entry. Defaults
are left out, and so are contexts that are over. Whatever the app lets the owner save, an export can hold and
an import can read back: the limits are one list, in `src/lib/directionRows.ts`.

It *does* hold whatever private wording the owner put in. Treat the file accordingly.
