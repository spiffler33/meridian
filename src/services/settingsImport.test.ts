/**
 * The private settings import.
 *
 * The file comes from outside, holds the owner's private life, and changes what
 * the app believes about it. Three promises are pinned here, each at the place
 * it would break: what is shown is what lands, a private import never puts one
 * event in the outbox, and taking it back puts back exactly what it replaced —
 * and nothing the owner has touched since.
 *
 * The example in the docs is the main fixture, so the documentation cannot
 * describe a format the app does not read.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

/** The two writes an import can make, each able to fail on demand: the outbox, and the device-only profile. */
const failures = vi.hoisted(() => ({ enqueue: false, profile: false }));
vi.mock('../lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/db')>();
  const profileWrite = (key: string) => {
    if (failures.profile && key === 'direction:profile') throw new Error('the profile could not be stored');
  };
  return {
    ...actual,
    enqueue: async (events: Parameters<typeof actual.enqueue>[0]) => {
      if (failures.enqueue) throw new Error('the outbox is unavailable');
      return actual.enqueue(events);
    },
    setMeta: async (key: Parameters<typeof actual.setMeta>[0], value: unknown) => {
      profileWrite(key);
      return actual.setMeta(key, value);
    },
    deleteMeta: async (key: Parameters<typeof actual.deleteMeta>[0]) => {
      profileWrite(key);
      return actual.deleteMeta(key);
    },
  };
});

