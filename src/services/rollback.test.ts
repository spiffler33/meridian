/**
 * Going back to the build before this one, and forward again, on one device.
 *
 * The previous build is taken from this repository's own history and run as it
 * was, its store and services whole, on the very database this one has written
 * to. It reads, it edits, and this one opens on what it left.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createElement } from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({
  scheduleFlush: vi.fn(),
  installSyncTriggers: () => () => undefined,
  syncDown: () => Promise.resolve(null),
}));

import { WORK_MORNING_ID } from '../direction';
import * as db from '../lib/db';
import { ENTITY, commit, currentState, hydrate, resetSession } from '../lib/entities';
import { createPulse, createTowerItem, updateTowerItem } from './data';
import { getProfile, saveContext, saveGoal, savePreferences } from './direction';
import { buildProjectionInput } from './directionInput';
import { createHabitPorts } from './habits';
import { AppProvider, useApp } from '../store/AppContext';

/** What was live when this build was made: `main` with the day's-note fix. */
const PREVIOUS = '3cd21c2';
const ROOT = resolve(__dirname, '../..');

type Previous = Pick<typeof import('./direction'), 'getProfile' | 'saveGoal' | 'savePreferences' | 'getAreaReports'> &
  Pick<typeof import('./data'), 'getPulses' | 'deletePulse' | 'getTowerItems' | 'createTowerItem'> &
  Pick<typeof import('../lib/entities'), 'hydrate' | 'resetSession' | 'currentState'> &
  Pick<typeof import('../lib/db'), 'closeDb' | 'outboxSize'> & { project: (input: unknown) => { lights: Record<string, { state: string }> }; buildProjectionInput: typeof buildProjectionInput };

