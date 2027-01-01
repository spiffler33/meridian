/**
 * The complete example — five yearly intentions, twelve habits in four areas,
 * every habit field — has to come through the settings file whole: the same
 * twelve the engine sees when handed the goals directly, nothing ignored,
 * nothing refused, no second copy, and a limit in days still a limit in days.
 *
 * Everything in the example is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import complete from '../../docs/meridian-2027/examples/settings-complete.example.json?raw';
import { isHabit, sourcesOf } from '../direction/habits';
import { lightDetail, presentNow, project } from '../direction';
import type { HabitFields, Importance } from '../direction/habitTypes';
import { AREAS } from '../direction/types';
import type { Goal } from '../direction/types';
import { closeDb, outboxSize } from '../lib/db';
import { ENTITY, currentState, hydrate, recordsOf, resetSession } from '../lib/entities';
import { createPulse, toggleCompletion, upsertDailyEntry } from './data';
import { getProfile, saveGoal } from './direction';
import { createLiveGateway } from './directionGateway';
import { buildProjectionInput } from './directionInput';
import { createHabitPorts } from './habits';
import { applySettings, exportSettings, parseSettingsFile, previewSettings, undoLastImport } from './settingsImport';
import type { SettingsFile } from './settingsImport';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

const NOW = Date.parse('2027-01-12T01:15:00.000Z');
const RAW = JSON.parse(complete) as { goals: Array<Record<string, unknown>>; weights: Record<string, number> };

/** A goal the owner can tick: the engine's own two questions, and nothing of this test's. */
const checkable = (goal: Goal) => isHabit(goal) && sourcesOf(goal).manual;

const FIELDS = ['name', 'aliases', 'importance', 'days', 'measure', 'outcome', 'sources', 'startDay', 'cadence', 'limit', 'intentionYear'];

/** A value with every `null` it holds left out: what a file says, as opposed to what it answers with "none". */
function said(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(said);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([, inner]) => inner !== null).map(([key, inner]) => [key, said(inner)]));
}

function read(text: string): SettingsFile {
  const parsed = parseSettingsFile(text);
  if (!parsed.ok) throw new Error(`refused: ${JSON.stringify(parsed.errors)}`);
  expect(parsed.ignored).toEqual([]);
  return parsed.settings;
}

