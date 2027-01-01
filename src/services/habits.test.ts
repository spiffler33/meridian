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
import { readAreaReportRows } from '../lib/directionRows';
import { addAreaReport, saveGoal, savePreferences } from './direction';
import { createLiveGateway } from './directionGateway';
import { buildProjectionInput } from './directionInput';
import { HabitError, createHabitPorts, liveHabits } from './habits';
import type { LiveHabits } from './habits';
import { parseSettingsFile } from './settingsImport';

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
const whittled = (day = TODAY, more: Partial<NoteFact> = {}): NoteFact => ({ goalId: 'whittle', day, state: 'done', wording: 'whittled', ...more });
const today = () => ports.day('whittle', TODAY);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  await savePreferences({ timeZone: SGT }, 'journal');
  await saveGoal({ id: 'whittle', area: 'health', kind: 'wish', text: 'Whittle', cadence: { count: 1, per: 'day' }, sources: { manual: true, pulse: 'direct' } }, 'journal');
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
    const writing = ports.habits.check('whittle', TODAY);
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
    await Promise.all([ports.habits.check('whittle', TODAY), ports.habits.check('whittle', TODAY)]);
    expect(await db.outboxSize()).toBe(before + 1);
    await ports.habits.uncheck('whittle', TODAY);
    expect(today()).toMatchObject({ status: 'unknown', sources: [] });
    await ports.habits.uncheck('whittle', TODAY);
    expect(await db.outboxSize()).toBe(before + 2);
    await ports.habits.check('whittle', TODAY);
    expect(today()?.status).toBe('confirmed');
  });

  it('said again after something overruled it is heard again', async () => {
    await pulse('n1');
    await ports.habits.check('whittle', TODAY);
    await ports.facts.applyFromNote({ ...noted('n1'), atMs: NOW + 60_000 }, [whittled(TODAY, { state: 'missed' })]);
    expect(today()?.status).toBe('missed');
    vi.setSystemTime(NOW + 120_000);
    await ports.habits.check('whittle', TODAY);
    expect(today()).toMatchObject({ status: 'confirmed', checkedByHand: true });
  });

  it('takes back either word of the owner’s', async () => {
    await ports.habits.markMissed('whittle', TODAY);
    expect(today()?.status).toBe('missed');
    await ports.habits.uncheck('whittle', TODAY);
    expect(today()?.status).toBe('unknown');
  });

  it('that cannot be written rejects and changes nothing', async () => {
    vi.spyOn(db, 'enqueue').mockRejectedValueOnce(new Error('full'));
    await expect(ports.habits.check('whittle', TODAY)).rejects.toThrow('full');
    expect(today()?.status).toBe('unknown');
    expect(flush).not.toHaveBeenCalled();
    await ports.habits.check('whittle', TODAY);
    expect(today()?.status).toBe('confirmed');
  });

  it('is refused for a day that has not come and for what is no habit', async () => {
    await saveGoal({ id: 'kind', area: 'self', kind: 'wish', text: 'Be kind' }, 'journal');
    await expect(ports.habits.check('whittle', '2027-01-13')).rejects.toBeInstanceOf(HabitError);
    await expect(ports.habits.check('kind', TODAY)).rejects.toBeInstanceOf(HabitError);
    await expect(ports.habits.check('nobody', TODAY)).rejects.toBeInstanceOf(HabitError);
  });

  it('reaches further back than any fortnight', async () => {
    await ports.habits.check('whittle', '2026-03-02');
    expect(ports.day('whittle', '2026-03-02')?.status).toBe('confirmed');
    expect(ports.habits.month('whittle', '2026-03')?.counts.days).toBe(1);
    expect(ports.onDay('2026-03-02')).toMatchObject([{ goalId: 'whittle', area: 'health', day: { status: 'confirmed' } }]);
  });
});

