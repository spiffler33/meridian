/**
 * The live ports, over the real journal: what a tap, a note and the old
 * checklist leave on the record, and what is left when one is taken back.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { flush } = vi.hoisted(() => ({ flush: vi.fn() }));
vi.mock('../lib/sync', () => ({ scheduleFlush: flush }));

import { queuedWork } from '../lib/async';
import * as db from '../lib/db';
import { ENTITY, commit, resetSession } from '../lib/entities';
import { fold, parseJournalLines } from '../lib/journal';
import type { JournalEvent } from '../lib/journal';
import type { NoteFact } from '../now/habitPorts';
import { project } from '../direction';
import { saveGoal, savePreferences } from './direction';
import { buildProjectionInput } from './directionInput';
import { HabitError, createHabitPorts, liveHabits } from './habits';
import type { LiveHabits } from './habits';

const SGT = 'Asia/Singapore';
/** Tuesday 12 January 2027, 21:00 in Singapore. */
const NOW = Date.parse('2027-01-12T13:00:00.000Z');
const TODAY = '2027-01-12';
const YESTERDAY = '2027-01-11';
const SAID = Date.parse('2027-01-12T00:14:00.000Z');

let ports: LiveHabits;

const pulse = (id: string, fields: Record<string, unknown> = {}) =>
  commit([{ entity: ENTITY.pulse, entityId: id, type: 'upsert', fields: { text: `note ${id}`, at: new Date(SAID).toISOString(), ...fields } }]);
const noted = (pulseId: string, revision = 'r1') => ({ pulseId, revision, atMs: SAID });
const walked = (day = TODAY, more: Partial<NoteFact> = {}): NoteFact => ({ goalId: 'walk', day, state: 'done', wording: 'walked', ...more });
const today = () => ports.day('walk', TODAY);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  await savePreferences({ timeZone: SGT }, 'journal');
  await saveGoal({ id: 'walk', area: 'health', kind: 'wish', text: 'Walk', cadence: { count: 1, per: 'day' }, sources: { manual: true, pulse: 'direct' } }, 'journal');
  ports = createHabitPorts();
  await ports.ready();
  flush.mockClear();
});

afterEach(async () => {
  ports.dispose();
  vi.restoreAllMocks();
  vi.useRealTimers();
  await db.closeDb();
  await new Promise<void>((resolve, reject) => {
    const gone = indexedDB.deleteDatabase('meridian');
    gone.onsuccess = () => resolve();
    gone.onerror = () => reject(gone.error);
  });
  resetSession();
});

describe('a tap', () => {
  it('is in the outbox, and shown, by the time it resolves', async () => {
    const before = await db.outboxSize();
    const told = vi.fn();
    ports.habits.subscribe(told);
    const writing = ports.habits.check('walk', TODAY);
    expect(queuedWork()).toBeGreaterThan(0);
    expect(today()?.status).toBe('unknown');
    await writing;
    expect(await db.outboxSize()).toBe(before + 1);
    expect(ports.habits.summaries('health')[0].today).toMatchObject({ status: 'confirmed', checkedByHand: true });
    expect(told).toHaveBeenCalled();
    expect(flush).toHaveBeenCalled();
  });

  it('twice writes once, and taken back is gone', async () => {
    const before = await db.outboxSize();
    await Promise.all([ports.habits.check('walk', TODAY), ports.habits.check('walk', TODAY)]);
    expect(await db.outboxSize()).toBe(before + 1);
    await ports.habits.uncheck('walk', TODAY);
    expect(today()).toMatchObject({ status: 'unknown', sources: [] });
    await ports.habits.uncheck('walk', TODAY);
    expect(await db.outboxSize()).toBe(before + 2);
    await ports.habits.check('walk', TODAY);
    expect(today()?.status).toBe('confirmed');
  });

  it('said again after something overruled it is heard again', async () => {
    await pulse('n1');
    await ports.habits.check('walk', TODAY);
    await ports.facts.applyFromNote({ ...noted('n1'), atMs: NOW + 60_000 }, [walked(TODAY, { state: 'missed' })]);
    expect(today()?.status).toBe('missed');
    vi.setSystemTime(NOW + 120_000);
    await ports.habits.check('walk', TODAY);
    expect(today()).toMatchObject({ status: 'confirmed', checkedByHand: true });
  });

  it('takes back either word of the owner’s', async () => {
    await ports.habits.markMissed('walk', TODAY);
    expect(today()?.status).toBe('missed');
    await ports.habits.uncheck('walk', TODAY);
    expect(today()?.status).toBe('unknown');
  });

  it('that cannot be written rejects and changes nothing', async () => {
    vi.spyOn(db, 'enqueue').mockRejectedValueOnce(new Error('full'));
    await expect(ports.habits.check('walk', TODAY)).rejects.toThrow('full');
    expect(today()?.status).toBe('unknown');
    expect(flush).not.toHaveBeenCalled();
    await ports.habits.check('walk', TODAY);
    expect(today()?.status).toBe('confirmed');
  });

  it('is refused for a day that has not come and for what is no habit', async () => {
    await saveGoal({ id: 'kind', area: 'self', kind: 'wish', text: 'Be kind' }, 'journal');
    await expect(ports.habits.check('walk', '2027-01-13')).rejects.toBeInstanceOf(HabitError);
    await expect(ports.habits.check('kind', TODAY)).rejects.toBeInstanceOf(HabitError);
    await expect(ports.habits.check('nobody', TODAY)).rejects.toBeInstanceOf(HabitError);
  });

  it('reaches further back than any fortnight', async () => {
    await ports.habits.check('walk', '2026-03-02');
    expect(ports.day('walk', '2026-03-02')?.status).toBe('confirmed');
    expect(ports.habits.month('walk', '2026-03')?.counts.days).toBe(1);
    expect(ports.onDay('2026-03-02')).toMatchObject([{ goalId: 'walk', area: 'health', day: { status: 'confirmed' } }]);
  });
});

