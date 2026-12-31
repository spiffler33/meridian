# Meridian 2027 · Assistant exchange

**What has been proven: the contract, on this side of it, against made-up counterparts.**
No message has ever gone from Meridian to a real assistant, or come from one. There is no connection to
switch on tonight. What works is what the owner carries by hand: paste a list in, share or copy a summary out.

| Path | Level | What was exercised |
|---|---|---|
| Paste or file in, share sheet or clipboard out (`ManualAdapter`) | Contract-tested | The parser, the inbox and the outcomes, with stubbed `navigator.share` and clipboard. Not a real share sheet, not a real phone. |
| A made-up assistant (`SyntheticAdapter`) | Contract-tested | A scripted conversation: outage, delivery, the same delivery again. |
| A relay (`CloudflareAdapter`, `src/exchange/cloudflare.ts`) | Contract-tested against mocks, **disabled** | A refused key, an absent relay, a busy one. It has never reached a network. Nothing in the app imports it and a test holds that to be so. |

A live integration is finished only after an authorised round trip, end to end. That has not happened.

Code: `src/exchange/`. Fictional examples: [examples/exchange.example.json](examples/exchange.example.json),
which the tests read.

## Who owns what

The assistant owns logistics: bookings, mail, expenses, reminders, follow-ups, and saying that something
was carried out. Meridian owns direction. So what crosses is small. Inward: a confirmed time, a deadline,
a correction, a temporary constraint, a cancellation. Outward: a summary the owner approved line by line,
or a question.

**Nothing inbound applies itself.** An accepted item can add something due, show a fixed time, or shape a
stretch of days. It cannot complete anything, assert that anything happened, change a goal, or make a fixed
commitment on the owner's behalf.

## The envelope

One JSON object, or a list of up to twenty.

```json
{
  "format": "meridian.exchange",
  "version": 1,
  "origin": "demo-assistant",
  "originId": "return-the-borrowed-oar",
  "revision": 1,
  "type": "deadline",
  "occurredAt": "2027-02-01T10:21:00+13:00",
  "zone": "Pacific/Auckland",
  "expiresAt": null,
  "correlationId": null,
  "payload": {
    "title": "Return the borrowed oar",
    "dueAt": "2027-02-04T17:00:00+13:00",
    "estimateMin": 20,
    "areas": ["build"]
  }
}
```

| Field | Rule |
|---|---|
| `format`, `version` | Exact. Another version is refused rather than half-read. |
| `origin` | One stable name per source. Lowercase letters, digits, `-`, `_`, `.`; up to 40. `meridian` is ours, and anything arriving under it is an echo. |
| `originId` | The source's own stable id for the **item**. Up to 120 characters, no spaces. With `origin` it *is* the item, across every version. |
| `revision` | A whole number that rises whenever the source changes the item. A timestamp will do. |
| `type` | Below. |
| `occurredAt` | When this came to be, by the source's clock: when the ferry was booked, not when it sails. Orders two corrections. |
| `zone` | The IANA zone the source means its local days in. |
| `expiresAt` | Optional. After this it is not worth telling anyone. |
| `correlationId` | Optional. Ties an answer to the request it answers. |
| `payload` | By type. Nothing else. |

Every instant carries its offset (`+13:00` or `Z`). `2027-02-04T17:00:00` alone is refused: five o'clock where?

### Inbound payloads

| Type | Payload | Becomes |
|---|---|---|
| `anchor` | `title`, `startAt`, `endAt`, optional `areas`, optional `eventId` | A fixed time beside the calendar's own. A plan, before and after. `endAt` is required, because without it somebody would have to invent a length. `eventId` is the calendar mirror's id for the same event; when that event is on the mirror too, it is shown once, from there. |
| `deadline` | `title`, `dueAt`, optional `estimateMin`, optional `areas` | Something due, with a completion and an undo. Minutes only where the source states them. |
| `constraint` | `label`, `startDay`, `endDay`, `effect`, optional `heading`, `areas`, `window` | A context in Direction, always `soft`, editable and endable there. `endDay` is the last included day. It must end, within 92 days. |
| `correction` | `target`, `targetRevision`, `changes` | Lays `changes` over an earlier item. Allowed changes: `title` on any; `startAt`, `endAt` on an anchor; `dueAt`, `estimateMin` on a deadline; `startDay`, `endDay` on a constraint. |
| `cancel` | `target`, `targetRevision` | Takes the item away, up to and including that revision, and keeps it away. |