describe('a note', () => {
  beforeEach(() => pulse('n1'));

  it('and a tap are one day; correcting the note leaves the tap', async () => {
    await ports.habits.check('whittle', TODAY);
    await ports.facts.applyFromNote(noted('n1'), [whittled()]);
    expect(today()).toMatchObject({ times: 1, checkedByHand: true });
    expect(ports.habits.month('whittle', '2027-01')?.counts).toEqual({ days: 1, times: 1, missed: 0 });
    await ports.facts.retractNote('n1');
    expect(today()?.sources.map(({ source }) => source)).toEqual(['manual']);
  });

  it('stays when the tap is taken back, and says where it came from', async () => {
    await ports.habits.check('whittle', TODAY);
    await ports.facts.applyFromNote(noted('n1'), [whittled()]);
    await ports.habits.uncheck('whittle', TODAY);
    expect(today()).toMatchObject({ status: 'confirmed', checkedByHand: false, sources: [{ label: 'From a note at 08:14', wording: 'whittled' }] });
  });

  it('is exactly what it says: a replay writes nothing, and fewer facts is a change', async () => {
    await ports.facts.applyFromNote(noted('n1'), [whittled(), whittled(YESTERDAY)]);
    const size = await db.outboxSize();
    await ports.facts.applyFromNote(noted('n1'), [whittled(YESTERDAY), whittled()]);
    expect(await db.outboxSize()).toBe(size);
    expect(ports.facts.recordedFrom('n1')).toHaveLength(2);
    await ports.facts.applyFromNote(noted('n1'), [whittled()]);
    expect(ports.facts.recordedFrom('n1').map(({ day }) => day)).toEqual([TODAY]);
    expect(ports.day('whittle', YESTERDAY)?.status).toBe('unknown');
  });

  it('cannot bring back what the owner said was wrong', async () => {
    await ports.facts.applyFromNote(noted('n1'), [whittled()]);
    await ports.habits.retract(`p:n1:whittle:${TODAY}`);
    expect(today()?.status).toBe('unknown');
    await ports.facts.applyFromNote(noted('n1'), [whittled()]);
    expect(today()?.status).toBe('unknown');
    expect(ports.facts.recordedFrom('n1')).toEqual([]);
  });

  it('records nothing for a day ahead, a sentence, a goal that hears no notes, or a note that is gone', async () => {
    await saveGoal({ id: 'kind', area: 'self', kind: 'wish', text: 'Be kind' }, 'journal');
    await saveGoal({ id: 'deaf', area: 'self', kind: 'wish', text: 'Deaf', sources: { manual: true, pulse: 'off' } }, 'journal');
    await ports.facts.applyFromNote(noted('n1'), [whittled('2027-01-13'), whittled(TODAY, { goalId: 'kind' }), whittled(TODAY, { goalId: 'deaf' })]);
    await ports.facts.applyFromNote(noted('gone'), [whittled()]);
    expect([...ports.facts.recordedFrom('n1'), ...ports.facts.recordedFrom('gone')]).toEqual([]);
  });

  it('whose note has gone is not read, whoever deleted it', async () => {
    await ports.facts.applyFromNote(noted('n1'), [whittled()]);
    await commit([{ entity: ENTITY.pulse, entityId: 'n1', type: 'delete' }]);
    await vi.waitFor(() => expect(today()?.status).toBe('unknown'));
  });
});

describe('what the owner mapped', () => {
  beforeEach(async () => {
    await saveGoal({ id: 'mast', area: 'health', kind: 'wish', text: 'Mast', cadence: { count: 3, per: 'week' }, counts: { habits: ['old-mast'], activities: ['rigging'] } }, 'journal');
  });
  const mast = (day: string) => ports.day('mast', day);

  it('reads the old checklist, and a wrong tick is put aside without touching it', async () => {
    await commit([{ entity: ENTITY.habitCompletion, entityId: 'old-mast:2026-05-04', type: 'upsert', fields: { habit_id: 'old-mast', date: '2026-05-04' } }]);
    await vi.waitFor(() => expect(mast('2026-05-04')).toMatchObject({ status: 'confirmed', sources: [{ source: 'legacy', label: 'From the old checklist' }] }));
    await ports.habits.retract('l:old-mast:2026-05-04');
    expect(mast('2026-05-04')?.status).toBe('unknown');
  });

  it('hears the coder’s label until the note has been read, and then only the reading', async () => {
    const start = '2027-01-12T01:00:00.000Z';
    await pulse('n2', { signal: 'event', activity: 'rigging', span: { start, end: null, approx: false }, links: { eventId: 'e1' } });
    await pulse('n3', { signal: 'plan', activity: 'rigging', span: { start, end: null, approx: false } });
    await vi.waitFor(() => expect(mast(TODAY)).toMatchObject({ status: 'confirmed', times: 1 }));
    await ports.facts.applyFromNote(noted('n2'), []);
    expect(mast(TODAY)?.status).toBe('unknown');
  });

  it('takes the ledger’s word for a day the owner put a total on', async () => {
    await saveGoal({ id: 'rope', area: 'health', kind: 'limit', text: 'A figure from the ledger', measure: { unit: 'kcal', atMost: 5000 }, counts: { domains: ['rope'] } }, 'journal');
    const meal = (id: string, hour: string, kcal: number, more = {}) =>
      pulse(id, { at: `2027-01-12T${hour}:00:00.000Z`, signal: 'event', domain: 'rope', span: { start: `2027-01-12T${hour}:00:00.000Z`, end: null, approx: false }, nutrition: { kcal, kcalSource: 'estimated' }, ...more });
    await meal('m1', '01', 600);
    await vi.waitFor(() => expect(ports.day('rope', TODAY)?.amount).toEqual({ value: 600, unit: 'kcal', quality: 'estimated' }));
    await meal('m2', '05', 700, { corrections: [{ date: TODAY, kcal: 1500 }] });
    await meal('m3', '11', 400);
    await vi.waitFor(() => expect(ports.day('rope', TODAY)?.amount).toEqual({ value: 1900, unit: 'kcal', quality: 'corrected' }));
  });
});

