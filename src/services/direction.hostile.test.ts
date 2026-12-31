/**
 * Mangled input, by the hundred.
 *
 * The other files here test the mistakes somebody thought of. This one takes
 * good data and breaks it at random — a field missing, a list where a date was,
 * `__proto__` for a name — and holds three things to be true of every result:
 * nothing throws, no instant or figure comes out as NaN, and whatever the app
 * would export it can read back as the same thing.
 *
 * The sequence is seeded, so a failure is the same failure every time.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import exchangeExample from '../../docs/meridian-2027/examples/exchange.example.json?raw';
import settingsExample from '../../docs/meridian-2027/examples/settings.example.json?raw';
import { buildHandoff } from '../exchange/handoff';
import { parseBatch, parseEnvelope } from '../exchange/envelope';
import { previewInbox } from '../exchange/inbox';
import { closeDb, putCachedFile, setMeta } from '../lib/db';
import { readExchangeRows } from '../lib/directionRows';
import { resetSession } from '../lib/entities';
import { buildProjectionInput } from './directionInput';
import { exportSettings, parseSettingsFile, previewSettings } from './settingsImport';

/** Many rounds in one test, on a machine that may be busy with something else. */
const PATIENCE_MS = 30_000;
const NOW = Date.parse('2027-02-02T00:00:00.000Z');
const AT = '2027-02-01T01:00:00.000Z';

/** A small seeded generator. Not good randomness, and it does not need to be. */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

const JUNK: readonly unknown[] = [
  null, true, 0, -1, 1.5, 1e308, '', ' ', 'x', 'health', '__proto__', '2027-01-12', '2027-99-99', AT, 'Asia/Singapore',
  'Atlantis/Lost_City', '🌊🌊', [], {}, [null], ['health', 'x', 3], { a: 1 },
];

/** The same value with about `rate` of its parts replaced, renamed or gone. */
function mangle(value: unknown, rate: number, next: () => number): unknown {
  const pick = <T,>(from: readonly T[]): T => from[Math.floor(next() * from.length)];
  if (next() < rate) return pick(JUNK);
  if (Array.isArray(value)) return value.map((item) => mangle(item, rate, next));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(() => next() > rate / 2)
      .map(([key, item]) => [next() < rate / 3 ? pick(['__proto__', 'constructor', key]) : key, mangle(item, rate, next)])
  );
}

const PREFS = {
  timeZone: 'Asia/Singapore',
  labels: { work: 'Studio' },
  mapDomains: { craft: ['build'] },
  mapActivities: { eating: ['health', 'family'] },
  workMorning: { enabled: true, window: { startMin: 480, endMin: 840, days: [1, 2] }, parts: [{ id: 'a', label: 'Replies' }] },
  openContextFadeDays: 4,
};
const GOAL = {
  area: 'health', kind: 'limit', text: 'late suppers', cadence: { count: 1, per: 'day' }, limit: { max: 1, per: 'week' },
  window: { startMin: 1, endMin: 9 }, counts: { habits: ['h'] }, intentionYear: 2027, active: true, source: 'import', sourceRef: null, at: AT,
};
const CONTEXT = {
  label: 'Lantern week', heading: 'Time together', startAt: AT, endAt: '2027-02-05T16:00:00.000Z', zone: 'Asia/Singapore',
  startDay: '2027-02-01', endDay: '2027-02-05', areas: ['family'], window: null, effect: 'protect', strength: 'soft', pinned: true,
  affirmedAt: AT, endedAt: null, source: 'direction', sourceRef: null, createdAt: AT,
};
const RECORDS: readonly (readonly [entity: string, id: string, fields: object])[] = [
  ['directionPrefs', 'direction', PREFS],
  ['goal', 'g', GOAL],
  ['context', 'c', CONTEXT],
  ['areaLink', 'pulse:p', { areas: ['health'], dueAt: AT, estimateMin: 4, pinned: true, at: AT }],
  ['areaReport', 'r', { areas: ['work'], stance: 'rest', morningPart: 'all', day: '2027-02-01', at: AT, note: 'n', sourceRef: null }],
  [
    'pulse',
    'p',
    {
      text: 'supper', at: AT, signal: 'event', domain: 'craft', activity: 'eating', span: { start: AT, end: null, approx: false },
      links: { eventId: 'v' }, nutrition: { kcal: 700, kcalSource: 'stated' }, corrections: [{ date: '2027-02-01', kcal: 1900 }],
    },
  ],
  ['towerItem', 't', { text: 'sign-off', status: 'done', done_at: AT, last_touched: AT, created_at: AT, expects_by: '2027-02-01', is_event: false }],
  ['habit', 'h', { label: 'Stretch', category: 'learning' }],
  ['habitCompletion', 'h:2027-02-01', { habit_id: 'h', date: '2027-02-01', created_at: AT }],
  ...(JSON.parse(exchangeExample) as Record<string, unknown>[]).map(
    ({ origin, originId, type, occurredAt, zone, payload }, at) =>
      [
        'exchange',
        `${String(origin)}:${String(originId)}`,
        { origin, originId, type, occurredAt, zone, payload, revision: 1, status: 'applied', decidedAt: AT, doneAt: at === 1 ? AT : null },
      ] as const
  ),
];

