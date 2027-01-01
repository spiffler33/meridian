/**
 * The direction service: two tiers, one command.
 *
 * What can go wrong here goes wrong silently. A device-only profile that leaks
 * one event into the journal has published something private and looks fine on
 * screen. A completion written twice, or undone over another device's edit,
 * looks fine too. So most of these tests look past the return value at the
 * outbox: what was written is the claim, and how many times is the other half.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const flush = vi.hoisted(() => vi.fn());
vi.mock('../lib/sync', () => ({ scheduleFlush: flush }));

/** Lets one `enqueue` fail on demand; every other call passes straight through. */
const failures = vi.hoisted(() => ({ enqueue: false }));
vi.mock('../lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/db')>();
  return {
    ...actual,
    enqueue: async (events: Parameters<typeof actual.enqueue>[0]) => {
      if (failures.enqueue) throw new Error('the outbox is unavailable');
      return actual.enqueue(events);
    },
  };
});

import { deviceTimeZone } from '../lib/calendar';
import { closeDb, getMeta, outboxSize, peekOutbox, putCachedFile, setMeta } from '../lib/db';
import type { OutboxRecord } from '../lib/db';
import { ENTITY, hydrate, readTowerItemRows, resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import {
  addAreaReport,
  affirmContext,
  completeCommitment,
  DirectionError,
  endContext,
  getAreaLink,
  getAreaReports,
  getLastCommand,
  getProfile,
  moveContext,
  moveGoal,
  movePreferences,
  removeAreaLink,
  removeAreaReport,
  removeContext,
  removeGoal,
  reviveContext,
  saveContext,
  saveGoal,
  savePreferences,
  setAreaLink,
  towerRev,
  undoLastCommand,
} from './direction';
import { completeTowerItem, createTowerItem, updateTowerItem } from './data';

const SGT = 'Asia/Singapore';
const NOW = Date.parse('2027-01-12T06:15:00.000Z');
const SEED_TS = Date.parse('2027-01-01T00:00:00.000Z');

let seq = 0;

type Upsert = Extract<JournalEvent, { type: 'upsert' }>;

/** One event from another device, already pulled. */
function theirs(entity: string, entityId: string, fields: Record<string, unknown>, ts = SEED_TS): Upsert {
  seq += 1;
  return { id: `their-${seq}`, device: 'other', seq, ts: ts + seq, type: 'upsert', entity, entityId, fields };
}

const pulled: JournalEvent[] = [];

/** What a sync does: the file lands in the cache and the session is dropped. */
async function pull(...events: JournalEvent[]): Promise<void> {
  pulled.push(...events);
  await putCachedFile({
    path: 'journal/2027-01.other.jsonl',
    text: pulled.map((event) => JSON.stringify(event)).join('\n'),
    sha: null,
    fetchedAt: 0,
  });
  resetSession();
}

/** Everything this device has written and not yet pushed, oldest first. */
async function written(): Promise<Array<{ type: string; entity: string; entityId: string; fields?: Record<string, unknown> }>> {
  const events = await peekOutbox<JournalEvent & OutboxRecord>();
  return events.map(({ type, entity, entityId, fields }) => ({ type, entity, entityId, ...(fields ? { fields } : {}) }));
}

async function refusal(work: Promise<unknown>): Promise<DirectionError> {
  const error = await work.then(
    () => null,
    (reason: unknown) => reason
  );
  expect(error).toBeInstanceOf(DirectionError);
  return error as DirectionError;
}

beforeEach(() => {
  seq = 0;
  pulled.length = 0;
  failures.enqueue = false;
  flush.mockClear();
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

// ---------------------------------------------------------------------------

describe('a device that has said nothing', () => {
  it('has a whole profile made of defaults, in the zone the device is in', async () => {
    expect(await getProfile()).toEqual({
      preferences: {
        timeZone: deviceTimeZone(),
        labels: { health: 'Health', work: 'Work', family: 'Family', build: 'Build', self: 'Self' },
        mappings: { domains: {}, activities: {}, calendars: {}, habits: {} },
        workMorning: null,
        openContextFadeDays: 7,
      },
      goals: [],
      contexts: [],
    });
    expect(await outboxSize()).toBe(0);
  });
});

describe('preferences', () => {
  it('writes only the field that changed, and asks for a push', async () => {
    await savePreferences({ labels: { work: 'Studio' } }, 'journal');
    await savePreferences({ mappings: { activities: { rowing: ['self', 'health'] } } }, 'journal');

    expect(await written()).toEqual([
      { type: 'upsert', entity: ENTITY.directionPrefs, entityId: 'direction', fields: { labels: { work: 'Studio' } } },
      {
        type: 'upsert',
        entity: ENTITY.directionPrefs,
        entityId: 'direction',
        fields: { mapActivities: { rowing: ['health', 'self'] } },
      },
    ]);
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it('writes nothing at all when nothing changed', async () => {
    await savePreferences({ timeZone: SGT, labels: { work: 'Studio' } }, 'journal');
    const before = await outboxSize();
    const { preferences } = await getProfile();
    await savePreferences({ labels: preferences.labels, mappings: preferences.mappings, timeZone: SGT }, 'journal');
    expect(await outboxSize()).toBe(before);
  });

  it('stores only the names the owner changed, so an untouched area keeps following the default', async () => {
    await savePreferences({ labels: { health: 'Health', work: 'Studio', self: null } }, 'journal');
    expect((await written())[0].fields).toEqual({ labels: { work: 'Studio' } });
    await savePreferences({ labels: { work: '' } }, 'journal');
    expect((await getProfile()).preferences.labels.work).toBe('Work');
  });

  it('lets a rename on this device win, without hiding what the journal says about the rest', async () => {
    await pull(
      theirs(ENTITY.directionPrefs, 'direction', {
        labels: { work: 'Workshop', family: 'Home' },
        mapCalendars: { club: ['self'], studio: ['work'] },
      })
    );
    await savePreferences({ labels: { work: 'Studio' }, mappings: { calendars: { club: ['health'], studio: ['work'] } } }, 'device');

    const { preferences } = await getProfile();
    expect(preferences.labels).toMatchObject({ work: 'Studio', family: 'Home' });
    expect(preferences.mappings.calendars).toEqual({ club: ['health'], studio: ['work'] });
    expect(await outboxSize()).toBe(0);
    expect(flush).not.toHaveBeenCalled();
  });

  it('can say "supports nothing" on this device about an entry the journal still holds', async () => {
    await pull(theirs(ENTITY.directionPrefs, 'direction', { mapDomains: { craft: ['build'], chores: ['family'] } }));
    await savePreferences({ mappings: { domains: { craft: ['build'] } } }, 'device');
    expect((await getProfile()).preferences.mappings.domains).toEqual({ craft: ['build'], chores: [] });
  });

  it('publishes the one entry that was edited, never the private ones beside it', async () => {
    await savePreferences({ mappings: { calendars: { 'private-club': ['self'] } } }, 'device');
    const { preferences } = await getProfile();
    // What a form does: take the table on screen, change one row, save it.
    await savePreferences({ mappings: { calendars: { ...preferences.mappings.calendars, studio: ['work'] } } }, 'journal');

    expect((await written())[0].fields).toEqual({ mapCalendars: { studio: ['work'] } });
    expect((await getProfile()).preferences.mappings.calendars).toEqual({ 'private-club': ['self'], studio: ['work'] });
  });

  it('drops this device\'s override of a field saved to the journal, so the save is visible here too', async () => {
    await savePreferences({ labels: { work: 'Studio' }, openContextFadeDays: 3 }, 'device');
    await savePreferences({ labels: { work: 'Atelier' }, openContextFadeDays: 10 }, 'journal');
    const { preferences } = await getProfile();
    expect(preferences.labels.work).toBe('Atelier');
    expect(preferences.openContextFadeDays).toBe(10);
    // Nothing private is left behind to find.
    expect(await getMeta('direction:profile')).toBeUndefined();
  });

  it('keeps a zone the owner chose even when it is the zone they are standing in', async () => {
    await savePreferences({ timeZone: deviceTimeZone() }, 'journal');
    expect((await written())[0].fields).toEqual({ timeZone: deviceTimeZone() });
    await savePreferences({ timeZone: null }, 'journal');
    expect((await written())[1].fields).toEqual({ timeZone: null });
  });

  it('refuses what it could not read back, and writes none of it', async () => {
    for (const patch of [
      { timeZone: 'Atlantis/Lost_City' },
      { openContextFadeDays: 0 },
      { workMorning: { enabled: true, window: { startMin: 600, endMin: 540 }, parts: [] } },
      { workMorning: { enabled: true, window: { startMin: 480, endMin: 840, days: [] }, parts: [] } },
      { mappings: { domains: { craft: ['garden' as never] } } },
    ]) {
      expect((await refusal(savePreferences({ labels: { work: 'Studio' }, ...patch }, 'journal'))).kind).toBe('invalid');
    }
    expect(await outboxSize()).toBe(0);
  });

  it('moves a private profile to the journal only when told to', async () => {
    await savePreferences({ labels: { work: 'Studio' }, timeZone: SGT }, 'device');
    expect(await outboxSize()).toBe(0);
    await movePreferences('journal');
    expect(await written()).toEqual([
      {
        type: 'upsert',
        entity: ENTITY.directionPrefs,
        entityId: 'direction',
        fields: { timeZone: SGT, labels: { work: 'Studio' } },
      },
    ]);
    expect(await getMeta('direction:profile')).toBeUndefined();
    expect((await getProfile()).preferences.labels.work).toBe('Studio');
  });

  it('moves them back, carrying only what somebody actually set', async () => {
    await savePreferences({ labels: { work: 'Studio' } }, 'journal');
    await movePreferences('device');
    expect(await getMeta('direction:profile')).toMatchObject({ prefs: { labels: { work: 'Studio' } } });
    // A default carried across would pin this device over anything said later.
    await pull(theirs(ENTITY.directionPrefs, 'direction', { openContextFadeDays: 21 }, NOW + 1_000));
    expect((await getProfile()).preferences).toMatchObject({ openContextFadeDays: 21, labels: { work: 'Studio' } });
  });
});

describe('goals', () => {
  it('creates one whole and then writes only what changes', async () => {
    const goal = await saveGoal({ area: 'health', kind: 'wish', text: '  move most days ', cadence: { count: 3, per: 'week' } }, 'journal');
    expect(goal).toEqual({
      id: goal.id,
      area: 'health',
      kind: 'wish',
      text: 'move most days',
      cadence: { count: 3, per: 'week' },
      active: true,
      scope: 'journal',
      provenance: { source: 'direction', atMs: NOW },
    });

    await saveGoal({ ...goal, text: 'move every day' }, 'journal');
    await saveGoal({ id: goal.id, text: 'move every day' }, 'journal');
    expect((await written()).map((event) => event.fields)).toEqual([
      expect.objectContaining({ text: 'move most days', limit: null, source: 'direction' }),
      { text: 'move every day' },
    ]);
    expect((await getProfile()).goals).toEqual([{ ...goal, text: 'move every day' }]);
  });

  it('keeps what a habit says of itself when a save does not mention it, and clears it when told to', async () => {
    const goal = await saveGoal(
      { area: 'build', kind: 'wish', text: 'deep work', name: 'Deep', importance: 'essential', cadence: { count: 10, per: 'week', unit: 'hours' }, sources: { manual: true, pulse: 'direct' } },
      'journal'
    );
    // What a form from before there were units would send.
    const edited = await saveGoal({ id: goal.id, cadence: { count: 12, per: 'week' } }, 'journal');
    expect(edited).toMatchObject({ name: 'Deep', importance: 'essential', cadence: { count: 12, per: 'week', unit: 'hours' } });
    const cleared = await saveGoal({ id: goal.id, importance: null, cadence: { count: 3, per: 'week', unit: null } }, 'journal');
    expect(cleared.cadence).toEqual({ count: 3, per: 'week' });
    expect((await getProfile()).goals.find(({ id }) => id === goal.id)).not.toHaveProperty('importance');
    for (const bad of [{ days: [] }, { measure: { unit: 'hours' } }, { startDay: 'soon' }, { importance: 'vital' as never }]) {
      expect((await refusal(saveGoal({ id: goal.id, ...bad }, 'journal'))).kind).toBe('invalid');
    }
  });

  it('keeps the start of the week, and gives Monday back', async () => {
    await savePreferences({ weekStart: 7 }, 'journal');
    expect((await getProfile()).preferences.weekStart).toBe(7);
    await savePreferences({ weekStart: null }, 'journal');
    expect((await getProfile()).preferences.weekStart).toBeUndefined();
  });

  it('never lets a ceiling carry a target, or a target a ceiling', async () => {
    const goal = await saveGoal({ area: 'self', kind: 'wish', text: 'late screens', cadence: { count: 2, per: 'week' } }, 'journal');
    const limit = await saveGoal({ id: goal.id, kind: 'limit', limit: { max: 2, per: 'week' } }, 'journal');
    expect(limit.cadence).toBeUndefined();
    expect(limit.limit).toEqual({ max: 2, per: 'week' });
    expect((await written())[1].fields).toEqual({ kind: 'limit', cadence: null, limit: { max: 2, per: 'week' } });

    expect((await refusal(saveGoal({ id: goal.id, cadence: { count: 5, per: 'week' } }, 'journal'))).kind).toBe('invalid');
    expect((await refusal(saveGoal({ area: 'self', kind: 'wish', text: 'x', limit: { max: 1, per: 'day' } }, 'journal'))).kind).toBe('invalid');
  });

  it('refuses a goal with nothing in it', async () => {
    expect((await refusal(saveGoal({ area: 'health', kind: 'wish', text: '   ' }, 'journal'))).kind).toBe('invalid');
    expect((await refusal(saveGoal({ kind: 'wish', text: 'x' }, 'journal'))).kind).toBe('invalid');
    expect((await refusal(saveGoal({ area: 'health', text: 'x' }, 'journal'))).kind).toBe('invalid');
    expect(await outboxSize()).toBe(0);
  });

  it('takes no more words than an export could hold', async () => {
    const long = 'x'.repeat(61);
    for (const save of [
      saveGoal({ area: 'health', kind: 'wish', text: 'x'.repeat(501) }, 'device'),
      saveGoal({ area: 'health', kind: 'wish', text: 'x', intentionYear: 27 }, 'device'),
      saveContext({ label: long, startDay: '2027-01-12', effect: 'ease' }, 'device'),
      saveContext({ label: 'x', heading: long, startDay: '2027-01-12', effect: 'ease' }, 'device'),
      savePreferences({ labels: { work: long } }, 'device'),
    ]) {
      const error = await refusal(save);
      expect(error.kind).toBe('invalid');
      // The rule, and not the words that broke it.
      expect(error.message).not.toContain('xxx');
    }
    expect(await getMeta('direction:profile')).toBeUndefined();
  });

  it('keeps a device-only goal out of the journal, through every kind of edit', async () => {
    const goal = await saveGoal({ area: 'family', kind: 'commitment', text: 'supper together' }, 'device');
    await saveGoal({ id: goal.id, text: 'supper at the long table' }, 'device');
    expect((await getProfile()).goals).toMatchObject([{ id: goal.id, text: 'supper at the long table', scope: 'device' }]);
    await removeGoal(goal.id);
    expect((await getProfile()).goals).toEqual([]);
    expect(await outboxSize()).toBe(0);
    expect(flush).not.toHaveBeenCalled();
  });

  it('refuses to cross tiers as a side effect of a save, in either direction', async () => {
    const kept = await saveGoal({ area: 'family', kind: 'wish', text: 'supper together' }, 'device');
    expect((await refusal(saveGoal({ id: kept.id, text: 'published by accident' }, 'journal'))).kind).toBe('scope');
    expect(await outboxSize()).toBe(0);

    const saved = await saveGoal({ area: 'build', kind: 'wish', text: 'a paper boat' }, 'journal');
    expect((await refusal(saveGoal({ id: saved.id, text: 'an edit that would not show' }, 'device'))).kind).toBe('scope');
    expect(await getMeta('direction:profile')).toMatchObject({ goals: { [kept.id]: { text: 'supper together' } } });
  });

  it('moves one across whole, and leaves it in one place', async () => {
    const goal = await saveGoal({ area: 'family', kind: 'wish', text: 'supper together', counts: { domains: ['kin'] } }, 'device');
    await moveGoal(goal.id, 'journal');
    expect(await getProfile()).toMatchObject({ goals: [{ ...goal, scope: 'journal' }] });
    expect(await getMeta('direction:profile')).toBeUndefined();

    await moveGoal(goal.id, 'journal');
    expect(await outboxSize()).toBe(1);

    await moveGoal(goal.id, 'device');
    expect((await getProfile()).goals).toEqual([{ ...goal, scope: 'device' }]);
    expect((await written()).at(-1)).toMatchObject({ type: 'delete', entity: ENTITY.goal });
    expect((await refusal(moveGoal('g-nobody', 'journal'))).kind).toBe('missing');
  });

  it('gives an id held by both tiers to the journal, and removes it from both', async () => {
    const goal = await saveGoal({ id: 'g-both', area: 'self', kind: 'wish', text: 'read slowly' }, 'device');
    await pull(theirs(ENTITY.goal, 'g-both', { area: 'self', kind: 'wish', text: 'read by the window' }));
    expect((await getProfile()).goals).toMatchObject([{ id: goal.id, text: 'read by the window', scope: 'journal' }]);
    await removeGoal('g-both');
    expect((await getProfile()).goals).toEqual([]);
  });

  it('orders them by area, then age, then id — the same on every device', async () => {
    await pull(
      theirs(ENTITY.goal, 'g-z', { area: 'self', kind: 'wish', text: 'z', at: '2027-01-02T00:00:00.000Z' }),
      theirs(ENTITY.goal, 'g-b', { area: 'health', kind: 'wish', text: 'b', at: '2027-01-02T00:00:00.000Z' }),
      theirs(ENTITY.goal, 'g-a', { area: 'health', kind: 'wish', text: 'a', at: '2027-01-02T00:00:00.000Z' }),
      theirs(ENTITY.goal, 'g-c', { area: 'health', kind: 'wish', text: 'c', at: '2027-01-01T00:00:00.000Z' })
    );
    expect((await getProfile()).goals.map((goal) => goal.id)).toEqual(['g-c', 'g-a', 'g-b', 'g-z']);
  });
});

describe('contexts', () => {
  it('contains all of the last day: "through Monday" ends when Tuesday starts', async () => {
    const context = await saveContext(
      { label: 'Lantern week', startDay: '2026-12-31', endDay: '2027-01-04', zone: SGT, areas: ['family'], effect: 'protect' },
      'journal'
    );
    expect(new Date(context.startMs).toISOString()).toBe('2026-12-30T16:00:00.000Z');
    // 00:00 on Tuesday the 5th in Singapore, not 23:59 on Monday.
    expect(new Date(context.endMs ?? 0).toISOString()).toBe('2027-01-04T16:00:00.000Z');
    expect(context).toMatchObject({
      startDay: '2026-12-31',
      endDay: '2027-01-04',
      strength: 'soft',
      pinned: false,
      affirmedAtMs: NOW,
      scope: 'journal',
      provenance: { source: 'direction', atMs: NOW },
    });
  });

  it('keeps to local days across a clock change', async () => {
    // New York springs forward on 14 March 2027: that Sunday is 23 hours long.
    const context = await saveContext(
      { label: 'Kite weekend', startDay: '2027-03-13', endDay: '2027-03-14', zone: 'America/New_York', effect: 'emphasise' },
      'device'
    );
    expect(new Date(context.startMs).toISOString()).toBe('2027-03-13T05:00:00.000Z');
    expect(new Date(context.endMs ?? 0).toISOString()).toBe('2027-03-15T04:00:00.000Z');
  });

  it('takes the profile zone when none is given', async () => {
    await savePreferences({ timeZone: SGT }, 'device');
    const context = await saveContext({ label: 'Quiet evenings', startDay: '2027-01-12', effect: 'ease' }, 'device');
    expect(context.zone).toBe(SGT);
    expect(new Date(context.startMs).toISOString()).toBe('2027-01-11T16:00:00.000Z');
    expect(context.endMs).toBeUndefined();
  });

  it('writes the end and nothing else when only the end is edited', async () => {
    const context = await saveContext({ label: 'Lantern week', startDay: '2026-12-31', endDay: '2027-01-04', zone: SGT, effect: 'protect' }, 'journal');
    await saveContext({ id: context.id, endDay: '2027-01-02' }, 'journal');
    await saveContext({ ...context, endDay: '2027-01-02' }, 'journal');
    expect((await written()).slice(1)).toEqual([
      {
        type: 'upsert',
        entity: ENTITY.context,
        entityId: context.id,
        fields: { endDay: '2027-01-02', endAt: '2027-01-02T16:00:00.000Z' },
      },
    ]);
    await saveContext({ id: context.id, endDay: null }, 'journal');
    expect((await written()).at(-1)?.fields).toEqual({ endDay: null, endAt: null });
  });

  it('ends, and undoes the ending, without touching anything else', async () => {
    const context = await saveContext({ label: 'Evening study', startDay: '2027-01-01', zone: SGT, effect: 'emphasise' }, 'journal');
    await endContext(context.id, NOW);
    await endContext(context.id, NOW + 60_000);
    expect((await getProfile()).contexts[0].endedAtMs).toBe(NOW);
    await reviveContext(context.id);
    await reviveContext(context.id);
    expect((await getProfile()).contexts).toEqual([context]);
    expect((await written()).slice(1).map((event) => event.fields)).toEqual([
      { endedAt: new Date(NOW).toISOString() },
      { endedAt: null },
    ]);
  });

  it('two taps on End are one ending', async () => {
    const context = await saveContext({ label: 'Evening study', startDay: '2027-01-01', zone: SGT, effect: 'emphasise' }, 'journal');
    await Promise.all([endContext(context.id, NOW), endContext(context.id, NOW + 5)]);
    expect(await outboxSize()).toBe(2);
  });

  it('moves an affirmation forward only, and only when it is made', async () => {
    const context = await saveContext({ label: 'Evening study', startDay: '2027-01-01', zone: SGT, effect: 'emphasise' }, 'device');
    vi.setSystemTime(NOW + 86_400_000);
    await saveContext({ id: context.id, heading: 'An hour with a book' }, 'device');
    expect((await getProfile()).contexts[0].affirmedAtMs).toBe(NOW);
    await affirmContext(context.id, NOW + 86_400_000);
    await affirmContext(context.id, NOW);
    expect((await getProfile()).contexts[0].affirmedAtMs).toBe(NOW + 86_400_000);
    expect(await outboxSize()).toBe(0);
  });

  it('refuses dates that are not dates, and an end before the start', async () => {
    const base = { label: 'Lantern week', effect: 'protect' as const, zone: SGT };
    expect((await refusal(saveContext({ ...base, startDay: '2027-02-30' }, 'journal'))).kind).toBe('invalid');
    expect((await refusal(saveContext({ ...base, startDay: '2027-01-04', endDay: '2027-01-03' }, 'journal'))).kind).toBe('invalid');
    expect((await refusal(saveContext({ ...base, startDay: '2027-01-04', zone: 'Atlantis/Lost_City' }, 'journal'))).kind).toBe('invalid');
    expect((await refusal(saveContext({ ...base, startDay: '2027-01-04', label: ' ' }, 'journal'))).kind).toBe('invalid');
    expect((await refusal(saveContext({ label: 'x', startDay: '2027-01-04' }, 'journal'))).kind).toBe('invalid');
    expect(await outboxSize()).toBe(0);
  });

  it('crosses tiers by an explicit call and no other', async () => {
    const context = await saveContext({ label: 'Lantern week', startDay: '2027-01-12', zone: SGT, effect: 'protect' }, 'device');
    expect((await refusal(saveContext({ id: context.id, pinned: true }, 'journal'))).kind).toBe('scope');
    await moveContext(context.id, 'journal');
    expect((await getProfile()).contexts).toEqual([{ ...context, scope: 'journal' }]);
    await removeContext(context.id);
    expect((await getProfile()).contexts).toEqual([]);
    expect((await written()).map((event) => event.type)).toEqual(['upsert', 'delete']);
  });
});

describe('area links', () => {
  it('records a due time and an estimate, and writes only what moves', async () => {
    const dueAtMs = Date.parse('2027-01-12T09:00:00.000Z');
    await setAreaLink('tower:t-1', { areas: ['work'], dueAtMs, estimateMin: 20 });
    await setAreaLink('tower:t-1', { areas: ['work'], dueAtMs, estimateMin: 20, pinned: false });
    await setAreaLink('tower:t-1', { dueAtMs: null });
    const at = new Date(NOW).toISOString();
    expect((await written()).map((event) => event.fields)).toEqual([
      { areas: ['work'], dueAt: '2027-01-12T09:00:00.000Z', estimateMin: 20, at },
      { dueAt: null, at },
    ]);
    expect(await getAreaLink('tower:t-1')).toMatchObject({ areas: ['work'], dueAt: null, estimateMin: 20 });
  });

  it('records "none of these" as an answer, and can forget it was ever asked', async () => {
    await setAreaLink('pulse:p-1', { areas: [] });
    expect(await getAreaLink('pulse:p-1')).toMatchObject({ areas: [], hasAreas: true });
    await removeAreaLink('pulse:p-1');
    await removeAreaLink('pulse:p-1');
    expect(await getAreaLink('pulse:p-1')).toBeNull();
    expect((await written()).map((event) => event.type)).toEqual(['upsert', 'delete']);
  });

  it('refuses a ref nothing would ever look up, and an estimate that is not one', async () => {
    expect((await refusal(setAreaLink('t-1', { areas: ['work'] }))).kind).toBe('invalid');
    expect((await refusal(setAreaLink('tower:', { areas: ['work'] }))).kind).toBe('invalid');
    expect((await refusal(setAreaLink('weather:1', { areas: ['work'] }))).kind).toBe('invalid');
    expect((await refusal(setAreaLink('tower:t-1', { estimateMin: 0 }))).kind).toBe('invalid');
    expect((await refusal(setAreaLink('tower:t-1', { estimateMin: 7.5 }))).kind).toBe('invalid');
    expect(await outboxSize()).toBe(0);
  });
});

describe('area reports', () => {
  it('is about the local day in the profile zone, unless it says otherwise', async () => {
    await savePreferences({ timeZone: SGT }, 'device');
    // 23:30 in Singapore on the 12th; still the 12th there, whatever UTC says.
    const report = await addAreaReport({ areas: ['self'], stance: 'rest', atMs: Date.parse('2027-01-12T15:30:00.000Z') });
    expect(report).toMatchObject({ areas: ['self'], stance: 'rest', day: '2027-01-12', morningPart: null });
    const earlier = await addAreaReport({ stance: 'strain', areas: ['health', 'family'], day: '2027-01-11', atMs: NOW, note: 'a long day' });
    expect(earlier.day).toBe('2027-01-11');
    expect(await getAreaReports()).toHaveLength(2);
  });

  it('counts a morning mark as Work when no area is named', async () => {
    expect(await addAreaReport({ morningPart: 'all', atMs: NOW })).toMatchObject({ areas: ['work'], morningPart: 'all' });
  });

  it('keeps two things said as two, and one proposal accepted twice as one', async () => {
    await addAreaReport({ areas: ['self'], stance: 'rest', atMs: NOW });
    await addAreaReport({ areas: ['self'], stance: 'rest', atMs: NOW });
    const proposal = { id: 'pulse:p-1#rest', areas: ['self' as const], stance: 'rest' as const, atMs: NOW };
    await Promise.all([addAreaReport(proposal), addAreaReport(proposal)]);
    expect(await outboxSize()).toBe(3);
    await removeAreaReport('pulse:p-1#rest');
    await removeAreaReport('pulse:p-1#rest');
    expect(await outboxSize()).toBe(4);
    expect(await getAreaReports()).toHaveLength(2);
  });

  it('refuses a report that reports nothing', async () => {
    expect((await refusal(addAreaReport({ areas: ['self'], atMs: NOW }))).kind).toBe('invalid');
    expect((await refusal(addAreaReport({ stance: 'rest', day: '2027-13-01', atMs: NOW }))).kind).toBe('invalid');
  });
});

describe('completing once', () => {
  const DONE_AT = new Date(NOW).toISOString();

  async function openItem(): Promise<string> {
    vi.setSystemTime(NOW - 3_600_000);
    const item = await createTowerItem({ text: 'Project sign-off' });
    vi.setSystemTime(NOW);
    return item.id;
  }

  const rowOf = (id: string) => readTowerItemRows().find((row) => row.id === id);

  it('writes exactly the fields Tower\'s own completion writes', async () => {
    const mine = await openItem();
    const towers = await openItem();
    await completeCommitment(`tower:${mine}`, NOW);
    await completeTowerItem(towers);
    const [a, b] = (await written()).slice(-2);
    expect(a.fields).toEqual({ status: 'done', done_at: DONE_AT, last_touched: DONE_AT });
    expect(b.fields).toEqual(a.fields);
  });

  it('returns a receipt that can say what it did', async () => {
    const id = await openItem();
    await setAreaLink(`tower:${id}`, { areas: ['work'], estimateMin: 20 });
    const before = rowOf(id);
    const command = await completeCommitment(`tower:${id}`, NOW);
    expect(command).toMatchObject({
      kind: 'complete',
      ref: `tower:${id}`,
      title: 'Project sign-off',
      areas: ['work'],
      atMs: NOW,
      prior: { status: 'open', rev: towerRev(before!) },
      revAfter: towerRev(rowOf(id)!),
    });
    expect(await getLastCommand()).toEqual(command);
    expect(command).not.toHaveProperty('restore');
  });

  it('two taps in the same instant are one event and one command', async () => {
    const id = await openItem();
    const before = await outboxSize();
    const [first, second] = await Promise.all([
      completeCommitment(`tower:${id}`, NOW),
      completeCommitment(`tower:${id}`, NOW + 40),
    ]);
    expect(second).toEqual(first);
    expect(await outboxSize()).toBe(before + 1);
  });

  it('a tap after a reload is the same command, not a second one', async () => {
    const id = await openItem();
    const first = await completeCommitment(`tower:${id}`, NOW);
    const after = await outboxSize();
    resetSession();
    expect(await completeCommitment(`tower:${id}`, NOW + 5_000)).toEqual(first);
    expect(await outboxSize()).toBe(after);
  });

  it('a second tab that still shows it open finds out, and writes nothing', async () => {
    const id = await openItem();
    const ref = `tower:${id}`;
    await hydrate();
    // The other tab: its own module memory over the same store.
    vi.resetModules();
    const other = await import('./direction');
    await other.getProfile();
    const first = await completeCommitment(ref, NOW);
    const after = await outboxSize();
    expect(await other.completeCommitment(ref, NOW + 9_000)).toEqual(first);
    expect(await outboxSize()).toBe(after);
    const { closeDb: closeOther } = await import('../lib/db');
    await closeOther();
  });

  it('has nothing to complete where there is nothing to do', async () => {
    expect(await completeCommitment('tower:nobody', NOW)).toBeNull();
    expect(await completeCommitment('cal:abc', NOW)).toBeNull();
    const event = await createTowerItem({ text: 'Harbour lantern walk', isEvent: true });
    expect(await completeCommitment(`tower:${event.id}`, NOW)).toBeNull();
    const done = await openItem();
    await completeTowerItem(done);
    // Finished some other way: no receipt of ours, so no undo of ours.
    expect(await completeCommitment(`tower:${done}`, NOW)).toBeNull();
    expect(await getLastCommand()).toBeNull();
  });

  it('puts it back exactly as it was, in one event, once', async () => {
    const id = await openItem();
    await updateTowerItem(id, { status: 'waiting', waitingOn: 'the ferry office' });
    const before = rowOf(id);
    await completeCommitment(`tower:${id}`, NOW + 1_000);
    const written_ = await outboxSize();
    expect(await undoLastCommand()).toBe('undone');
    expect(rowOf(id)).toEqual(before);
    expect(await outboxSize()).toBe(written_ + 1);
    expect(await undoLastCommand()).toBe('nothing');
    expect(await outboxSize()).toBe(written_ + 1);
  });

  it('still offers the undo after a reload', async () => {
    const id = await openItem();
    await completeCommitment(`tower:${id}`, NOW);
    resetSession();
    expect(await undoLastCommand()).toBe('undone');
    expect(rowOf(id)?.status).toBe('active');
  });

  it('never undoes over another device\'s edit', async () => {
    const id = await openItem();
    await completeCommitment(`tower:${id}`, NOW);
    await pull(theirs(ENTITY.towerItem, id, { status: 'someday', last_touched: '2027-01-12T06:20:00.000Z' }, NOW + 300_000));
    const before = await outboxSize();
    expect(await undoLastCommand()).toBe('stale');
    expect(await undoLastCommand()).toBe('stale');
    expect(await outboxSize()).toBe(before);
    expect(rowOf(id)).toMatchObject({ status: 'someday' });
  });

  it('answers stale for an item that is gone', async () => {
    const id = await openItem();
    await completeCommitment(`tower:${id}`, NOW);
    seq += 1;
    await pull({ id: 'gone', device: 'other', seq, ts: NOW + 60_000, type: 'delete', entity: ENTITY.towerItem, entityId: id });
    expect(await undoLastCommand()).toBe('stale');
  });

  it('keeps the previous undo when a completion fails to save', async () => {
    const first = await openItem();
    const second = await openItem();
    const command = await completeCommitment(`tower:${first}`, NOW);
    failures.enqueue = true;
    await expect(completeCommitment(`tower:${second}`, NOW + 1_000)).rejects.toThrow('the outbox is unavailable');
    failures.enqueue = false;
    expect(rowOf(second)?.status).toBe('active');
    expect(await getLastCommand()).toEqual(command);
    expect(await undoLastCommand()).toBe('undone');
  });

  it('survives a crash between the receipt and the event: the item can still be done', async () => {
    const id = await openItem();
    const command = await completeCommitment(`tower:${id}`, NOW);
    const receipt = await getMeta('direction:lastCommand');
    await undoLastCommand();
    // The receipt is back and the event never happened: what a kill leaves.
    await setMeta('direction:lastCommand', receipt);
    resetSession();
    expect(await undoLastCommand()).toBe('stale');
    const again = await completeCommitment(`tower:${id}`, NOW + 60_000);
    expect(again).not.toBeNull();
    expect(again?.id).not.toBe(command?.id);
    expect(rowOf(id)?.status).toBe('done');
  });

  it('reads a receipt it cannot vouch for as none', async () => {
    await setMeta('direction:lastCommand', { id: 'c', ref: 'tower:t', prior: 'open' });
    expect(await getLastCommand()).toBeNull();
    expect(await undoLastCommand()).toBe('nothing');
  });
});

describe('the device tier read back', () => {
  it('reads garbage as an empty profile rather than throwing', async () => {
    await setMeta('direction:profile', { version: 9, prefs: 'x', goals: { a: 1, b: { area: 'garden' } }, contexts: [] });
    expect(await getProfile()).toMatchObject({ goals: [], contexts: [], preferences: { openContextFadeDays: 7 } });
  });
});