describe('looking back', () => {
  const tick = (habit: string, date: string) =>
    commit([{ entity: ENTITY.habitCompletion, entityId: `${habit}:${date}`, type: 'upsert', fields: { habit_id: habit, date } }]);

  it('says what a day and a month held, the old checklist by its own names, and lights nothing with it', async () => {
    expect(ports.firstMonth()).toBeNull();
    await ports.habits.check('whittle', '2026-11-05');
    await ports.habits.check('whittle', '2026-11-06');
    await tick('strength', '2026-11-05');
    await tick('mystery', '2026-09-30');
    await vi.waitFor(() => expect(ports.firstMonth()).toBe('2026-09'));
    expect(ports.recordedOn('2026-11-05')).toMatchObject({
      habits: [{ goalId: 'whittle', day: { status: 'confirmed' } }],
      checklist: [{ habitId: 'strength', areas: [] }],
    });
    expect(ports.recordedOn('2026-11-05').checklist[0].label).not.toBe('strength');
    expect(ports.recordedOn('2026-11-07')).toEqual({ day: '2026-11-07', habits: [], checklist: [] });
    const [september, october, november] = ports.months('2026-09', '2026-11');
    expect(september.checklist).toEqual([{ habitId: 'mystery', label: 'An old habit', areas: [], days: 1 }]);
    expect(october.checklist).toEqual([]);
    expect(november.areas.health).toEqual({ days: 2, habits: [{ goalId: 'whittle', title: 'Whittle', kind: 'target', days: 2, times: 2, missed: 0 }] });
    expect(ports.months('2026-12', '2026-11')).toEqual([]);
  });

  it('counts a tick in an area or a goal once it is mapped there, and keeps a habit that was put away', async () => {
    await tick('strength', '2026-11-05');
    await savePreferences({ mappings: { habits: { strength: ['health'] } } }, 'journal');
    await vi.waitFor(() => expect(ports.months('2026-11', '2026-11')[0]?.areas.health.days).toBe(1));
    await saveGoal({ id: 'whittle', counts: { habits: ['strength'] }, active: false }, 'journal');
    await vi.waitFor(() => expect(ports.recordedOn('2026-11-05')).toMatchObject({ habits: [{ goalId: 'whittle' }], checklist: [] }));
    expect(ports.habits.summaries('health')).toEqual([]);
  });
});

