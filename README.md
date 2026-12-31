# Meridian

A single-user pocket compass: an iPhone home-screen PWA and a laptop browser tab, for one person. React 19 · TypeScript · Vite 5 · Tailwind 3. No backend, no accounts, no server.

Open it and see what deserves attention, when the next fixed thing happens, and whether there is room for something else. Say what changed. Close it. It is quiet the rest of the time, and it is exactly as welcoming on the tenth day away as on the first.

## Data

IndexedDB is the working copy — first paint reads it and never awaits the network. The durable store is an append-only JSONL journal in the private repo `spiffler33/meridian-data`: one event per line, never compacted. The app folds those events into state with field-level last-writer-wins, so two devices editing different fields of one record both survive; `CLAUDE.md` is the normative spec for the event shape, the fold order, and the sync rules.

Backup needs a fine-grained GitHub PAT (that one repo, Contents: read and write), entered in Settings. It lives only in IndexedDB — never in source, a bundle, or a commit.

## Surfaces

A plain launch opens **Now**: the Lakeside painting, the day and one direction in the sky, five lights on the water — Health, Work, Family, Build, Self — and the next scheduled thing in a small cream control. Tap that control and the same scene lifts into the **Field Journal**, with the rest of the day on paper. The mark opens **Direction**: what enough means for each area, the contexts in force, and why Meridian is pointing where it is. The microphone, in both positions, starts a **Pulse**.

The tools that were here before are all still here. Their rail is **now** · **tower** · **pulse** · **habits** · **year** · **read**, and Settings opens from the mark in its top-left corner.

| key | goes to |
|---|---|
| `n` `d` | now · direction |
| `t` `p` `h` `y` `r` | tower · pulse · habits · year · read |
| `s` | settings |
| `w` | the week lens, opened over the year |
| `0` | now, today |
| `←` `→` | previous / next day |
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
- `docs/DESIGN_PRINCIPLES.md` — the visual and interaction language of the older views, and the voice of all of them.
- `docs/archive/` — closed plans, kept for history. Nothing there describes current behaviour.