describe('from outside', () => {
  it('reads or refuses any settings file and any batch, and never throws', () => {
    const next = generator(7);
    let read = 0;
    for (let round = 0; round < 150; round += 1) {
      const settings = parseSettingsFile(JSON.stringify(mangle(JSON.parse(settingsExample), 0.01, next)));
      if (settings.ok) read += 1;
      const batch = parseBatch(JSON.stringify(mangle(JSON.parse(exchangeExample), 0.03, next)));
      for (const envelope of batch.envelopes) expect(parseEnvelope(envelope)).toEqual({ ok: true, envelope });
      previewInbox({ receipts: [], batch: batch.envelopes, nowMs: NOW, timeZone: 'Asia/Singapore' });
    }
    // Some of them have to get through, or this only proves that junk is junk.
    expect(read).toBeGreaterThan(10);
  }, PATIENCE_MS);
});

describe('from a journal somebody edited badly', () => {
  beforeEach(() => {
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

  it('paints the day, sums the figures and exports what it can read back', async () => {
    const next = generator(2027);
    const event = { id: 'v', calendar: 'club', title: 'Supper', start: AT, end: '2027-02-02T02:00:00Z', allDay: false, location: null };
    const mirror = { generatedAt: NOW, window: { start: '2027-01-01', end: '2027-03-01' }, calendars: ['club'], events: [event] };
    const calendar = { mirror, loaded: true, configured: true, error: null, stale: false };

    for (let round = 0; round < 60; round += 1) {
      const lines = RECORDS.map(([entity, entityId, fields], seq) =>
        JSON.stringify({ id: `e-${seq}`, device: 'd', seq, ts: seq, type: 'upsert', entity, entityId, fields: mangle(fields, 0.12, next) })
      );
      await putCachedFile({ path: 'journal/2027-02.d.jsonl', text: lines.join('\n'), sha: null, fetchedAt: 0 });
      await setMeta('direction:profile', mangle({ version: 1, prefs: PREFS, goals: { g2: GOAL }, contexts: { c2: CONTEXT } }, 0.12, next));
      await setMeta('direction:lastCommand', mangle({ id: 'a', kind: 'complete', ref: 'tower:t', title: 't', prior: { status: 'open', rev: 'r' } }, 0.1, next));
      resetSession();

      const input = await buildProjectionInput({ nowMs: NOW, calendar });
      const figures = [
        ...input.evidence.flatMap((fact) => [fact.observedAt, fact.measure?.value ?? 0]),
        ...input.commitments.flatMap((item) => [item.dueMs ?? 0, item.estimateMin ?? 0, item.doneAtMs ?? 0]),
        ...input.calendar.events.flatMap((item) => [item.startMs, item.endMs]),
        ...input.profile.contexts.flatMap((item) => [item.startMs, item.endMs ?? 0, item.affirmedAtMs, item.endedAtMs ?? 0]),
      ];
      expect(figures.every(Number.isFinite)).toBe(true);
      expect(new Set(input.evidence.map((fact) => fact.ref)).size).toBe(input.evidence.length);

      previewInbox({ receipts: readExchangeRows(), batch: parseBatch(exchangeExample).envelopes, nowMs: NOW, timeZone: 'Asia/Singapore' });
      const { envelope } = buildHandoff(input, { span: round % 2 === 0 ? 'day' : 'week' });
      expect(parseEnvelope(envelope)).toEqual({ ok: true, envelope });

      const exported = parseSettingsFile(await exportSettings());
      if (!exported.ok) throw new Error(`an export did not read back: ${JSON.stringify(exported.errors)}`);
      expect(await previewSettings(exported.settings, 'device')).toEqual([]);
    }
  }, PATIENCE_MS);
});