describe('the work morning', () => {
  const MORNING = 'work-morning';
  const calendar = { mirror: null, loaded: true, configured: false, error: null, stale: false };
  const gateway = createLiveGateway().gateway;
  const row = () => ports.habits.summaries('work')[0];
  const reports = () => readAreaReportRows();
  const nowAt = async (ms: number) => project(await buildProjectionInput({ nowMs: ms, calendar: { ...calendar, mirror: { generatedAt: ms, window: { start: '2027-01-01', end: '2027-02-01' }, calendars: [], events: [] } } }));
  const ELEVEN = Date.parse('2027-01-12T03:00:00.000Z');

  beforeEach(async () => {
    vi.setSystemTime(ELEVEN);
    await savePreferences({ workMorning: { enabled: true, window: { startMin: 510, endMin: 840, days: [1, 2, 3, 4, 5] }, parts: [{ id: 'orders', label: 'Yard orders' }, { id: 'crew', label: 'The crew' }] } }, 'journal');
    await vi.waitFor(() => expect(row()?.goalId).toBe(MORNING));
  });

  it('ticked here is exactly what a Cover in Direction writes, and does for the day what it does', async () => {
    await gateway.report({ areas: ['work'], morningPart: 'all' });
    const written = reports();
    const released = await nowAt(ELEVEN);
    await vi.waitFor(() => expect(row().today).toMatchObject({ status: 'confirmed', checkedByHand: true }));
    expect(ports.habits.month(MORNING, '2027-01')?.counts.days).toBe(1);
    await ports.habits.uncheck(MORNING, TODAY);
    expect(reports()).toEqual([]);
    expect((await nowAt(ELEVEN)).direction.title).toBe('Work');

    await ports.habits.check(MORNING, TODAY);
    // All but the moment it was said, which is now.
    expect(reports()).toEqual(written.map((report) => ({ ...report, at: reports()[0].at })));
    expect(await nowAt(ELEVEN)).toEqual(released);
    const size = await db.outboxSize();
    await ports.habits.check(MORNING, TODAY);
    await gateway.report({ areas: ['work'], morningPart: 'all' });
    expect(await db.outboxSize()).toBe(size);
    // And Direction's own undo takes the tick back.
    await gateway.retractReport(reports()[0].id);
    await vi.waitFor(() => expect(row().today.status).toBe('unknown'));
  });

  it('covers an earlier day, and no day ahead', async () => {
    await ports.habits.check(MORNING, YESTERDAY);
    expect(reports()).toMatchObject([{ id: `morning:${YESTERDAY}:all`, day: YESTERDAY, areas: ['work'] }]);
    expect(row()).toMatchObject({ today: { status: 'unknown' }, streak: { current: 1 } });
    await expect(ports.habits.check(MORNING, '2027-01-13')).rejects.toMatchObject({ kind: 'day' });
  });

  it('leaves what a note said when the tick is taken back, and adds no second record over it', async () => {
    await pulse('n1');
    await addAreaReport({ id: 'n1:morning:all', areas: ['work'], morningPart: 'all', day: TODAY, atMs: SAID, sourceRef: 'pulse:n1' });
    await ports.habits.check(MORNING, TODAY);
    expect(reports()).toHaveLength(1);
    expect(row().today).toMatchObject({ checkedByHand: false, sources: [{ source: 'pulse', label: 'From a note at 08:14' }] });
    await ports.habits.uncheck(MORNING, TODAY);
    expect(row().today.status).toBe('confirmed');
    await ports.habits.retract(row().today.sources[0].observationId);
    expect(reports()).toEqual([]);
  });

  it('takes one part back and leaves the other', async () => {
    await gateway.report({ areas: ['work'], morningPart: 'orders' });
    await gateway.report({ areas: ['work'], morningPart: 'crew' });
    await vi.waitFor(() => expect(row().today.status).toBe('confirmed'));
    await ports.habits.retract(`report:morning:${TODAY}:crew`);
    expect(row().today).toMatchObject({ status: 'unknown', partial: { have: 1, of: 2, unit: 'parts' } });
  });

  it('cannot be said not done, hears no note as a habit, and is no goal anybody can save', async () => {
    await expect(ports.habits.markMissed(MORNING, TODAY)).rejects.toMatchObject({ kind: 'word' });
    await pulse('n1');
    await ports.facts.applyFromNote(noted('n1'), [whittled(TODAY, { goalId: MORNING })]);
    expect(ports.facts.recordedFrom('n1')).toEqual([]);
    await expect(saveGoal({ id: MORNING, area: 'work', kind: 'wish', text: 'Mine' }, 'journal')).rejects.toMatchObject({ kind: 'invalid' });
    const file = JSON.stringify({ format: 'meridian.settings', version: 1, goals: [{ id: MORNING, area: 'work', kind: 'wish', text: 'Mine' }] });
    expect(parseSettingsFile(file)).toMatchObject({ ok: false, errors: [{ path: 'goals[0].id' }] });
  });

  it('is gone with its lens, and its reports are not', async () => {
    await ports.habits.check(MORNING, TODAY);
    await savePreferences({ workMorning: null }, 'journal');
    await vi.waitFor(() => expect(ports.habits.summaries('work')).toEqual([]));
    await expect(ports.habits.check(MORNING, TODAY)).rejects.toMatchObject({ kind: 'goal' });
    expect(reports()).toHaveLength(1);
  });
});

describe('two devices', () => {
  const event = (device: string, seq: number, ts: number, type: 'upsert' | 'delete', fields?: Record<string, unknown>): JournalEvent =>
    ({ id: `${device}-${seq}`, device, seq, ts, type, entity: ENTITY.observation, entityId: `m:whittle:${TODAY}`, ...(fields ? { fields } : {}) }) as JournalEvent;
  const tapped = { goalId: 'whittle', day: TODAY, state: 'done', source: 'manual', at: new Date(NOW).toISOString() };

  it('ticking one day is one record, in whichever order they meet', () => {
    const events = [event('a', 1, NOW, 'upsert', tapped), event('b', 1, NOW + 5, 'upsert', tapped), event('a', 1, NOW, 'upsert', tapped)];
    for (const order of [events, [...events].reverse()]) expect(Object.keys(fold(order).state[ENTITY.observation] ?? {})).toHaveLength(1);
  });

  it('a check made after another device took it back is whole', async () => {
    const lines = [event('b', 1, NOW - 9, 'upsert', tapped), event('b', 2, NOW - 5, 'delete')].map((one) => JSON.stringify(one)).join('\n');
    expect(parseJournalLines(lines, 'journal/2027-01.b.jsonl').warnings).toEqual([]);
    await db.putCachedFile({ path: 'journal/2027-01.b.jsonl', text: lines, sha: null, fetchedAt: 0 });
    resetSession();
    await ports.habits.check('whittle', TODAY);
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