describe('a note', () => {
  beforeEach(() => pulse('n1'));

  it('and a tap are one day; correcting the note leaves the tap', async () => {
    await ports.habits.check('walk', TODAY);
    await ports.facts.applyFromNote(noted('n1'), [walked()]);
    expect(today()).toMatchObject({ times: 1, checkedByHand: true });
    expect(ports.habits.month('walk', '2027-01')?.counts).toEqual({ days: 1, times: 1, missed: 0 });
    await ports.facts.retractNote('n1');
    expect(today()?.sources.map(({ source }) => source)).toEqual(['manual']);
  });

  it('stays when the tap is taken back, and says where it came from', async () => {
    await ports.habits.check('walk', TODAY);
    await ports.facts.applyFromNote(noted('n1'), [walked()]);
    await ports.habits.uncheck('walk', TODAY);
    expect(today()).toMatchObject({ status: 'confirmed', checkedByHand: false, sources: [{ label: 'From a note at 08:14', wording: 'walked' }] });
  });

  it('is exactly what it says: a replay writes nothing, and fewer facts is a change', async () => {
    await ports.facts.applyFromNote(noted('n1'), [walked(), walked(YESTERDAY)]);
    const size = await db.outboxSize();
    await ports.facts.applyFromNote(noted('n1'), [walked(YESTERDAY), walked()]);
    expect(await db.outboxSize()).toBe(size);
    expect(ports.facts.recordedFrom('n1')).toHaveLength(2);
    await ports.facts.applyFromNote(noted('n1'), [walked()]);
    expect(ports.facts.recordedFrom('n1').map(({ day }) => day)).toEqual([TODAY]);
    expect(ports.day('walk', YESTERDAY)?.status).toBe('unknown');
  });

  it('cannot bring back what the owner said was wrong', async () => {
    await ports.facts.applyFromNote(noted('n1'), [walked()]);
    await ports.habits.retract(`p:n1:walk:${TODAY}`);
    expect(today()?.status).toBe('unknown');
    await ports.facts.applyFromNote(noted('n1'), [walked()]);
    expect(today()?.status).toBe('unknown');
    expect(ports.facts.recordedFrom('n1')).toEqual([]);
  });

  it('records nothing for a day ahead, a sentence, a goal that hears no notes, or a note that is gone', async () => {
    await saveGoal({ id: 'kind', area: 'self', kind: 'wish', text: 'Be kind' }, 'journal');
    await saveGoal({ id: 'deaf', area: 'self', kind: 'wish', text: 'Deaf', sources: { manual: true, pulse: 'off' } }, 'journal');
    await ports.facts.applyFromNote(noted('n1'), [walked('2027-01-13'), walked(TODAY, { goalId: 'kind' }), walked(TODAY, { goalId: 'deaf' })]);
    await ports.facts.applyFromNote(noted('gone'), [walked()]);
    expect([...ports.facts.recordedFrom('n1'), ...ports.facts.recordedFrom('gone')]).toEqual([]);
  });

  it('whose note has gone is not read, whoever deleted it', async () => {
    await ports.facts.applyFromNote(noted('n1'), [walked()]);
    await commit([{ entity: ENTITY.pulse, entityId: 'n1', type: 'delete' }]);
    await vi.waitFor(() => expect(today()?.status).toBe('unknown'));
  });
});