const dir = mkdtempSync(join(tmpdir(), 'rollback-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Bundled by a process of its own: esbuild will not run inside jsdom. */
const BUNDLE = `
const { build } = require('esbuild');
build({
  stdin: { resolveDir: process.argv[1], contents: [
    "export { getProfile, saveGoal, savePreferences, getAreaReports } from './src/services/direction';",
    "export { getPulses, deletePulse, getTowerItems, createTowerItem } from './src/services/data';",
    "export { hydrate, resetSession, currentState } from './src/lib/entities';",
    "export { closeDb, outboxSize } from './src/lib/db';",
    "export { buildProjectionInput } from './src/services/directionInput';",
    "export { project } from './src/direction';",
  ].join('') },
  bundle: true, format: 'esm', write: true, outfile: process.argv[1] + '/previous.mjs', nodePaths: [process.argv[2]],
  define: { 'import.meta.env': '{"DEV":false,"BASE_URL":"/"}' }, logLevel: 'silent',
}).catch(() => process.exit(1));
`;

async function previousBuild(): Promise<Previous | null> {
  try {
    const archive = execFileSync('git', ['archive', PREVIOUS, 'src'], { cwd: ROOT, stdio: 'pipe', maxBuffer: 1 << 28 });
    execFileSync('tar', ['-x', '-C', dir], { input: archive });
  } catch {
    return null;
  }
  execFileSync(process.execPath, ['-e', BUNDLE, dir, join(ROOT, 'node_modules')], { cwd: ROOT, stdio: 'pipe' });
  const code = readFileSync(join(dir, 'previous.mjs')).toString('base64');
  return (await import(/* @vite-ignore */ `data:text/javascript;base64,${code}`)) as Previous;
}

const old = await previousBuild();
const NOW = Date.parse('2027-01-12T03:00:00.000Z');
const TODAY = '2027-01-12';
const calendar = { mirror: null, loaded: true, configured: false, error: null, stale: false };

describe.skipIf(old === null)('back to the build before, and forward again', () => {
  it('loses nothing either way', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const warned = vi.spyOn(console, 'warn');

    // ── This build writes one of everything that is new ─────────────────────
    await savePreferences({ timeZone: 'Asia/Singapore', weekStart: 7, weights: { essential: 6 } }, 'journal');
    await savePreferences({ workMorning: { enabled: true, window: { startMin: 510, endMin: 840 }, parts: [{ id: 'orders', label: 'Yard orders' }] } }, 'journal');
    const sources = { manual: true, pulse: 'direct' as const };
    await saveGoal({ id: 'orchard', area: 'family', kind: 'wish', text: 'All of us to the orchard', name: 'Orchard', importance: 'essential', cadence: { count: 2, per: 'month' }, sources }, 'journal');
    await saveGoal({ id: 'loom', area: 'build', kind: 'wish', text: 'Hours at the loom', cadence: { count: 7.5, per: 'week', unit: 'hours' }, days: [1, 2], sources }, 'journal');
    await saveGoal({ id: 'lamps', area: 'self', kind: 'limit', text: 'Lamps left on', limit: { max: 2, per: 'week', unit: 'days', cap: 0.5 } }, 'journal');
    await saveGoal({ id: 'pots', area: 'self', kind: 'limit', text: 'Pots left open', limit: { max: 2, per: 'week', cap: 0.5 } }, 'journal');
    await saveGoal({ id: 'here', area: 'self', kind: 'wish', text: 'Kept on this device', outcome: true, sources }, 'device');
    const ports = createHabitPorts();
    await ports.ready();
    const kept = await createPulse('spun for two hours');
    const gone = await createPulse('to the orchard, all of us');
    await ports.habits.check('orchard', TODAY);
    await ports.habits.check('here', TODAY);
    await ports.habits.markMissed('lamps', TODAY);
    await ports.habits.check(WORK_MORNING_ID, TODAY);
    const note = (id: string) => ({ pulseId: id, revision: 'r1', atMs: NOW });
    await ports.facts.applyFromNote(note(kept.id), [{ goalId: 'loom', day: TODAY, state: 'done', amount: { value: 2, unit: 'hours', quality: 'stated' } }]);
    await ports.facts.applyFromNote(note(gone.id), [{ goalId: 'orchard', day: '2027-01-10', state: 'done' }]);
    // Under a name of its own, as something accepted from a note is.
    await saveContext({ id: `${kept.id}:context`, label: 'Regatta', startDay: TODAY, endDay: '2027-01-14', effect: 'protect', areas: ['family'], provenance: { source: 'pulse', ref: `pulse:${kept.id}` } }, 'journal');
    const item = await createTowerItem({ text: 'Mend the slip' }, { id: `${kept.id}:item` });
    await updateTowerItem(item.id, { status: 'done' });
    await updateTowerItem(item.id, { status: 'active' });

    const mine = await getProfile();
    const observations = { ...currentState()[ENTITY.observation] };
    expect(Object.keys(observations)).toHaveLength(5);
    const queued = await db.outboxSize();
    ports.dispose();
    await db.closeDb();

    // ── The build before opens on it ────────────────────────────────────────
    const there = await old!.getProfile();
    expect(await old!.outboxSize()).toBe(queued);
    expect(warned).not.toHaveBeenCalled();
    expect(old!.currentState()[ENTITY.observation]).toEqual(observations);
    expect(there.goals.map(({ id, text }) => [id, text]).sort()).toEqual(mine.goals.map(({ id, text }) => [id, text]).sort());
    // It says nothing untrue of what it has no word for.
    expect(there.goals.find(({ id }) => id === 'orchard')).not.toHaveProperty('cadence');
    expect(there.goals.find(({ id }) => id === 'loom')).not.toHaveProperty('cadence');
    expect(there.goals.find(({ id }) => id === 'lamps')).not.toHaveProperty('limit');
    expect(there.goals.find(({ id }) => id === 'pots')?.limit).toEqual({ max: 2, per: 'week' });
    expect(there.contexts.map(({ label }) => label)).toEqual(['Regatta']);
    expect((await old!.getPulses()).map(({ text }) => text).sort()).toEqual(['spun for two hours', 'to the orchard, all of us']);
    expect(await old!.getTowerItems()).toMatchObject([{ text: 'Mend the slip', status: 'active' }]);
    // The morning is the report it always knew. A tick it does not know lights nothing there.
    expect(await old!.getAreaReports()).toMatchObject([{ day: TODAY, morningPart: 'all' }]);
    const { lights } = old!.project(await old!.buildProjectionInput({ nowMs: NOW, calendar }));
    expect([lights.work.state, lights.family.state]).toEqual(['enough', 'unknown']);

    // ── And is used ─────────────────────────────────────────────────────────
    vi.setSystemTime(NOW + 60_000);
    await old!.saveGoal({ id: 'orchard', text: 'To the orchard, rain or not' }, 'journal');
    await old!.saveGoal({ id: 'pots', limit: { max: 1, per: 'week' } }, 'journal');
    await old!.saveGoal({ id: 'here', text: 'Said otherwise' }, 'device');
    await old!.savePreferences({ labels: { build: 'Boatshed' } }, 'journal');
    await old!.createTowerItem({ text: 'Typed in the old app' });
    await old!.deletePulse(gone.id);
    await old!.closeDb();

    // ── This one again ──────────────────────────────────────────────────────
    resetSession();
    await hydrate();
    const after = await getProfile();
    const goalOf = (profile: typeof mine, id: string) => profile.goals.find((goal) => goal.id === id)!;
    expect(goalOf(after, 'orchard')).toEqual({ ...goalOf(mine, 'orchard'), text: 'To the orchard, rain or not' });
    expect(goalOf(after, 'loom')).toEqual(goalOf(mine, 'loom'));
    expect(goalOf(after, 'lamps')).toEqual(goalOf(mine, 'lamps'));
    expect(goalOf(after, 'pots')).toEqual({ ...goalOf(mine, 'pots'), limit: { max: 1, per: 'week', cap: 0.5 } });
    expect(goalOf(after, 'here')).toEqual({ ...goalOf(mine, 'here'), text: 'Said otherwise' });
    expect(after.preferences).toEqual({ ...mine.preferences, labels: { ...mine.preferences.labels, build: 'Boatshed' } });
    expect(currentState()[ENTITY.observation]).toEqual(observations);
    const again = createHabitPorts();
    await again.ready();
    expect(again.day('orchard', TODAY)?.status).toBe('confirmed');
    expect(again.day('here', TODAY)?.status).toBe('confirmed');
    expect(again.day('lamps', TODAY)?.status).toBe('missed');
    expect(again.day('loom', TODAY)?.amount).toMatchObject({ value: 2, unit: 'hours' });
    expect(again.day(WORK_MORNING_ID, TODAY)?.status).toBe('confirmed');
    // The note deleted over there takes what it said with it here.
    expect(again.day('orchard', '2027-01-10')?.status).toBe('unknown');
    again.dispose();
    await db.closeDb();
    vi.useRealTimers();
  }, 60_000);
});

it('a journal from before is read by opening the app, and not written to', async () => {
  await new Promise<void>((done, failed) => {
    const gone = indexedDB.deleteDatabase('meridian');
    gone.onsuccess = () => done();
    gone.onerror = () => failed(gone.error);
  });
  resetSession();
  const at = '2026-11-05T09:00:00.000Z';
  const rows: [string, string, object][] = [
    ['habit', 'h', { label: 'Oil the loom', category: 'other' }],
    ['habitCompletion', 'h:2026-11-05', { habit_id: 'h', date: '2026-11-05', created_at: at }],
    ['dailyEntry', '2026-11-05', { date: '2026-11-05', reflection: 'Calm water.' }],
    ['pulse', 'p', { text: 'sanded the hull', at, signal: 'event', domain: 'yard', activity: 'sanding', span: { start: at, end: null, approx: false }, coderRev: 4 }],
    ['goal', 'g', { area: 'build', kind: 'wish', text: 'The hull', cadence: { count: 2, per: 'week' }, counts: { activities: ['sanding'], habits: ['h'] }, at }],
    ['directionPrefs', 'direction', { timeZone: 'Asia/Singapore', workMorning: { enabled: true, window: { startMin: 510, endMin: 840 }, parts: [] } }],
    ['areaReport', 'morning:2026-11-05:all', { areas: ['work'], stance: null, morningPart: 'all', day: '2026-11-05', at, note: null, sourceRef: null }],
  ];
  const text = rows.map(([entity, entityId, fields], seq) => JSON.stringify({ id: `o${seq}`, device: 'seed', seq, ts: Date.parse(at) + seq, type: 'upsert', entity, entityId, fields })).join('\n');
  const file = { path: 'journal/2026-11.seed.jsonl', text, sha: 'as-it-was', fetchedAt: 1 };
  await db.putCachedFile(file);

  const ports = createHabitPorts();
  await ports.ready();
  // Everything new that reads, over everything old there is to read.
  expect(ports.day('g', '2026-11-05')?.status).toBe('confirmed');
  expect(ports.recordedOn('2026-11-05').habits).toHaveLength(2);
  expect(ports.months('2026-10', '2026-12')).toHaveLength(3);
  for (const area of ['health', 'work', 'family', 'build', 'self'] as const) ports.habits.summaries(area);
  await buildProjectionInput({ nowMs: Date.now(), calendar });
  await getProfile();
  const Opened = () => createElement('p', null, useApp().records);
  const { container } = render(createElement(AppProvider, null, createElement(Opened)));
  await waitFor(() => expect(container).toHaveTextContent('ready'));
  cleanup();

  expect(await db.outboxSize()).toBe(0);
  expect(await db.allCachedFiles()).toEqual([file]);
  expect(await db.getMeta('direction:profile')).toBeUndefined();
  ports.dispose();
  // And it can be written to, which is what the nothing above is worth.
  await commit([{ entity: ENTITY.task, entityId: 't', type: 'upsert', fields: { text: 'x' } }]);
  expect(await db.outboxSize()).toBe(1);
  await db.closeDb();
});
