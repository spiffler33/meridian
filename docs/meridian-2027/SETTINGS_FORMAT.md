# Meridian 2027 · Private settings file

What an area is called, when a morning is protected, what "enough" means and which break is running are
the owner's business. This repository is public. So that configuration lives in a file the owner keeps
somewhere private, and hands to the app through a preview.

- Fictional example: [examples/settings.example.json](examples/settings.example.json). A lantern maker
  who does not exist. The tests read that file, so it cannot drift from the parser.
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
places hold, so the edit would be stored and never seen. The preview marks that row `blocked` and says why.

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
| `id` | yes | Yours to choose, up to 200 characters. Keep it stable. |
| `area` | yes | One of the five. |
| `kind` | yes | `commitment` (protected), `wish` (optional) or `limit` (a ceiling, never shown as a target). |
| `text` | yes | Plain language, up to 500 characters. Shown, never parsed. |
| `cadence` | | `{ "count": 3, "per": "week" }`, at least. Not on a `limit`. |
| `limit` | | `{ "max": 2, "per": "week" }`, at most. Only on a `limit`. |
| `window` | | As above. |
| `counts` | | Which evidence counts: exact `activities`, `habits` or `domains`. None means anything in the area. |
| `intentionYear` | | The year this is the area's yearly intention for, 1900–2200. |
| `active` | | `false` pauses it. |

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
the file and the preview will show it going. Two things are not in the file because they are not
settings: when a context was last affirmed, and whether it was ended. Importing never restarts a context
the owner ended.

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