describe('what the owner mapped', () => {
  beforeEach(async () => {
    await saveGoal({ id: 'gym', area: 'health', kind: 'wish', text: 'Gym', cadence: { count: 3, per: 'week' }, counts: { habits: ['old-gym'], activities: ['lifting'] } }, 'journal');
  });
  const gym = (day: string) => ports.day('gym', day);

  it('reads the old checklist, and a wrong tick is put aside without touching it', async () => {
    await commit([{ entity: ENTITY.habitCompletion, entityId: 'old-gym:2026-05-04', type: 'upsert', fields: { habit_id: 'old-gym', date: '2026-05-04' } }]);
    await vi.waitFor(() => expect(gym('2026-05-04')).toMatchObject({ status: 'confirmed', sources: [{ source: 'legacy', label: 'From the old checklist' }] }));
    await ports.habits.retract('l:old-gym:2026-05-04');
    expect(gym('2026-05-04')?.status).toBe('unknown');
  });

  it('hears the coder’s label until the note has been read, and then only the reading', async () => {
    const start = '2027-01-12T01:00:00.000Z';
    await pulse('n2', { signal: 'event', activity: 'lifting', span: { start, end: null, approx: false }, links: { eventId: 'e1' } });
    await pulse('n3', { signal: 'plan', activity: 'lifting', span: { start, end: null, approx: false } });
    await vi.waitFor(() => expect(gym(TODAY)).toMatchObject({ status: 'confirmed', times: 1 }));
    await ports.facts.applyFromNote(noted('n2'), []);
    expect(gym(TODAY)?.status).toBe('unknown');
  });

  it('takes the ledger’s word for a day the owner put a total on', async () => {
    await saveGoal({ id: 'food', area: 'health', kind: 'limit', text: 'Under 2,200', measure: { unit: 'kcal', atMost: 2200 }, counts: { domains: ['food'] } }, 'journal');
    const meal = (id: string, hour: string, kcal: number, more = {}) =>
      pulse(id, { at: `2027-01-12T${hour}:00:00.000Z`, signal: 'event', domain: 'food', span: { start: `2027-01-12T${hour}:00:00.000Z`, end: null, approx: false }, nutrition: { kcal, kcalSource: 'estimated' }, ...more });
    await meal('m1', '01', 600);
    await vi.waitFor(() => expect(ports.day('food', TODAY)?.amount).toEqual({ value: 600, unit: 'kcal', quality: 'estimated' }));
    await meal('m2', '05', 700, { corrections: [{ date: TODAY, kcal: 1500 }] });
    await meal('m3', '11', 400);
    await vi.waitFor(() => expect(ports.day('food', TODAY)?.amount).toEqual({ value: 1900, unit: 'kcal', quality: 'corrected' }));
  });
});

describe('two devices', () => {
  const event = (device: string, seq: number, ts: number, type: 'upsert' | 'delete', fields?: Record<string, unknown>): JournalEvent =>
    ({ id: `${device}-${seq}`, device, seq, ts, type, entity: ENTITY.observation, entityId: `m:walk:${TODAY}`, ...(fields ? { fields } : {}) }) as JournalEvent;
  const tapped = { goalId: 'walk', day: TODAY, state: 'done', source: 'manual', at: new Date(NOW).toISOString() };

  it('ticking one day is one record, in whichever order they meet', () => {
    const events = [event('a', 1, NOW, 'upsert', tapped), event('b', 1, NOW + 5, 'upsert', tapped), event('a', 1, NOW, 'upsert', tapped)];
    for (const order of [events, [...events].reverse()]) expect(Object.keys(fold(order).state[ENTITY.observation] ?? {})).toHaveLength(1);
  });

  it('a check made after another device took it back is whole', async () => {
    const lines = [event('b', 1, NOW - 9, 'upsert', tapped), event('b', 2, NOW - 5, 'delete')].map((one) => JSON.stringify(one)).join('\n');
    expect(parseJournalLines(lines, 'journal/2027-01.b.jsonl').warnings).toEqual([]);
    await db.putCachedFile({ path: 'journal/2027-01.b.jsonl', text: lines, sha: null, fetchedAt: 0 });
    resetSession();
    await ports.habits.check('walk', TODAY);
    expect(today()?.status).toBe('confirmed');
  });
});

it('keeps what was said across a restart, and for a goal on this device only', async () => {
  await saveGoal({ id: 'own', area: 'self', kind: 'wish', text: 'Own', sources: { manual: true, pulse: 'off' } }, 'device');
  await vi.waitFor(() => expect(ports.habits.summaries('self')).toHaveLength(1));
  await ports.habits.check('own', TODAY);
  resetSession();
  const after = createHabitPorts();
  expect(after.habits.summaries('self')).toEqual([]);
  await after.ready();
  expect(after.habits.summaries('self')[0].today.status).toBe('confirmed');
  after.dispose();
  const calendar = { mirror: null, loaded: true, configured: false, error: null, stale: false };
  const { lights, levels } = project(await buildProjectionInput({ nowMs: NOW, calendar }));
  expect(lights.self.state).toBe('some');
  expect(levels?.self).toMatchObject({ brightness: 0.65, weighted: false });
});

it('is one pair for the app', () => {
  expect(liveHabits()).toBe(liveHabits());
  liveHabits().dispose();
});
