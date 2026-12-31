# Meridian 2027 · Relay proof on Cloudflare

**Status: a proof in this repository. Not deployed, not provisioned, not connected, off by default.**
There is no account, no Worker, no address, no DNS record and no key. No request has ever left a test. The
app works without it, does not import it, and would not notice if this folder were deleted.

It exists to answer one question before anyone is tempted: if an assistant should one day be able to leave
something for the app to pick up, what is the least that has to sit in between?

| File | What |
|---|---|
| `worker/relay.ts` | The relay as a function: request in, answer out. Standard Fetch API, no dependency. Imports only the envelope's own rules from `src/exchange/`, so both ends check with the same code. |
| `worker/index.ts` | The entry point a Worker would need. Three lines. |
| `worker/relay.test.ts` | 36 tests, with a map for storage and a clock that holds still. |
| `src/exchange/cloudflare.ts` | The app's half. Refuses to exist unless told `enabled: true`, an https origin, a long key and a `fetch`. Nothing imports it, and a test holds that to be so. |
| `src/exchange/relay.contract.test.ts` | Both halves in one process, with a function call where the network would be. |
| `tsconfig.worker.json` | Its own TypeScript project, with no `window` in it. |

**Test level: contract-tested against mocks.** That covers routes, refusals, limits and expiry as logic. It
does not cover Cloudflare: real storage, real rate limiting, real TLS, real cold starts, a real browser's CORS.

## What it does

Two boxes. Each party has its own key, fills one box and empties the other.

| Request | Who | Answer |
|---|---|---|
| `POST /v1/inbox` | assistant | Leaves one inbound envelope. `202 accepted`, or `200 duplicate` / `200 stale` |
| `GET /v1/inbox` | app | Everything waiting, oldest first. Reading removes nothing |
| `DELETE /v1/inbox` | app | `{ "id", "revision" }`: decided, forget the words. `204` |
| `POST /v1/outbox` | app | Leaves one summary or request |
| `GET`, `DELETE /v1/outbox` | assistant | As above, the other way |

It decides nothing. It cannot apply, complete or schedule. The inbox on the owner's device judges, and the
owner accepts.

### Closed by default

- **Off unless whole.** Not `RELAY_ENABLED=true`, or any name below missing or unfit: every request gets
  `503 disabled` before it is read. A short key, one key used twice, `*` as an origin, or an unlimited
  retention all count as unfit.
- **No unauthenticated route.** Anything without a key gets `401`, including paths that do not exist. The one
  exception is a browser's CORS preflight, which cannot carry a key. It is answered only to an allowed page,
  and says only which methods exist.
- **Keys** are compared as SHA-256 digests, every byte, both keys every time. A key signs for one `origin`
  only, so the assistant's key cannot put words in the owner's mouth. It opens one box to fill and one to empty.
- **Origins.** The app's key works only with an `Origin` on the list. Any other page is refused whoever it is.
- **Size.** 16 KB of `application/json`, counted while reading rather than believed from a header. Then the
  envelope's allowlist: see [EXCHANGE.md](EXCHANGE.md).
- **Replay.** Recognised by `(origin, originId, revision)`. Repeats and older versions are answered as success,
  because an error would only make the sender try again.
- **Refusals** are one word from a closed list. No payload, path, header or key comes back, and nothing is logged.

### Limits

| | |
|---|---|
| Waiting, each way | 20 items. Then `429 full`, until some are collected or expire |
| Rate | By party, and separately for wrong keys, so that guessing cannot use up anybody's share. The figure is set on the binding |
| Storage retries | 3 attempts, 50 then 100 ms apart, then `503` |
| Client retries | 3 attempts for no answer, `5xx` or a short `Retry-After`. A refused key is never retried |

Cost follows from those figures: two small writes to leave something, one listing and at most 20 reads to
collect. No AI call and no scheduled job. Check current pricing before relying on that being negligible.

### Retention

Nothing is stored without a time to be forgotten.

- An envelope lives for `RETENTION_HOURS` (72 by default, 168 at most) or until its own `expiresAt`, whichever
  is sooner. The app's `DELETE` removes it earlier.
