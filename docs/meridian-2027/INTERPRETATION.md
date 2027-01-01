# Reading a note

The owner says something once, and it can hold several facts. This is how those
words become facts, who may read them, what leaves the device, and how the
reader that runs on a server of the owner's own would be switched on.

**Status.** Everything here is built and tested against stand-ins. No reader has
ever been asked anything for real. Nothing is deployed, no account or key has
been made, and the page's Content-Security-Policy is unchanged. Nothing is
switched on by default, and with nothing on, nothing is sent.

| File | What |
|---|---|
| `src/interpret/` | The contract, the checks and the plan. Pure: no clock, network or storage |
| `src/services/interpretation.ts` | When a note is read, and what is done with the answer |
| `src/services/interpretationProviders.ts` | What can be chosen, and what was |
| `src/services/interpretationRelay.ts` | The app's half of the owner's own service |
| `worker/interpret.ts` | The service's half. Not to be confused with `worker/relay.ts`, the proof for the assistant exchange |
| `src/services/interpretationClaude.ts` | Claude, asked from the page. Can be deleted by itself |
| `src/pulse/InterpretationSettings.tsx` | The choice, in Settings |

## The contract

1. The note is saved first. It owes nothing to what follows.
2. One request goes out for that wording. A reader answers with what the words
   say: observations, intentions, parts of the work morning, a stretch of days,
   a change to something undertaken. Code never looks at the words.
3. The answer is checked against the request and against the note as it is at
   that moment. An answer about another note, about words since corrected, or
   about a note since deleted, changes nothing. A statement that cannot be true
   is refused and never repaired.
4. What is clear is recorded, for habits whose owner lets notes do that
   (`sources.pulse: 'direct'`), and the sheet shows each with its own undo. For
   the others it is offered. At most one question is asked. Anything that is not
   a habit (the morning, a stretch of days, a commitment) waits for a tap.
5. What is recorded belongs to the note. Correcting or deleting the note takes
   back exactly that. A tap made by hand for the same day stays.

A plan is never something done. A person who is named is never proof of time
spent. A day nobody named is never filled in.

## When a request is made

- Once when the owner saves a note: in the capture sheet, or typed or corrected
  on the Pulse page. Once more for each tap on "Try again", or on "read it" beside
  one line in Pulse history, which is how a note saved with no connection is read
  later. Words that have been answered are not sent again while the app is open.
- Never for opening or reloading the app, a sync, looking through history, a note
  from another device, a note that failed to save, or a transcript not yet saved.
- No automatic retry, for any reason. A failure says its kind and the note stays.

**The coder is a different job.** With a Claude key saved, `coder.ts` labels each
note for the ledger. It is unchanged. With a reader on as well, a saved note is
sent once to each, and each is charged for.

The tests count requests: `src/pulse/billing.test.tsx`,
`src/services/interpretation.test.ts`, `src/services/interpretationClaude.test.tsx`,
`src/views/PulseView.reading.test.tsx`, `worker/interpret.test.ts`.

## What is sent

- The note's words, the instant it was begun, the time zone and the local day, so
  that "yesterday" has a meaning.
- For each goal the owner lets notes speak to: its id, area, name, other names,
  whether it is a `target`, a `ceiling` or `plain`, and its unit if it has one.
- The names of the parts of the work morning, if one is kept.
- To the owner's own service only: the note's id and a token for its wording. The
  service keeps those back from whoever reads the words.

Which goals go is decided by what the owner lets notes do for each, and never by
how a goal is counted. `counted` only helps with the reading.

## What is deliberately not sent

- **The titles of open commitments.** A title can be something that must not
  leave the device, and a change to a commitment needs a deliberate yes anyway:
  the owner choosing which one it was is that yes, and not an extra step.
- Goals that notes are kept out of, and sentences that are not habits.
- Any goal's number, importance or history; contexts, calendar entries, other
  notes, and what the owner calls each area.