beforeEach(() => {
  resetSession();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

describe('the complete example', () => {
  it('is read with nothing ignored and nothing refused', () => {
    const settings = read(complete);
    expect(settings.goals).toHaveLength(17);
    expect(settings.weights).toEqual({ essential: 6, important: 3, nice: 1 });
    expect(settings.weekStart).toBe(1);
  });

  it('keeps every habit field of every goal exactly as the file wrote it', () => {
    const settings = read(complete);
    for (const written of RAW.goals) {
      const kept = settings.goals?.find((goal) => goal.id === written.id) as unknown as Record<string, unknown>;
      for (const field of FIELDS) {
        if (written[field] !== undefined) expect(said(kept[field]), `${String(written.id)}.${field}`).toEqual(written[field]);
      }
    }
  });

  it('lands on a device as twelve rows in four lights, and a second import adds nothing', async () => {
    const settings = read(complete);
    const preview = await previewSettings(settings, 'device');
    const receipt = await applySettings(settings, 'device');
    expect(receipt.skipped).toEqual([]);
    expect(receipt.applied).toHaveLength(preview.length);
    expect(await outboxSize()).toBe(0);

    const { goals, preferences } = await getProfile();
    expect(goals).toHaveLength(17);
    expect(new Set(goals.map((goal) => goal.id)).size).toBe(17);
    // The same twelve the engine sees when it is handed the file's goals as they are written.
    const direct = (RAW.goals as unknown as Goal[]).filter(checkable).map((goal) => goal.id);
    expect(direct).toHaveLength(12);
    expect(goals.filter(checkable).map((goal) => goal.id).sort()).toEqual([...direct].sort());
    expect(goals.filter((goal) => goal.intentionYear === 2027).map((goal) => goal.area).sort()).toEqual([...AREAS].sort());
    expect(preferences.weights).toEqual({ essential: 6, important: 3, nice: 1 });

    const suppers = goals.find((goal) => goal.id === 'complete-suppers');
    expect(suppers?.limit).toEqual({ max: 2, per: 'week', unit: 'days', cap: 0.7 });
    const desk = goals.find((goal) => goal.id === 'complete-desk');
    expect(desk?.cadence).toBeUndefined();
    expect(desk?.limit).toBeUndefined();
    expect(desk && checkable(desk)).toBe(true);

    const ports = createHabitPorts(() => NOW);
    try {
      await ports.ready();
      const rows = Object.fromEntries(AREAS.map((area) => [area, ports.habits.summaries(area).length]));
      expect(rows).toEqual({ health: 4, work: 3, family: 3, build: 2, self: 0 });
    } finally {
      ports.dispose();
    }

    const again = await applySettings(settings, 'device');
    expect(again.applied).toEqual([]);
    expect((await getProfile()).goals).toHaveLength(17);
  });

  it('comes back out as the file that went in, and going in again changes nothing', async () => {
    const settings = read(complete);
    await applySettings(settings, 'device');
    const out = read(await exportSettings());
    expect(out.goals).toHaveLength(17);
    for (const written of RAW.goals) {
      const kept = out.goals?.find((goal) => goal.id === written.id) as unknown as Record<string, unknown>;
      for (const field of FIELDS) {
        // An export answers every optional, so one the goal has not got is written as `null`: the same goal.
        if (written[field] !== undefined) expect(said(kept[field]), `${String(written.id)}.${field}`).toEqual(written[field]);
      }
    }
    expect(out.weights).toEqual({ essential: 6, important: 3, nice: 1 });
    expect(await previewSettings(out, 'device')).toEqual([]);
  });
});

const file = (body: object) => JSON.stringify({ format: 'meridian.settings', version: 1, ...body });
const GOAL = { id: 'g', area: 'build', kind: 'wish', text: 'Varnish the dinghy' };
const LIMIT = { id: 'l', area: 'build', kind: 'limit', text: 'Lamps left on' };
const calendar = { mirror: null, loaded: true, configured: false, error: null, stale: false };

/** Fresh ports over what is stored now, and gone again. */
async function asking<T>(ask: (ports: ReturnType<typeof createHabitPorts>) => T | Promise<T>): Promise<T> {
  const ports = createHabitPorts(() => NOW);
  try {
    await ports.ready();
    return await ask(ports);
  } finally {
    ports.dispose();
  }
}

describe('a field the types have', () => {
  /*
   * Each of these is typed by the keys of the type itself. A field added there
   * and not here does not compile, and one that is here and that the file does
   * not read fails below: so none can be forgotten.
   */
  const habit: Required<HabitFields> = {
    name: 'Varnish', aliases: ['the dinghy'], importance: 'nice', days: [1, 2], measure: { unit: 'metres', atLeast: 1 },
    outcome: true, sources: { manual: true, pulse: 'ask' }, startDay: '2027-01-01',
  };
  const measure: Required<NonNullable<HabitFields['measure']>> = { unit: 'metres', atLeast: 1, atMost: 2 };
  const sources: Required<NonNullable<HabitFields['sources']>> = { manual: false, pulse: 'direct' };
  const cadence: Required<NonNullable<Goal['cadence']>> = { count: 2, per: 'month', unit: 'hours' };
  const limit: Required<NonNullable<Goal['limit']>> = { max: 2, per: 'month', unit: 'days', cap: 0.5 };
  const weights: Required<Record<Importance, number>> = { essential: 6, important: 2, nice: 1 };

  it('is read, and is never among the ones that are not', () => {
    const settings = read(file({ weights, weekStart: 3, goals: [{ ...GOAL, ...habit, measure, sources, cadence }, { ...LIMIT, limit }] }));
    expect(settings.goals?.[0]).toMatchObject({ ...habit, measure, sources, cadence });
    expect(settings.goals?.[1].limit).toEqual(limit);
    expect(settings).toMatchObject({ weights, weekStart: 3 });
    // And each on its own, so that none is only read in company.
    for (const [key, value] of Object.entries(habit)) {
      expect(read(file({ goals: [{ ...GOAL, [key]: value }] })).goals?.[0]).toMatchObject({ [key]: value });
    }
  });

  it('is named by its path when it is not one, at the top of what the owner is shown, and comes to nothing', async () => {
    const { gateway } = createLiveGateway();
    const preview = await gateway.previewImport(file({ habitWeights: 1, goals: [{ ...GOAL, importence: 'nice', cadence: { count: 1, per: 'day', units: 'days' } }] }));
    expect(preview).toMatchObject({ ok: true, ignored: ['habitWeights', 'goals[0].importence', 'goals[0].cadence.units'], holds: { goals: 1 }, places: { device: { goals: { added: 1 } } } });
  });
});

describe('what a careful person might write', () => {
  const goal = (fields: object) => read(file({ goals: [{ ...GOAL, ...fields }] })).goals?.[0];

  it.each([
    [{ sources: { manual: true } }, { sources: { manual: true, pulse: 'ask' } }],
    [{ sources: { manual: false } }, { sources: { manual: false, pulse: 'ask' } }],
    [{ sources: { pulse: 'direct' } }, { sources: { manual: true, pulse: 'direct' } }],
    [{ sources: { manual: null, pulse: 'off' } }, { sources: { manual: true, pulse: 'off' } }],
    [{ measure: { unit: 'pages', atMost: 40 } }, { measure: { unit: 'pages', atMost: 40 } }],
    [{ measure: { unit: 'pages', atLeast: 10, atMost: 40 } }, { measure: { unit: 'pages', atLeast: 10, atMost: 40 } }],
    [{ days: [5, 1, 3, 1, 5] }, { days: [1, 3, 5] }],
    [{ cadence: { count: 3, per: 'week' } }, { cadence: { count: 3, per: 'week' } }],
  ])('%j is read', (written, kept) => {
    expect(goal(written)).toMatchObject(kept);
  });

  it.each([
    [{ aliases: [], outcome: false }],
    [{ name: null, aliases: null, importance: null, days: null, measure: null, outcome: null, sources: null, startDay: null }],
    [{ days: [7, 6, 5, 4, 3, 2, 1] }],
  ])('%j is a goal with none of it', async (written) => {
    await applySettings(read(file({ goals: [{ ...GOAL, ...written }] })), 'device');
    const [kept] = (await getProfile()).goals;
    for (const key of Object.keys(written)) expect(kept).not.toHaveProperty(key);
  });

  it('a cap on a limit with no unit, and one weight of the three', async () => {
    const settings = read(file({ weights: { nice: 2 }, goals: [{ ...LIMIT, limit: { max: 1, per: 'week', cap: 0.6 } }] }));
    await applySettings(settings, 'device');
    const { goals, preferences } = await getProfile();
    expect(goals[0].limit).toEqual({ max: 1, per: 'week', cap: 0.6 });
    expect(preferences.weights).toEqual({ nice: 2 });
  });
});

it('one wrong value among twelve habits is named exactly, and nothing is applied', async () => {
  const goals = RAW.goals.map((goal) => (goal.id === 'complete-bench' ? { ...goal, cadence: { count: 10, per: 'fortnight', unit: 'hours' } } : goal));
  const { gateway } = createLiveGateway();
  const at = goals.findIndex((goal) => goal.id === 'complete-bench');
  expect(await gateway.previewImport(JSON.stringify({ ...JSON.parse(complete), goals }))).toEqual({
    ok: false,
    error: `goals[${at}].cadence.per: must be one of day, week, month`,
  });
  expect((await getProfile()).goals).toEqual([]);
});

describe('a limit in days', () => {
  const DAYS = { max: 2, per: 'week', unit: 'days', cap: 0.7 };
  const suppers = async () => (await getProfile()).goals.find(({ id }) => id === 'complete-suppers');

  it('is in days everywhere it goes, and is never a number of times', async () => {
    const settings = read(complete);
    const row = (await previewSettings(settings, 'journal')).find(({ path }) => path === 'goals.complete-suppers');
    expect(row?.after).toContain('at most 2 days per week');
    // And its area by the name this same file gives it.
    const bench = (await previewSettings(settings, 'journal')).find(({ path }) => path === 'goals.complete-bench');
    expect(bench?.after).toContain('Kite loft');
    await applySettings(settings, 'journal');

    // As it is kept: where the build before would read it as times, there is nothing.
    const stored = recordsOf(ENTITY.goal)['complete-suppers'];
    expect(stored.ceiling).toEqual(DAYS);
    expect(stored.limit).toBeNull();
    resetSession();
    expect((await suppers())?.limit).toEqual(DAYS);

    // Edited, by something that does not mention the unit.
    await saveGoal({ id: 'complete-suppers', text: 'Late suppers, twice at most', limit: { max: 2, per: 'week' } }, 'journal');
    expect((await suppers())?.limit).toEqual(DAYS);
    const out = read(await exportSettings());
    expect(out.goals?.find(({ id }) => id === 'complete-suppers')?.limit).toEqual(DAYS);

    await asking(async ({ habits, facts }) => {
      const words = () => habits.summaries('health').find(({ goalId }) => goalId === 'complete-suppers');
      expect(words()?.cadenceWords).toBe('At most 2 days a week');
      // Three on one evening are one day of two, and break nothing.
      const note = await createPulse('three suppers in one evening');
      await facts.applyFromNote({ pulseId: note.id, revision: 'r', atMs: NOW }, [{ goalId: 'complete-suppers', day: '2027-01-11', state: 'done', times: 3 }]);
      expect(words()?.period).toMatchObject({ have: 1, unit: 'days' });
      expect(words()).toMatchObject({ month: { days: 1, times: 3 } });
    });
    const { levels } = project(await buildProjectionInput({ nowMs: NOW, calendar }));
    expect(levels?.health.contributions.find(({ goalId }) => goalId === 'complete-suppers')?.value).toBe(0.5);
  });

  it('with no unit is what it always was', async () => {
    await applySettings(read(file({ goals: [{ ...LIMIT, limit: { max: 2, per: 'week' } }] })), 'journal');
    const stored = recordsOf(ENTITY.goal).l;
    expect(stored.limit).toEqual({ max: 2, per: 'week' });
    expect(stored).not.toHaveProperty('ceiling');
    expect((await getProfile()).goals[0].limit).toEqual({ max: 2, per: 'week' });
    expect(read(await exportSettings()).goals?.[0].limit).toEqual({ max: 2, per: 'week', unit: null, cap: null });
  });
});

describe('the weights', () => {
  const health = async () => {
    const { levels } = project(await buildProjectionInput({ nowMs: NOW, calendar }));
    return levels!.health;
  };
  /** Stretch is done and nothing is known of the rest, so what is left is the weighing. */
  const expected = (essential: number) => 0.65 + 0.7 * ((essential * 1 + (3 + 3 + 1) * 0.5) / (essential + 7) - 0.5);

  it('are used exactly as the file has them, and as the app has them where it has none', async () => {
    const { weights, ...without } = JSON.parse(complete) as Record<string, unknown>;
    expect(weights).toBeDefined();
    await applySettings(read(JSON.stringify(without)), 'journal');
    await asking(({ habits }) => habits.check('complete-stretch', '2027-01-12'));
    expect((await health()).brightness).toBeCloseTo(expected(5), 10);
    await applySettings(read(complete), 'journal');
    expect((await health()).brightness).toBeCloseTo(expected(6), 10);
    expect((await health()).contributions.map(({ weight }) => weight).sort()).toEqual([1, 3, 3, 6]);
  });

  it('are read back in the preview, and are on no row and in no light\'s words', async () => {
    const weights = { essential: 61, important: 37, nice: 13 };
    const settings = { ...read(complete), weights };
    const change = (await previewSettings(settings, 'journal')).find(({ path }) => path === 'weights');
    expect(change).toMatchObject({ before: 'the app’s own', after: 'Essential 61, Important 37, Nice to have 13' });
    await applySettings(settings, 'journal');
    const input = await buildProjectionInput({ nowMs: NOW, calendar });
    const { health: light } = project(input).lights;
    const words = JSON.stringify([presentNow(input, project(input)), light, AREAS.map((area) => lightDetail(input, area))]);
    for (const number of ['61', '37', '13']) expect(words).not.toContain(`"${number}`);
    expect(AREAS.flatMap((area) => lightDetail(input, area).habits ?? []).some((row) => 'weight' in row)).toBe(false);
  });
});

it('a habit with no number has a circle, a month and a run, is never weighed, and is given no number', async () => {
  await applySettings(read(complete), 'device');
  await saveGoal({ id: 'complete-desk', text: 'Leave the desk before dark, most days' }, 'device');
  await asking(async ({ habits }) => {
    await habits.check('complete-desk', '2027-01-11');
    await habits.check('complete-desk', '2027-01-12');
    const row = habits.summaries('work').find(({ goalId }) => goalId === 'complete-desk');
    expect(row).toMatchObject({ kind: 'qualitative', checkable: true, cadenceWords: null, month: { days: 2 }, streak: { current: 2 } });
    expect(habits.month('complete-desk', '2027-01')?.runs).toEqual([{ from: '2027-01-11', to: '2027-01-12' }]);
  });
  const { levels } = project(await buildProjectionInput({ nowMs: NOW, calendar }));
  expect(levels?.work.contributions.map(({ goalId }) => goalId)).not.toContain('complete-desk');
  const out = read(await exportSettings()).goals?.find(({ id }) => id === 'complete-desk');
  expect(out).toMatchObject({ cadence: null, limit: null, measure: null, days: null, outcome: null, sources: { manual: true, pulse: 'off' } });
});

describe.each(['device', 'journal'] as const)('importing to the %s over a life already recorded', (target) => {
  it('changes nothing that was recorded, and merges nothing', async () => {
    await saveGoal({ id: 'mine', area: 'health', kind: 'wish', text: 'Row to the island', name: 'Swim', cadence: { count: 2, per: 'week', unit: 'days' } }, 'journal');
    await asking(async ({ habits, facts }) => {
      for (let day = 1; day <= 11; day += 1) await habits.check('mine', `2027-01-${String(day).padStart(2, '0')}`);
      const note = await createPulse('rowed out on the eleventh');
      await facts.applyFromNote({ pulseId: note.id, revision: 'r', atMs: NOW }, [{ goalId: 'mine', day: '2027-01-11', state: 'done' }]);
    });
    for (const day of ['2026-12-30', '2026-12-31']) await toggleCompletion('old-oars', day, true);
    await upsertDailyEntry('2026-12-31', { reflection: 'Ice on the slip.' });
    const kinds = [ENTITY.observation, ENTITY.pulse, ENTITY.habitCompletion, ENTITY.dailyEntry];
    const recorded = async () => {
      resetSession();
      await hydrate();
      return structuredClone(kinds.map((kind) => currentState()[kind]));
    };
    const before = await recorded();
    expect(before.every((bucket) => Object.keys(bucket ?? {}).length > 0)).toBe(true);
    const mine = (await getProfile()).goals.find(({ id }) => id === 'mine');

    const { gateway } = createLiveGateway();
    expect(await gateway.previewImport(complete)).toMatchObject({ ok: true, opensOn: 'device', places: { [target]: { goals: { added: 17, changed: 0, kept: 0 } } } });
    await applySettings(read(complete), target);
    expect(await recorded()).toEqual(before);
    const full = await getProfile();
    expect(full.goals).toHaveLength(18);
    expect(full.goals.find(({ id }) => id === 'mine')).toEqual(mine);
    await asking(({ habits }) => expect(habits.summaries('health').find(({ goalId }) => goalId === 'mine')).toMatchObject({ month: { days: 11 }, streak: { unit: 'week' } }));

    // The same file again, and then one from before any of this that names the same goals.
    await applySettings(read(complete), target);
    const V1 = ['id', 'area', 'kind', 'text', 'intentionYear'];
    const older = RAW.goals.map((goal) => ({
      ...Object.fromEntries(Object.entries(goal).filter(([key]) => V1.includes(key))),
      ...Object.fromEntries(['cadence', 'limit'].filter((key) => goal[key] !== undefined).map((key) => {
        const { count, max, per } = goal[key] as Record<string, unknown>;
        return [key, key === 'cadence' ? { count, per } : { max, per }];
      })),
    }));
    expect(await previewSettings(read(file({ goals: older })), target)).toEqual([]);
    await applySettings(read(file({ goals: older })), target);
    expect(await getProfile()).toEqual(full);
    expect(await recorded()).toEqual(before);

    await undoLastImport();
    expect((await getProfile()).goals).toEqual([mine]);
    expect(await recorded()).toEqual(before);
  });
});

/** What the build before would have put in the journal for these three: only what version one had. */
const IN_JOURNAL_ALREADY = ['complete-swim', 'complete-suppers', 'complete-supper-together'];
async function versionOneInJournal(): Promise<void> {
  for (const { id, area, kind, text } of RAW.goals.filter((goal) => IN_JOURNAL_ALREADY.includes(goal.id as string)) as unknown as Goal[]) {
    await saveGoal({ id, area, kind, text, ...(kind === 'limit' ? { limit: { max: 3, per: 'week' } } : { cadence: { count: 2, per: 'week' } }) }, 'journal');
  }
}

describe('a file that says more about goals the journal already has', () => {
  const goalsNow = async () => (await getProfile()).goals;

  it('says what this device cannot take, leaves it alone, says so again, and offers it nowhere as a change', async () => {
    await versionOneInJournal();
    const before = (await goalsNow()).filter(({ id }) => IN_JOURNAL_ALREADY.includes(id));
    const { gateway } = createLiveGateway();

    const first = await gateway.previewImport(complete);
    if (!first.ok) throw new Error(first.error);
    expect(first).toMatchObject({ opensOn: 'journal', holds: { goals: 17, habits: 12, intentions: 5 } });
    const { device, journal } = first.places;
    expect(device.goals).toEqual({ added: 14, changed: 0, kept: 3 });
    expect(journal.goals).toEqual({ added: 14, changed: 3, kept: 0 });
    expect(journal.keptInJournal).toEqual([]);
    expect(device.keptInJournal).toHaveLength(3);
    // No name is in both lists: a thing is a change here or it is not.
    const offered = device.changes.map(({ path }) => path);
    expect(device.keptInJournal.filter((name) => offered.includes(name))).toEqual([]);

    const events = await outboxSize();
    expect(await gateway.applyImport(first.token, 'device')).toEqual({ keptInJournal: device.keptInJournal });
    expect(await outboxSize()).toBe(events);
    expect((await goalsNow()).filter(({ id }) => IN_JOURNAL_ALREADY.includes(id))).toEqual(before);
    expect(await goalsNow()).toHaveLength(17);

    const second = await gateway.previewImport(complete);
    if (!second.ok) throw new Error(second.error);
    expect(second.places.device).toEqual({ changes: [], keptInJournal: device.keptInJournal, goals: { added: 0, changed: 0, kept: 3 } });
  });

  it.each([['straight away', false], ['after this device was tried first', true]])('goes into the journal whole, %s', async (_, deviceFirst) => {
    await versionOneInJournal();
    const { gateway } = createLiveGateway();
    if (deviceFirst) await applySettings(read(complete), 'device');
    const preview = await gateway.previewImport(complete);
    if (!preview.ok) throw new Error(preview.error);
    expect(preview.opensOn).toBe('journal');
    expect(await gateway.applyImport(preview.token, 'journal')).toEqual({ keptInJournal: [] });

    resetSession();
    const goals = await goalsNow();
    expect(goals).toHaveLength(17);
    expect(goals.every(({ scope }) => scope === 'journal')).toBe(true);
    expect(goals.filter(checkable)).toHaveLength(12);
    for (const written of RAW.goals) {
      const kept = goals.find(({ id }) => id === written.id) as unknown as Record<string, unknown>;
      for (const field of FIELDS) {
        if (written[field] !== undefined) expect(said(kept[field]), `${String(written.id)}.${field}`).toEqual(written[field]);
      }
    }
    expect(recordsOf(ENTITY.goal)['complete-suppers']).toMatchObject({ limit: null, ceiling: { max: 2, per: 'week', unit: 'days', cap: 0.7 } });

    const again = await gateway.previewImport(complete);
    expect(again).toMatchObject({ opensOn: 'device', places: { journal: { changes: [], keptInJournal: [] }, device: { changes: [], keptInJournal: [] } } });
  });
});

it('on another device the ticks are kept without their goals, and are there when the file arrives', async () => {
  await applySettings(read(complete), 'device');
  await asking(async ({ habits }) => {
    await habits.check('complete-stretch', '2027-01-11');
    await habits.check('complete-stretch', '2027-01-12');
  });

  // The other device has the journal and not this one's private settings.
  await undoLastImport();
  resetSession();
  expect((await getProfile()).goals).toEqual([]);
  await asking(({ habits }) => {
    expect(AREAS.flatMap((area) => habits.summaries(area))).toEqual([]);
    expect(habits.month('complete-stretch', '2027-01')).toBeNull();
  });
  const input = await buildProjectionInput({ nowMs: NOW, calendar });
  expect(() => [presentNow(input, project(input)), ...AREAS.map((area) => lightDetail(input, area))]).not.toThrow();
  expect(Object.keys(recordsOf(ENTITY.observation))).toHaveLength(2);

  await applySettings(read(complete), 'device');
  await asking(({ habits }) =>
    expect(habits.summaries('health').find(({ goalId }) => goalId === 'complete-stretch')).toMatchObject({ month: { days: 2 }, streak: { current: 2 } })
  );
});