### What may not come in

The validator is an allowlist at every level. **An unknown field is an error**, not something to skip,
because the interesting extras are exactly the ones that must not arrive: a mail body, an amount, a guest
list, an address to fetch, an action to perform. A title is one line of up to 120 characters. An envelope is
at most 4,000 characters, a batch 20 items and 40,000 characters. That is a day of changes and nowhere near
a calendar.

Errors name the path and the rule. They never repeat the value. One bad entry does not lose the others.

## What happens to an item

`previewInbox` turns a batch into rows. `classifyInbox` decides what each one is, from the receipts already
held and a clock. It is pure and applies nothing.

| Verdict | When | Offered? |
|---|---|---|
| `new` | Nothing here knows of it. | Yes |
| `superseding` | A later revision of something accepted or set aside. | Yes, beside what it replaces |
| `ambiguous` | Two readings are possible. | One question, two answers |
| `duplicate` | The same revision again, or a correction that changes nothing. | No |
| `stale` | An older revision, a correction to a version that has moved on, or a correction older than one in place. | No |
| `expired` | Past `expiresAt`, or an anchor or constraint that is over. A missed deadline is still owed, so it is not. | No |
| `echo` | Our own words come back. | No |
| `cancelled` | A replay of something its source took back. | No |

Questions are asked for: a later version of something cancelled ("Put it back?"); a change to something the
owner finished ("Open it again?"); an item that has become a different kind of thing; two different versions
under one revision; and a correction with nothing here to correct, which can only be set aside.

**Accepting** (`applyInbound`) judges the item again at that moment and writes its receipt and its effect in
one commit. Accepting twice writes once and answers `already`. An `ambiguous` item needs its answer:
`{ answer: 'accept' }`. **Declining** (`dismissInbound`) records that it was seen, and none of its words.
Declining a later version keeps the one already accepted.

The receipt is an `exchange` record in the owner's journal, under `<origin>:<originId>`, holding the highest
revision acted on. It is what makes a retransmission arithmetic instead of a guess, on both devices.

**A cancellation outlives its item.** Its receipt is never removed, so an old message resent next month
finds it. A cancellation that arrives before the thing it cancels is kept under that thing's name, and is
waiting when it turns up.

## Out

`buildHandoff(input, { span: 'day' | 'week' })` returns lines, the text they make, and a `summary` envelope.

By default it says dates, areas by their standard names, on how many days something was recorded, that
*something* is due at a time, that *a* fixed time exists, and what is not known. It leaves out every word the
owner wrote or a calendar holds: notes, titles, people, context names, and the owner's private names for
their areas.

- **Take a line out** (`removed`) and it leaves the text and the envelope together.
- **Put a line's words back** (`revealed`), one line at a time. `withheld` shows the owner what they would be.
  The envelope never carries words, even then.

`buildRequest` makes a question of up to 280 characters. An answer carries its `correlationId`.

`shareText` offers the text to the system share sheet, or copies it. It answers `shared`, `copied`,
`cancelled` or `failed`. Closing the sheet is an answer, so nothing is copied behind it. **There is no
"sent".** The app cannot know that, and does not say it.

## What a source has to do

1. Pick one `origin` and keep it.
2. Give each item one `originId` for its whole life, and raise `revision` on every change.
3. To take something back, send a `cancel` naming the item and its latest revision. Silence is not a cancellation.
4. Send again freely. Repeats are ignored.
5. Send only what is confirmed, and only the fields above.

## Not here

No reading of mail, no expenses, no calendar import, no contacts, no scheduled or automatic delivery, no
push, and no memory of what was said beyond the receipts. A relay, its limits and what switching one on would
take are in [CLOUDFLARE.md](CLOUDFLARE.md).