## The providers

One at a time. Switching one on looks at it first, without a note and without a
charge, and leaves things as they were unless it answers as itself.

| Provider | Needs | Who is charged |
|---|---|---|
| **Nothing** (the default) | nothing | nobody. What a note changes is chosen by hand |
| **Your own service**, which asks OpenAI | the Worker below, deployed; its address and key in Settings | the OpenAI API account, for each note, by the text in and out. Cloudflare by its own plan |
| **Claude**, from the page | the Claude API key already in Settings | the Anthropic API account, for each note, beside what the coder costs |

A subscription to a chat app does not by itself pay for its API. No price is
given here, because none has been measured.

Claude from the page is an addition beyond the brief, so that notes can be read
without deploying anything. It uses the coder's model and a host the policy
already allows. To remove it, delete its file and its test.

## Switching on the Worker

**Nobody has performed any of these steps.** They are written from Cloudflare's
and OpenAI's documents and from this code, and the first time through is the
test of them. Check each against the current documents as you go.

### 1. What to create

- In your OpenAI API account: a project for this alone, a key for it, and a low
  monthly spending limit. The limit is the one real guard on cost.
- In your Cloudflare account: a Worker built from `worker/interpret.ts`, with its
  own [rate-limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).
- A key for the app: 32 random characters or more, used nowhere else. For
  example `openssl rand -base64 36`.

A configuration for Cloudflare's command line tool (4.36 or later), kept outside
this repository:

```toml
name = "note-reader"
main = "<path to this repository>/worker/interpret.ts"
compatibility_date = "<today>"
workers_dev = false
preview_urls = false

[observability]
enabled = false

[vars]
APP_ORIGIN = "https://<the app's hostname>"
OPENAI_MODEL = "<the model you chose>"
# NOTE_READER_ENABLED is left out until step 4.

[[ratelimits]]
name = "NOTE_READER_LIMITER"
namespace_id = "<any number you use for nothing else>"

  [ratelimits.simple]
  limit = 20
  period = 60
```

| Name | Kind | What it is |
|---|---|---|
| `NOTE_READER_KEY` | **secret** | The app's key to this service |
| `OPENAI_API_KEY` | **secret** | What pays for a reading. Never in the app, an answer or an error |
| `OPENAI_MODEL` | variable, required | There is no default. Without it the service is closed |
| `APP_ORIGIN` | variable | The app's own address, exactly, with no path |
| `NOTE_READER_LIMITER` | binding | Counted by location and roughly. It blunts abuse and is not a meter |
| `NOTE_READER_ENABLED` | variable | Exactly `true`, or it is off |

Secrets are entered with `wrangler secret put <name>`, and not written in a file.

**The model.** Choose a current one that supports Structured Outputs from
OpenAI's models page, and confirm its exact name there. A mid-sized general
model is the sensible choice for a sentence or two: the smallest may misread
dates and negation, and the largest is not needed.

### 2. How the app reaches it: two ways

**(i) A route on the app's own hostname**, `<the app's hostname>/v1/interpretations*`.
Nothing in the app changes, the policy included, because the address is the app's
own.

What has to be true: the hostname's DNS zone is active in your Cloudflare
account, and the hostname's own record there is **proxied**
([routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)).
Only then can a route stand in front of that one path. Every other path goes on
to where the site is hosted.

What that means for a site hosted elsewhere, GitHub Pages for instance: all of
the app's traffic then passes through Cloudflare, not only notes. The connection
from Cloudflare to the host should stay encrypted and verified ("Full (strict)").
People have reported that a host which issues its own certificate can fail to
renew it while the record is proxied, so look at that before choosing this and
again before the certificate next expires. Leave Cloudflare's caching and its
features that rewrite pages or add scripts off for the site: the app has its own
offline copy and a policy that refuses anything added. If the record cannot be
proxied, use the second way.

**(ii) The Worker's own hostname**, as a
[custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
The app's own DNS stays as it is, and the code has to change. **None of this is
done in this build:**

- one host added to `connect-src` in `index.html`, exactly, with no wildcard;
- the test in `e2e/shell.spec.ts` that pins the policy changed on purpose, and
  the same line in `CLAUDE.md`;
- the build made with `VITE_INTERPRETER_ORIGIN` set to that one origin, which is
  what the app's same-origin rule (`usableAddress`) is relaxed to, and no other;
- an answer to the browser's preflight in `worker/interpret.ts`, for the app's
  origin only. It has none today, and refuses one.

### 3. Test the door, at no charge

Deploy with `NOTE_READER_ENABLED` absent. `$URL` is
`https://<hostname>/v1/interpretations`, and `$KEY` is the app's key. None of
these reaches OpenAI.

