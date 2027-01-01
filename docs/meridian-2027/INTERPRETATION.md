# Reading a note

What leaves the device when a saved note is read for what it says, and what does
not. Nothing is switched on by default, and with nothing switched on nothing is
sent. The request is built in one place, `src/interpret/request.ts`.

**First draft.** What is sent is as built. The table of providers marks what is
not built, and the steps for deploying and activating the Worker are not written.

## What is sent

One request for one saved wording, made by the owner's Save or by their own tap
on "Try again":

- the note's id, its words, a token for that wording, and the instant it was begun;
- the time zone and the local day, so that "yesterday" has a meaning;
- for each goal the owner lets notes speak to: its id, area, name, other names,
  whether it is a `target`, a `ceiling` or `plain`, and its unit if it has one;
- the labels of the parts of the work morning, if one is kept.

Which goals go is decided by what the owner lets notes do for each (`sources.pulse`),
and never by how a goal is counted. `counted` only helps with the reading.

## What is deliberately not sent

- **The titles of open commitments.** A title can be something that must not
  leave the device, and a change to a commitment needs a deliberate yes anyway:
  the owner choosing which one it was is that yes, and not an extra step.
- Goals that notes are kept out of, and sentences that are not habits.
- Any goal's number, importance or history; contexts, calendar entries, other
  notes, and what the owner calls each area.

## What each provider needs, and who is charged

One at a time, and the first is the default. A subscription to a chat app is not
credit for its API: the two are billed apart, so a key needs an API account with
credit of its own. No price is given here, because none has been measured.

| Provider | State | Needs | Charged |
|---|---|---|---|
| None | built, the default | nothing | nothing; the chips do it by hand |
| The owner's own service (`relay`) | client built, tested against a stand-in only; no service exists | an address that is the page's own origin or named at build time, and a key for that service | whatever stands behind it, per note |
| OpenAI, behind a Cloudflare Worker | not built | a deployed Worker, an OpenAI API key held as a secret there and never on the device, and the Worker's origin added to the page's policy when it is activated | the OpenAI API account, per note; Cloudflare by its own plan |
| Claude, directly | not built | the Claude API key already on the device for the coder, and a switch of its own | that API account, per note, beside what the coder costs |

## When a request is made

- Once when the owner saves a note, and once for each tap on "Try again". The
  same words are not sent twice once they have been answered.
- Never for opening or reloading the app, a sync, history, a note from another
  device, a note that failed to save, or a transcript nobody has saved yet.
- No automatic retry, for any reason. A failure says its kind, and the note is
  saved whatever happens.

The coder is separate. With both on, one Save is one request to each.

`src/pulse/billing.test.tsx` and `src/services/interpretation.test.ts` count the
requests. They are answered by a stand-in, and no real service has been spoken to.
