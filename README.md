# Meridian

A single-user pocket compass: an iPhone home-screen PWA and a laptop browser tab, for one person. React 19 · TypeScript · Vite 5 · Tailwind 3. No backend, no accounts, no server.

Open it and see what deserves attention, when the next fixed thing happens, and whether there is room for something else. Say what changed. Close it. It is quiet the rest of the time, and it is exactly as welcoming on the tenth day away as on the first.

## Data

IndexedDB is the working copy — first paint reads it and never awaits the network. The durable store is an append-only JSONL journal in the private repo `spiffler33/meridian-data`: one event per line, never compacted. The app folds those events into state with field-level last-writer-wins, so two devices editing different fields of one record both survive; `CLAUDE.md` is the normative spec for the event shape, the fold order, and the sync rules.

Backup needs a fine-grained GitHub PAT (that one repo, Contents: read and write), entered in Settings. It lives only in IndexedDB — never in source, a bundle, or a commit.

## Surfaces

A plain launch opens **Now**: the Lakeside painting, the day and one direction in the sky, five lights on the water — Health, Work, Family, Build, Self — and the next scheduled thing in a small cream control. Tap that control and the same scene lifts into the **Field Journal**, with the rest of the day on paper. The mark opens **Direction**: what enough means for each area, the contexts in force, and why Meridian is pointing where it is. The microphone, in both positions, starts a **Pulse**.

A Pulse can be spoken. The recording is kept on the device, and whether it is turned into words is a choice in Settings that starts off: the browser's own recogniser, or OpenAI with a key of your own. With the second, a recording is sent once when you stop it — or when you tap "turn into words" on one that is waiting — and never by itself; what comes back is put in front of you to correct, and is a note only when you save it.

A commitment is something recorded, never inferred. The Field Journal has a sheet of **commitments**: give one a time, the minutes it takes and the areas it belongs to, and it can take the sky when it is due. Nothing reads an item's words to decide that.

Your own names for the five areas, a work morning, what enough means and a break in force belong in a **private settings file** (`docs/meridian-2027/SETTINGS_FORMAT.md`), imported through a preview in Settings and kept on the device unless you choose the journal. A real one never belongs in this repository.

**Year** begins with each area's intention, in your words, with its habits folded under it: what the year came to, and twelve months of each. Then month by month, where a date opens that day: its habits, its note, what was finished and what was said. There is no grade, no percentage and no total of one thing with another. What the first app kept is under **Older records**, to read.

Five places, on every page but the lake at rest: **Now** · **Direction** · **Pulse** · **Read** · **Year**. Settings opens from Direction. Every address the app ever gave out still lands on what it named.

| key | goes to |
|---|---|
| `n` `d` `r` `y` | now · direction · read · year |
| `p` | a new pulse |
| `s` | settings |
| `0` | now, today |
| `←` `→` | previous / next day, in the Pulse history |
| `Esc` | closes whatever is on top |

Shortcuts stay off while typing in an input, a textarea, or a contenteditable.

## Commands

```bash
npm run dev       # vite dev server
npm run build     # tsc -b && vite build
npm test          # vitest, watching; `npm test -- --run` for a single pass
npm run lint      # eslint
npm run preview   # serve the built dist/
npm run assets:check   # after a build: the emitted painting and fonts are the locked bytes
npm run e2e       # build, then Chromium + WebKit against the production build
```

`npm run e2e` needs the browsers once: `npx playwright install chromium webkit`.

## Deploy

Push `main`. `.github/workflows/deploy.yml` builds and publishes to GitHub Pages, live at **meridian.spiffler.xyz** — a custom domain, so `vite.config.ts` sets `base: '/'`.

## More

- `CLAUDE.md` — how the journal, the fold, sync, and the hard fences actually work. Authoritative.
- `docs/meridian-2027/` — the Now redesign: PLAN, DESIGN, ACCEPTANCE, and `review/REPORT.md` for what was actually built.
- `docs/meridian-2027/SETTINGS_FORMAT.md` · `EXCHANGE.md` · `CLOUDFLARE.md` — the private settings file, the hand-carried exchange with an assistant, and a relay that is a disabled proof and nothing more.
- `docs/DESIGN_PRINCIPLES.md` — the visual and interaction language of the older views, and the voice of all of them.
- `docs/archive/` — closed plans, kept for history. Nothing there describes current behaviour.