- What stays after that, for the same retention, is a revision number under the item's id, so that a resend is
  recognised. An `originId` should therefore not itself say anything private.
- There is no database, no backup and no history. The permanent record of what was decided is the owner's
  journal, on the owner's side.

### Known gaps in a proof

1. Workers KV is [eventually consistent](https://developers.cloudflare.com/kv/api/write-key-value-pairs/): a
   write can take up to a minute to be seen elsewhere, and a second write to one key within a second is
   refused. Two copies arriving in two places at once can both be accepted, and the box can briefly hold more
   than 20. The app's receipts are the guard that matters. A Durable Object would close it.
2. The [rate-limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
   counts per location and approximately, and its window is 10 or 60 seconds. It blunts abuse. It is not a meter.
3. A bearer key is only as safe as where it is kept. The app's would sit in IndexedDB on the owner's device,
   like the GitHub token does today.
4. Content is not encrypted end to end. Whoever runs the account can read what is waiting.

## Configuration, by name

Names only. No value belongs in this repository, a log, an issue or a commit message.

| Name | Kind | What it is |
|---|---|---|
| `RELAY_ENABLED` | variable | Exactly `true`, or it is off |
| `ALLOWED_ORIGINS` | variable | The app's web origin. Exact, https, comma-separated if more than one |
| `ASSISTANT_ORIGIN` | variable | The one `origin` the assistant signs its envelopes with |
| `RETENTION_HOURS` | variable, optional | 1–168. 72 if absent |
| `MERIDIAN_APP_KEY` | **secret** | The app's key. Random, 32 characters or more |
| `MERIDIAN_ASSISTANT_KEY` | **secret** | The assistant's. Never the same one |
| `EXCHANGE_STORE` | binding | A KV namespace, used for nothing else |
| `RATE_LIMITER` | binding | A rate-limiting binding |

## If it were ever switched on

**This is a decision for the owner, not a step in this branch. None of it has been done.** CLAUDE.md says "no
new services", and that fence would have to be moved on purpose first.

**1. The page's CSP.** In `index.html`, `connect-src` is exactly this today, and stays so:

```
connect-src 'self' https://api.github.com https://api.anthropic.com https://api.openai.com;
```

It would have to become exactly this, with the relay's real origin and nothing wider, no `*.workers.dev`:

```
connect-src 'self' https://api.github.com https://api.anthropic.com https://api.openai.com https://<relay-host>;
```

Until that line changes, a browser refuses the connection whatever the code does. CLAUDE.md states the same
line and would change with it.

**2. Routing.** Its own hostname, as a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
on the Worker. That needs the domain's zone in the same Cloudflare account, and a hostname with no CNAME on
it yet. Not a path under the app's own hostname: the site is static, on GitHub Pages, and a Worker there would
stand in front of the whole app. `public/CNAME`, the Pages workflow and the app's own DNS record would not
change. `workers.dev` and preview addresses would be turned off, so there is one door.

**3. In the app.** Construct `CloudflareAdapter` behind a setting that starts off, with the key in IndexedDB
`meta` under its own `direction:` name, never the journal. Remove the test that forbids the import, on purpose.
The service worker needs no change: it precaches the build and nothing else, and must go on doing so.

**4. In order.** Create both keys with a random generator. Make the namespace and the limiter. Deploy with
`RELAY_ENABLED` absent and confirm `503` from outside. Set the rest, enable, and confirm `401` with no key.
Only then ship the CSP change. Then make one authorised round trip with synthetic content, both ways, and
write down that it happened. Until that line exists, the integration is not live and no screen may say it is.

**Rollback**, fastest first:

1. Unset `RELAY_ENABLED`. Every request gets `503`. The app reports the relay as unreachable and carries on.
2. Turn the app's setting off, or revert the CSP line and deploy. The browser then refuses on its own.
3. Rotate both keys if either may have been seen.
4. Delete the Worker, the namespace and the hostname.

Nothing is lost by any of it. What was accepted is in the journal. What was waiting is still with whoever
sent it.