| Ask | Expect |
|---|---|
| `curl -i $URL` | `503`, `{"error":"disabled"}` |

Then set `NOTE_READER_ENABLED` to `true`, deploy, and:

| Ask | Expect |
|---|---|
| `curl -i $URL` | `401`, `unauthorized` |
| `curl -i -H "authorization: Bearer $KEY" $URL` | `200`, `{"ready":true}` |
| the same with `-X POST -H "origin: https://elsewhere.example"` | `403`, `forbidden` |
| the same with `-X POST -H "origin: https://<the app's hostname>" -H "content-type: application/json" -d '{}'` | `400`, `unreadable` |

If the first gives a page or a `404`, the route is not in front of the site. If
it goes on saying `disabled` once enabled, one of the names above is missing or
unfit. It does not say which.

### 4. Switch it on

In Settings, under "what a note says": enter the address (the app's own, for the
first way) and the key, save, and choose "your own service". It is looked at
first and stays off if it does not answer.

Then save one made-up note. **This is the first thing that is charged for.** Look
at what the receipt says and at the usage in the OpenAI account. Until somebody
has done that and written it down, nothing may say that this works.

### 5. Switch it off

Fastest first. Any one of them is enough.

1. In Settings, choose "nothing". Nothing more is sent from that device.
2. Remove `NOTE_READER_ENABLED` and deploy. Every request is refused, and the app
   says so and keeps the note.
3. Revoke the OpenAI key. Do this first if it may have been seen, and replace
   `NOTE_READER_KEY` with it.
4. Delete the route and the Worker, and set the DNS record back as it was.

Nothing is lost by any of it. What was recorded from notes is in the journal.

## The instructions, tried against a stand-in

Seventeen made-up notes were each given to a fresh stand-in, a language model of
a comparable kind, with exactly what a reader is sent. **This is not the real
service.** No reader the app can choose has been asked anything, and nothing held
the stand-in to the schema as a service would.

Sixteen came back as a careful person would read them: five facts in one
sentence, plain negation, "none all week", days only counted, plans kept apart
from what was done, a sentence as it is spoken, a note that tried to give orders
(nothing was recorded), and one that could have been any of three habits (it
asks).

The seventeenth was "I said six hours last night but it was seven". It was read
correctly and marked as unsaid, because the note never says what of. The app then
asks, which is one tap, and that stays: a number of hours could as well be about
something the reader was never told of, and a wrong night recorded in silence
costs more than a question. Looking at it showed two faults in this code and none
in the instructions, both put right. The question did not show the figure, and it
was not asked at all when the day was already checked off by the figure being
corrected.

The instructions are the ones that were tried. Seventeen more notes were written
and have not been.

## What is not known

- Whether a real service reads as well as the stand-in did. The tests hold what is done with an
  answer, and say nothing about how good one is.
- Whether OpenAI or Anthropic take the schema exactly as it is. It keeps to what
  both document.
- Anything about Cloudflare itself: a real route, a real limiter, a real
  certificate behind a proxy.
- What a note costs.