import example from '../../docs/meridian-2027/examples/settings.example.json?raw';
import habitsExample from '../../docs/meridian-2027/examples/settings-habits.example.json?raw';
import { closeDb, getMeta, outboxSize, peekOutbox, setMeta, setToken } from '../lib/db';
import type { OutboxRecord } from '../lib/db';
import { ENTITY, resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import { endContext, getProfile, removeGoal, saveContext, saveGoal, savePreferences } from './direction';
import {
  applySettings,
  currentSettings,
  diffSettings,
  exportSettings,
  getLastImport,
  parseSettingsFile,
  previewSettings,
  SETTINGS_FORMAT,
  SETTINGS_MAX_CHARS,
  undoLastImport,
} from './settingsImport';
import type { SettingsFile } from './settingsImport';

const NOW = Date.parse('2027-01-12T06:15:00.000Z');

/** A file, as text. `format` and `version` are filled in; everything else is as given. */
const file = (body: Record<string, unknown>): string => JSON.stringify({ format: SETTINGS_FORMAT, version: 1, ...body });

function read(text: string): SettingsFile {
  const parsed = parseSettingsFile(text);
  if (!parsed.ok) throw new Error(`refused: ${JSON.stringify(parsed.errors)}`);
  return parsed.settings;
}

const EXAMPLE = read(example);

async function written(): Promise<JournalEvent[]> {
  return peekOutbox<JournalEvent & OutboxRecord>();
}

const GOAL = { id: 'g-1', area: 'health', kind: 'wish', text: 'move most days', cadence: { count: 3, per: 'week' } };
const CONTEXT = { id: 'c-1', label: 'Lantern week', startDay: '2027-01-11', endDay: '2027-01-15', zone: 'Asia/Singapore', effect: 'protect' };

beforeEach(() => {
  failures.enqueue = false;
  failures.profile = false;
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

// -----------------------------------------------------------------------------

describe('reading a file', () => {
  it('reads the documented example with nothing left over', () => {
    const parsed = parseSettingsFile(example);
    expect(parsed).toMatchObject({ ok: true, ignored: [] });
    expect(EXAMPLE.goals).toHaveLength(3);
    expect(EXAMPLE.contexts?.[1]).toMatchObject({ endDay: null, window: { startMin: 1200, endMin: 1290 } });
    expect(EXAMPLE.mappings?.activities?.['lighthouse-walk']).toEqual(['health', 'family']);
  });

  it('refuses what is not one of these files, and says only that', () => {
    const refusal = (text: string) => {
      const parsed = parseSettingsFile(text);
      return parsed.ok ? [] : parsed.errors.map((error) => error.path);
    };
    expect(refusal('{ not json')).toEqual(['']);
    expect(refusal('[]')).toEqual(['']);
    expect(refusal('null')).toEqual(['']);
    expect(refusal(JSON.stringify({ version: 1, labels: 7 }))).toEqual(['format']);
    expect(refusal(JSON.stringify({ format: SETTINGS_FORMAT, version: 2, labels: 7 }))).toEqual(['version']);
    expect(refusal(`"${'x'.repeat(SETTINGS_MAX_CHARS)}"`)).toEqual(['']);
  });

  it.each<[string, Record<string, unknown>]>([
    ['timeZone', { timeZone: 'Atlantis/Lost_City' }],
    ['timeZone', { timeZone: null }],
    ['labels', { labels: ['Studio'] }],
    ['labels.work', { labels: { work: '   ' } }],
    ['labels.work', { labels: { work: 'x'.repeat(61) } }],
    ['mappings.domains.craft[1]', { mappings: { domains: { craft: ['build', 'garden'] } } }],
    ['mappings.domains.craft', { mappings: { domains: { craft: 'build' } } }],
    ['workMorning.window', { workMorning: { enabled: true, window: { startMin: 840, endMin: 480 } } }],
    ['workMorning.window.endMin', { workMorning: { enabled: true, window: { startMin: 480, endMin: 1500 } } }],
    ['workMorning.window.days', { workMorning: { window: { startMin: 480, endMin: 840, days: [] } } }],
    ['workMorning.parts[1].id', { workMorning: { window: { startMin: 1, endMin: 2 }, parts: [{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }] } }],
    ['openContextFadeDays', { openContextFadeDays: 0 }],
    ['openContextFadeDays', { openContextFadeDays: 7.5 }],
    ['goals', { goals: { ...GOAL } }],
    ['goals[0].id', { goals: [{ ...GOAL, id: undefined }] }],
    ['goals[0].area', { goals: [{ ...GOAL, area: 'garden' }] }],
    ['goals[0].cadence.count', { goals: [{ ...GOAL, cadence: { count: 0, per: 'week' } }] }],
    ['goals[0].cadence.per', { goals: [{ ...GOAL, cadence: { count: 1, per: 'year' } }] }],
    ['goals[0].cadence', { goals: [{ ...GOAL, kind: 'limit' }] }],
    ['goals[0].limit', { goals: [{ ...GOAL, limit: { max: 2, per: 'week' } }] }],
    ['goals[0].intentionYear', { goals: [{ ...GOAL, intentionYear: 27 }] }],
    ['goals[0].active', { goals: [{ ...GOAL, active: 'yes' }] }],
    ['goals[0].counts.habits[0]', { goals: [{ ...GOAL, counts: { habits: [4] } }] }],
    ['goals[1].id', { goals: [GOAL, GOAL] }],
    ['contexts[0].startDay', { contexts: [{ ...CONTEXT, startDay: '2027-02-30' }] }],
    ['contexts[0].endDay', { contexts: [{ ...CONTEXT, endDay: '2027-01-10' }] }],
    ['contexts[0].zone', { contexts: [{ ...CONTEXT, zone: 'Nowhere' }] }],
    ['contexts[0].effect', { contexts: [{ ...CONTEXT, effect: 'overrule' }] }],
    ['contexts[0].strength', { contexts: [{ ...CONTEXT, strength: 'iron' }] }],
  ])('names the path when %s is wrong', (path, body) => {
    const parsed = parseSettingsFile(file(body));
    expect(parsed.ok).toBe(false);
    expect(parsed.ok ? [] : parsed.errors.map((error) => error.path)).toContain(path);
  });

  it('finds everything wrong in one pass, and repeats none of what was written', () => {
    const parsed = parseSettingsFile(
      file({ timeZone: 'secret-place', goals: [{ ...GOAL, area: 'secret-area', text: '' }], contexts: [{ ...CONTEXT, label: 9 }] })
    );
    expect(parsed.ok ? [] : parsed.errors.map((error) => error.path)).toEqual([
      'timeZone',
      'goals[0].area',
      'goals[0].text',
      'contexts[0].label',
    ]);
    expect(JSON.stringify(parsed)).not.toContain('secret');
  });

  it('reports a field it does not know by path, and keeps nothing of it', async () => {
    const text = file({
      labels: { work: 'Studio', garden: 'x-planted' },
      token: 'x-planted',
      onImport: 'x-planted()',
      fetch: 'https://example.invalid/x-planted',
      goals: [{ ...GOAL, action: { type: 'x-planted' }, window: { startMin: 1, endMin: 2, x: 'x-planted' } }],
      contexts: [{ ...CONTEXT, script: 'x-planted' }],
    });
    const parsed = parseSettingsFile(text);
    expect(parsed.ignored).toEqual([
      'token',
      'onImport',
      'fetch',
      'labels.garden',
      'goals[0].action',
      'goals[0].window.x',
      'contexts[0].script',
    ]);
    const settings = read(text);
    expect(JSON.stringify(settings)).not.toContain('x-planted');
    await applySettings(settings, 'journal');
    await applySettings(read(file({ labels: { self: 'Me' } })), 'device');
    const everything = [await written(), await getMeta('direction:profile'), await getMeta('direction:lastImport')];
    expect(JSON.stringify(everything)).not.toContain('x-planted');
  });

  it('carries a machine label named like a prototype as the label it is', async () => {
    const settings = read(`{"format":"${SETTINGS_FORMAT}","version":1,"mappings":{"activities":{"__proto__":["health"],"constructor":["build"]}}}`);
    await applySettings(settings, 'device');
    const { activities } = (await getProfile()).preferences.mappings;
    expect(Object.entries(activities)).toEqual([['__proto__', ['health']], ['constructor', ['build']]]);
  });
});

describe('the preview', () => {
  it('lists what would change, in words, and writes nothing — so closing it is cancelling', async () => {
    const rows = await previewSettings(EXAMPLE, 'device');
    const byPath = new Map(rows.map((row) => [row.path, row]));
    expect(byPath.get('labels.work')).toEqual({ path: 'labels.work', label: 'Name for Work', before: 'Work', after: 'Lantern studio' });
    expect(byPath.get('timeZone')).toMatchObject({ before: 'follows this device', after: 'Pacific/Auckland' });
    expect(byPath.get('mappings.activities.lighthouse-walk')).toMatchObject({ before: null, after: 'Health, Family' });
    expect(byPath.get('mappings.activities.paperwork')).toMatchObject({ after: 'supports no area' });
    expect(byPath.get('workMorning')).toMatchObject({
      before: 'not set up',
      after: '08:30–12:30, Mon–Thu · Answer lantern orders, Set up the apprentice, Finish one lantern',
    });
    expect(byPath.get('goals.example-goal-late')).toEqual({
      path: 'goals.example-goal-late',
      label: 'Goal · Late nights at the workbench',
      before: null,
      after: 'Late nights at the workbench · Self · limit · at most 2 per week · counts late-bench',
    });
    expect(byPath.get('contexts.example-context-festival')?.after).toContain('2027-02-05 to 2027-02-08');
    // Seven days is already what applies. It is not a change, so it is not shown.
    expect(byPath.has('openContextFadeDays')).toBe(false);

    expect(await outboxSize()).toBe(0);
    expect(await getMeta('direction:profile')).toBeUndefined();
    expect(await getLastImport()).toBeNull();
    expect((await undoLastImport()).status).toBe('nothing');
  });

  it('shows only the part of a goal that moves', async () => {
    await applySettings(read(file({ goals: [GOAL] })), 'device');
    const next = read(file({ goals: [{ ...GOAL, cadence: { count: 4, per: 'week' }, intentionYear: 2027 }] }));
    expect(await previewSettings(next, 'device')).toEqual([
      {
        path: 'goals.g-1',
        label: 'Goal · move most days',
        before: 'at least 3 per week · no year',
        after: 'at least 4 per week · intention for 2027',
      },
    ]);
  });

  it('takes a goal in the file as the whole of it: a field removed there is removed here', async () => {
    await applySettings(read(file({ goals: [GOAL] })), 'device');
    const { cadence, ...without } = GOAL;
    expect(cadence).toBeDefined();
    const incoming = read(file({ goals: [without] }));
    expect(await previewSettings(incoming, 'device')).toMatchObject([{ before: 'at least 3 per week', after: 'no cadence' }]);
    await applySettings(incoming, 'device');
    expect((await getProfile()).goals[0]).not.toHaveProperty('cadence');
  });

  it('is a pure comparison when handed two files', () => {
    expect(diffSettings(EXAMPLE, EXAMPLE)).toEqual([]);
    const changed: SettingsFile = { ...EXAMPLE, labels: { work: 'Atelier' } };
    const before = JSON.stringify(EXAMPLE);
    expect(diffSettings(EXAMPLE, changed)).toEqual([
      { path: 'labels.work', label: 'Name for Work', before: 'Lantern studio', after: 'Atelier' },
    ]);
    // Silence about the rest of the file is not a request to remove it.
    expect(diffSettings(EXAMPLE, read(file({ goals: [], mappings: { domains: {} } })))).toEqual([]);
    expect(JSON.stringify(EXAMPLE)).toBe(before);
  });
});

describe('importing onto this device only', () => {
  it('applies the whole file and puts nothing in the journal', async () => {
    const receipt = await applySettings(EXAMPLE, 'device');
    expect(receipt).toMatchObject({ target: 'device', atMs: NOW, skipped: [] });
    const { preferences, goals, contexts } = await getProfile();
    expect(preferences.timeZone).toBe('Pacific/Auckland');
    expect(preferences.labels).toMatchObject({ work: 'Lantern studio', build: 'Boatshed', self: 'Self' });
    expect(goals).toHaveLength(3);
    expect(goals.every((goal) => goal.scope === 'device' && goal.provenance.source === 'import')).toBe(true);
    // Through the 8th: ends as the 9th opens in Auckland.
    const festival = contexts.find((context) => context.id === 'example-context-festival');
    expect(new Date(festival?.endMs ?? 0).toISOString()).toBe('2027-02-08T11:00:00.000Z');
    expect(festival).toMatchObject({ affirmedAtMs: NOW, scope: 'device' });
    expect(await outboxSize()).toBe(0);
  });

  it('is the same settings after a second import, not a second copy', async () => {
    await applySettings(EXAMPLE, 'device');
    const first = await getProfile();
    vi.setSystemTime(NOW + 86_400_000);
    const again = await applySettings(EXAMPLE, 'device');
    expect(again.applied).toEqual([]);
    expect(await getProfile()).toEqual(first);
    // The empty one did not become "the last import": the real one can still be undone.
    expect((await getLastImport())?.atMs).toBe(NOW);
  });

  it('will not store an edit the journal would hide, and says why', async () => {
    await saveGoal({ id: 'g-1', area: 'health', kind: 'wish', text: 'move most days', cadence: { count: 3, per: 'week' } }, 'journal');
    const incoming = read(file({ labels: { work: 'Studio' }, goals: [{ ...GOAL, text: 'move every day' }] }));
    const before = await outboxSize();
    const receipt = await applySettings(incoming, 'device');
    expect(receipt.applied.map((row) => row.path)).toEqual(['labels.work']);
    expect(receipt.skipped).toMatchObject([{ path: 'goals.g-1', blocked: expect.stringContaining('journal') }]);
    expect((await getProfile()).goals).toMatchObject([{ text: 'move most days', scope: 'journal' }]);
    expect(await outboxSize()).toBe(before);
  });
});

describe('importing into the journal', () => {
  it('writes one event per record, all in one commit, and then none', async () => {
    await applySettings(EXAMPLE, 'journal');
    const events = await written();
    expect(events.map((event) => [event.type, event.entity, event.entityId])).toEqual([
      ['upsert', ENTITY.directionPrefs, 'direction'],
      ['upsert', ENTITY.goal, 'example-goal-swim'],
      ['upsert', ENTITY.goal, 'example-goal-supper'],
      ['upsert', ENTITY.goal, 'example-goal-late'],
      ['upsert', ENTITY.context, 'example-context-festival'],
      ['upsert', ENTITY.context, 'example-context-evenings'],
    ]);
    expect(new Set(events.map((event) => event.ts)).size).toBe(1);
    expect(Object.keys(events[0].fields ?? {}).sort()).toEqual([
      'labels', 'mapActivities', 'mapCalendars', 'mapDomains', 'mapHabits', 'timeZone', 'workMorning',
    ]);
    await applySettings(EXAMPLE, 'journal');
    expect(await outboxSize()).toBe(events.length);
    expect(await getMeta('direction:profile')).toBeUndefined();
  });

  it('writes only the fields that moved, and leaves the rest of a record to whoever set it', async () => {
    await saveGoal({ id: 'g-1', area: 'health', kind: 'wish', text: 'move most days', cadence: { count: 3, per: 'week' } }, 'journal');
    await savePreferences({ mappings: { domains: { kin: ['family'] } }, labels: { self: 'Me' } }, 'journal');
    const before = await outboxSize();
    await applySettings(read(file({ labels: { work: 'Studio' }, mappings: { domains: { craft: ['build'] } }, goals: [{ ...GOAL, text: 'move every day' }] })), 'journal');
    expect((await written()).slice(before).map((event) => event.fields)).toEqual([
      { labels: { self: 'Me', work: 'Studio' }, mapDomains: { kin: ['family'], craft: ['build'] } },
      { text: 'move every day' },
    ]);
    expect((await getProfile()).goals[0].provenance.source).toBe('direction');
  });

  it('takes only what the owner ticked', async () => {
    const receipt = await applySettings(EXAMPLE, 'journal', ['labels.work', 'goals.example-goal-swim', 'nothing.like.this']);
    expect(receipt.applied.map((row) => row.path)).toEqual(['labels.work', 'goals.example-goal-swim']);
    expect((await written()).map((event) => event.fields)).toEqual([
      { labels: { work: 'Lantern studio' } },
      expect.objectContaining({ text: 'In the harbour a few times a week' }),
    ]);
  });

  it('is the explicit save a private profile waits for, and says so on every row', async () => {
    await applySettings(EXAMPLE, 'device');
    expect(await outboxSize()).toBe(0);
    const rows = await previewSettings(EXAMPLE, 'journal');
    expect(rows.find((row) => row.path === 'labels.work')).toMatchObject({
      before: 'Lantern studio · on this device only',
      after: 'Lantern studio · saved to the journal',
    });
    expect(rows.find((row) => row.path === 'goals.example-goal-swim')).toMatchObject({
      before: 'on this device only',
      after: 'saved to the journal',
    });
    const before = await getProfile();
    await applySettings(EXAMPLE, 'journal');
    expect(await getMeta('direction:profile')).toBeUndefined();
    const after = await getProfile();
    expect(after.preferences).toEqual(before.preferences);
    expect(after.goals.map((goal) => goal.scope)).toEqual(['journal', 'journal', 'journal']);
    expect(await previewSettings(EXAMPLE, 'journal')).toEqual([]);
  });

  it('does not restart a context the owner has ended', async () => {
    await applySettings(read(file({ contexts: [CONTEXT] })), 'journal');
    await endContext('c-1', NOW + 1_000);
    expect((await applySettings(read(file({ contexts: [CONTEXT] })), 'journal')).applied).toEqual([]);
    expect((await getProfile()).contexts[0].endedAtMs).toBe(NOW + 1_000);
  });
});

describe('taking it back', () => {
  it('leaves this device as it was, the private profile included', async () => {
    await savePreferences({ labels: { work: 'Atelier' } }, 'device');
    const before = await getProfile();
    await applySettings(EXAMPLE, 'device');
    expect(await undoLastImport()).toMatchObject({ status: 'undone', kept: [] });
    expect(await getProfile()).toEqual(before);
    expect(await getMeta('direction:profile')).toMatchObject({ prefs: { labels: { work: 'Atelier' } }, goals: {}, contexts: {} });
    expect((await undoLastImport()).status).toBe('nothing');
    expect(await outboxSize()).toBe(0);
  });

  it('restores a journal import by writing, never by erasing', async () => {
    await saveGoal({ id: 'g-1', area: 'health', kind: 'wish', text: 'move most days', cadence: { count: 3, per: 'week' } }, 'journal');
    const before = await getProfile();
    await applySettings(read(file({ labels: { work: 'Studio' }, workMorning: { window: { startMin: 480, endMin: 840 } }, goals: [{ ...GOAL, text: 'move every day' }], contexts: [CONTEXT] })), 'journal');
    const imported = await outboxSize();
    expect((await undoLastImport()).status).toBe('undone');
    expect(await getProfile()).toEqual(before);
    expect((await written()).slice(imported).map(({ type, entity, fields }) => [type, entity, fields])).toEqual([
      ['upsert', ENTITY.directionPrefs, { labels: {}, workMorning: null }],
      ['upsert', ENTITY.goal, { text: 'move most days' }],
      ['delete', ENTITY.context, undefined],
    ]);
  });

  it('leaves alone whatever has been changed since', async () => {
    await applySettings(read(file({ labels: { work: 'Studio', self: 'Me' }, goals: [GOAL], contexts: [CONTEXT] })), 'journal');
    await savePreferences({ labels: { work: 'Atelier' } }, 'journal');
    await saveContext({ id: 'c-1', pinned: true }, 'journal');
    const undo = await undoLastImport();
    expect(undo).toEqual({ status: 'partial', restored: ['labels.self', 'goals.g-1'], kept: ['labels.work', 'contexts.c-1'] });
    const { preferences, goals, contexts } = await getProfile();
    expect(preferences.labels).toMatchObject({ work: 'Atelier', self: 'Self' });
    expect(goals).toEqual([]);
    expect(contexts).toMatchObject([{ id: 'c-1', pinned: true }]);
  });

  it('says so when none of it is the import\'s any more, and writes nothing', async () => {
    await applySettings(read(file({ goals: [GOAL] })), 'journal');
    await saveGoal({ id: 'g-1', text: 'move, mostly' }, 'journal');
    const before = await outboxSize();
    expect(await undoLastImport()).toEqual({ status: 'stale', restored: [], kept: ['goals.g-1'] });
    expect(await outboxSize()).toBe(before);
  });

  it('is finished when the owner already undid it by hand', async () => {
    await applySettings(read(file({ goals: [GOAL] })), 'journal');
    await removeGoal('g-1');
    expect(await undoLastImport()).toEqual({ status: 'undone', restored: [], kept: [] });
    expect((await getProfile()).goals).toEqual([]);
  });

  it('puts a record that was moved out of the private tier back into it', async () => {
    await applySettings(read(file({ goals: [GOAL] })), 'device');
    await applySettings(read(file({ goals: [GOAL] })), 'journal');
    expect((await undoLastImport()).status).toBe('undone');
    expect((await getProfile()).goals).toMatchObject([{ id: 'g-1', scope: 'device' }]);
  });

  it('keeps the previous way back when an import fails to land', async () => {
    await applySettings(read(file({ labels: { work: 'Studio' } })), 'journal');
    const first = await getLastImport();
    failures.enqueue = true;
    await expect(applySettings(EXAMPLE, 'journal')).rejects.toThrow('the outbox is unavailable');
    failures.enqueue = false;
    expect(await getLastImport()).toEqual(first);
    expect((await undoLastImport()).status).toBe('undone');
    expect((await getProfile()).preferences.labels.work).toBe('Work');
  });
});

describe('interrupted between the two places', () => {
  it('never leaves a record in neither, whichever way it was going', async () => {
    const incoming = read(file({ goals: [GOAL] }));
    const words = async () => (await getProfile()).goals.map((goal) => goal.text);

    // Out of the private tier: the journal has it before this device lets go.
    await applySettings(incoming, 'device');
    failures.profile = true;
    await expect(applySettings(incoming, 'journal')).rejects.toThrow('the profile could not be stored');
    failures.profile = false;
    expect(await words()).toEqual(['move most days']);

    // And back into it: this device has it before the journal lets go.
    await applySettings(read(file({ labels: { self: 'Me' } })), 'journal');
    await removeGoal('g-1');
    await applySettings(incoming, 'device');
    await applySettings(incoming, 'journal');
    failures.enqueue = true;
    await expect(undoLastImport()).rejects.toThrow('the outbox is unavailable');
    failures.enqueue = false;
    expect(await words()).toEqual(['move most days']);
    expect(await getMeta('direction:profile')).toMatchObject({ goals: { 'g-1': { text: 'move most days' } } });
  });

  it('keeps the way back for an import that landed in one place and failed in the other', async () => {
    await applySettings(read(file({ labels: { work: 'Studio' } })), 'device');
    failures.profile = true;
    await expect(applySettings(read(file({ labels: { work: 'Studio', self: 'Me' } })), 'journal')).rejects.toThrow();
    failures.profile = false;
    expect(await outboxSize()).toBe(1);
    expect((await getLastImport())?.applied.map((row) => row.path)).toEqual(['labels.work', 'labels.self']);
    // Nothing landed at all: the way back is still the last one that did.
    failures.enqueue = true;
    await expect(applySettings(read(file({ labels: { family: 'Kin' } })), 'journal')).rejects.toThrow();
    failures.enqueue = false;
    expect((await getLastImport())?.applied.map((row) => row.path)).toEqual(['labels.work', 'labels.self']);
    await undoLastImport();
    expect((await getProfile()).preferences.labels.self).toBe('Self');
  });
});

describe('out again', () => {
  it('writes a file that reads back as exactly what it came from', async () => {
    await applySettings(EXAMPLE, 'device');
    const text = await exportSettings();
    const parsed = parseSettingsFile(text);
    expect(parsed).toMatchObject({ ok: true, ignored: [] });
    expect(diffSettings(EXAMPLE, read(text))).toEqual([]);
    expect(diffSettings(read(text), EXAMPLE)).toEqual([]);
    expect(await previewSettings(read(text), 'device')).toEqual([]);
  });

  it('carries what was chosen, not the defaults, and nothing that is over', async () => {
    expect(await currentSettings()).toEqual({ format: SETTINGS_FORMAT, version: 1 });
    await applySettings(read(file({ contexts: [CONTEXT] })), 'journal');
    await endContext('c-1', NOW);
    await saveGoal({ id: 'g-2', area: 'self', kind: 'wish', text: 'read slowly', active: false }, 'device');
    // Over by the calendar rather than by hand, and over all the same.
    await saveContext({ id: 'c-past', label: 'Lantern week', startDay: '2027-01-01', endDay: '2027-01-11', zone: 'Asia/Singapore', effect: 'protect' }, 'device');
    expect(await currentSettings()).toMatchObject({ goals: [{ id: 'g-2', active: false }] });
    expect(await currentSettings()).not.toHaveProperty('contexts');
  });

  it('cannot carry a secret, though they live in the same store', async () => {
    await setToken('not-a-real-token-a');
    await setMeta('claudeApiKey', 'not-a-real-key-b');
    await applySettings(EXAMPLE, 'device');
    const text = await exportSettings();
    expect(text).not.toContain('not-a-real-token');
    expect(text).not.toContain('not-a-real-key');
  });
});

describe('habits', () => {
  const HABITS = read(habitsExample);

  it('reads the documented example with nothing left over, and it comes back out the same', async () => {
    expect(parseSettingsFile(habitsExample)).toMatchObject({ ok: true, ignored: [] });
    await applySettings(HABITS, 'journal');
    const out = await exportSettings();
    expect(parseSettingsFile(out)).toMatchObject({ ok: true, ignored: [] });
    expect(diffSettings(HABITS, read(out))).toEqual([]);
    expect(await previewSettings(read(out), 'journal')).toEqual([]);
    const { goals, preferences } = await getProfile();
    const byName = new Map(goals.map((goal) => [goal.name, goal]));
    expect(byName.get('Bench')).toMatchObject({ cadence: { count: 7.5, per: 'week', unit: 'hours' }, days: [1, 2, 3, 4] });
    expect(byName.get('Orchard')?.cadence).toEqual({ count: 1, per: 'month' });
    expect(byName.get('Lamps left on')?.limit).toEqual({ max: 2, per: 'week', unit: 'days', cap: 0.5 });
    expect(byName.get('Loom')?.measure).toEqual({ unit: 'metres', atLeast: 2 });
    expect(byName.get('Permit')?.outcome).toBe(true);
    expect(preferences).toMatchObject({ weekStart: 7, weights: { essential: 6 } });
  });

  it('puts a goal back exactly when its export is brought in after it has changed, and undoes that exactly', async () => {
    await applySettings(read(file({ goals: [GOAL] })), 'journal');
    const plain = await exportSettings();
    await saveGoal({ id: 'g-1', name: 'Move', importance: 'nice', cadence: { count: 2, per: 'month', unit: 'hours' } }, 'journal');
    const habit = (await getProfile()).goals[0];
    expect(await previewSettings(read(plain), 'journal')).toEqual([
      {
        path: 'goals.g-1',
        label: 'Goal · move most days',
        before: 'at least 2 hours per month · called Move · Nice to have',
        after: 'at least 3 per week · no short name · no stated importance',
      },
    ]);
    await applySettings(read(plain), 'journal');
    expect((await getProfile()).goals[0]).not.toHaveProperty('name');
    expect((await getProfile()).goals[0].cadence).toEqual({ count: 3, per: 'week' });
    await undoLastImport();
    expect((await getProfile()).goals[0]).toEqual(habit);
  });

  it('an older file says nothing of what it has never heard of', async () => {
    await saveGoal({ ...GOAL, area: 'health', kind: 'wish', cadence: { count: 3, per: 'week', unit: 'hours' }, name: 'Move', sources: { manual: true, pulse: 'direct' } }, 'journal');
    expect(await previewSettings(read(file({ goals: [GOAL] })), 'journal')).toEqual([]);
  });

  it('changes nothing until it is applied, and then only what was chosen', async () => {
    await saveGoal({ ...GOAL, area: 'health', kind: 'wish', cadence: { count: 3, per: 'week' }, importance: 'essential' }, 'journal');
    const incoming = read(file({ weekStart: 7, goals: [{ ...GOAL, importance: 'nice' }] }));
    const changes = await previewSettings(incoming, 'journal');
    expect(changes.map(({ path, before, after }) => [path, before, after])).toEqual([
      ['weekStart', 'Mon', 'Sun'],
      ['goals.g-1', 'Essential', 'Nice to have'],
    ]);
    expect((await getProfile()).goals[0].importance).toBe('essential');
    await applySettings(incoming, 'journal', ['weekStart']);
    expect(await getProfile()).toMatchObject({ preferences: { weekStart: 7 }, goals: [{ importance: 'essential' }] });
  });

  it.each<[string, Record<string, unknown>]>([
    ['weekStart', { weekStart: 0 }],
    ['weights.nice', { weights: { nice: -1 } }],
    ['weights', { weights: {} }],
    ['goals[0].cadence.count', { goals: [{ ...GOAL, cadence: { count: 2.5, per: 'week', unit: 'days' } }] }],
    ['goals[0].cadence.count', { goals: [{ ...GOAL, cadence: { count: 0, per: 'week', unit: 'hours' } }] }],
    ['goals[0].cadence.unit', { goals: [{ ...GOAL, cadence: { count: 2, per: 'week', unit: ' ' } }] }],
    ['goals[0].limit.cap', { goals: [{ ...GOAL, kind: 'limit', cadence: null, limit: { max: 1, per: 'week', cap: 0.1 } }] }],
    ['goals[0].measure.unit', { goals: [{ ...GOAL, measure: { unit: 'days', atLeast: 1 } }] }],
    ['goals[0].measure', { goals: [{ ...GOAL, measure: { unit: 'hours' } }] }],
    ['goals[0].measure', { goals: [{ ...GOAL, measure: { unit: 'hours', atLeast: 9, atMost: 8 } }] }],
    ['goals[0].days', { goals: [{ ...GOAL, days: [] }] }],
    ['goals[0].days[1]', { goals: [{ ...GOAL, days: [1, 8] }] }],
    ['goals[0].importance', { goals: [{ ...GOAL, importance: 'vital' }] }],
    ['goals[0].sources', { goals: [{ ...GOAL, sources: {} }] }],
    ['goals[0].sources.pulse', { goals: [{ ...GOAL, sources: { manual: true, pulse: 'loud' } }] }],
    ['goals[0].sources.manual', { goals: [{ ...GOAL, sources: { manual: 'yes' } }] }],
    ['goals[0].outcome', { goals: [{ ...GOAL, outcome: 'yes' }] }],
    ['goals[0].startDay', { goals: [{ ...GOAL, startDay: 'soon' }] }],
    ['goals[0].aliases[0]', { goals: [{ ...GOAL, aliases: [7] }] }],
  ])('names the path when %s is wrong', (path, body) => {
    const parsed = parseSettingsFile(file(body));
    expect(parsed.ok ? [] : parsed.errors.map((error) => error.path)).toEqual([path]);
  });
});
