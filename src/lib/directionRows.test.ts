/**
 * The six entities, read back out of a journal nobody can vouch for.
 *
 * These rows are read on the path that paints the day, so the failures worth
 * pinning are not the ones that throw — nothing here may — but the ones that
 * read back as something plausible and wrong: a limit that lost its kind and
 * came back as a target, a wish that lost its strength and came back as a
 * commitment, a receipt filed under a name no replay will ever look up.
 *
 * Everything is seeded as journal lines and read through the real session.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, putCachedFile } from './db';
import { ENTITY, hydrate, resetSession } from './entities';
import {
  canonicalAreas,
  DIRECTION_PREFS_ID,
  exchangeRowId,
  isLocalDay,
  isTimeZone,
  readAreaLinkRows,
  readAreaReportRows,
  readContextRows,
  readDirectionPrefsRow,
  readExchangeRows,
  readGoalRows,
  toDayWindow,
} from './directionRows';

const SGT = 'Asia/Singapore';
const SEED_TS = Date.parse('2027-01-01T00:00:00.000Z');

let seq = 0;

/** One journal line, exactly as a file carries it. */
function line(entity: string, entityId: string, fields: unknown, type: 'upsert' | 'delete' = 'upsert'): string {
  seq += 1;
  const event = { id: `e-${seq}`, device: 'seed', seq, ts: SEED_TS + seq, type, entity, entityId };
  return JSON.stringify(type === 'delete' ? event : { ...event, fields });
}

async function seed(...lines: string[]): Promise<void> {
  await putCachedFile({ path: 'journal/2027-01.seed.jsonl', text: lines.join('\n'), sha: null, fetchedAt: 0 });
  resetSession();
  await hydrate();
}

beforeEach(() => {
  seq = 0;
  resetSession();
});

afterEach(async () => {
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

const GOAL = {
  area: 'health',
  kind: 'wish',
  text: 'move most days',
  cadence: { count: 3, per: 'week' },
  limit: null,
  window: null,
  counts: { habits: ['h-swim'] },
  intentionYear: 2027,
  active: true,
  source: 'direction',
  sourceRef: null,
  at: '2027-01-01T01:00:00.000Z',
};

const CONTEXT = {
  label: 'Lantern week',
  heading: 'Time together',
  startAt: '2026-12-30T16:00:00.000Z',
  endAt: '2027-01-04T16:00:00.000Z',
  zone: SGT,
  startDay: '2026-12-31',
  endDay: '2027-01-04',
  areas: ['family'],
  window: null,
  effect: 'protect',
  strength: 'commitment',
  pinned: true,
  affirmedAt: '2027-01-02T00:00:00.000Z',
  endedAt: null,
  source: 'direction',
  sourceRef: null,
  createdAt: '2026-12-30T10:00:00.000Z',
};

describe('a device with none of this in its journal', () => {
  it('answers every read without throwing', async () => {
    await hydrate();
    expect(readDirectionPrefsRow()).toBeNull();
    expect(readGoalRows()).toEqual([]);
    expect(readContextRows()).toEqual([]);
    expect(readAreaLinkRows()).toEqual([]);
    expect(readAreaReportRows()).toEqual([]);
    expect(readExchangeRows()).toEqual([]);
  });
});

describe('machine formats', () => {
  it('takes only a date that exists, by round trip', () => {
    expect(isLocalDay('2027-02-28')).toBe(true);
    // Date.parse rolls this one into March rather than refusing it.
    expect(isLocalDay('2027-02-30')).toBe(false);
    expect(isLocalDay('+002027-02-28')).toBe(false);
    expect(isLocalDay('2027-2-8')).toBe(false);
    expect(isLocalDay(20270228)).toBe(false);
  });

  it('takes only a zone this runtime can compute a day in', () => {
    expect(isTimeZone(SGT)).toBe(true);
    expect(isTimeZone('Atlantis/Lost_City')).toBe(false);
    expect(isTimeZone('')).toBe(false);
    expect(isTimeZone(null)).toBe(false);
  });

  it('keeps known areas only, once each, in the order they are drawn', () => {
    expect(canonicalAreas(['self', 'health', 'self', 'garden', 7])).toEqual(['health', 'self']);
    expect(canonicalAreas('health')).toEqual([]);
  });

  it('reads a window, and refuses one that is not inside a day', () => {
    expect(toDayWindow({ startMin: 480, endMin: 840, days: [5, 1, 1, 9] })).toEqual({ startMin: 480, endMin: 840, days: [1, 5] });
    expect(toDayWindow({ startMin: 0, endMin: 1440 })).toEqual({ startMin: 0, endMin: 1440 });
    // Ends before it starts: a window across midnight is two windows.
    expect(toDayWindow({ startMin: 1380, endMin: 60 })).toBeNull();
    expect(toDayWindow({ startMin: 480.5, endMin: 840 })).toBeNull();
    expect(toDayWindow({ startMin: 0, endMin: 1441 })).toBeNull();
    expect(toDayWindow('mornings')).toBeNull();
  });
});

describe('preferences', () => {
  it('reads what was written and defaults what was not', async () => {
    await seed(
      line(ENTITY.directionPrefs, DIRECTION_PREFS_ID, {
        timeZone: SGT,
        labels: { work: 'Studio' },
        mapActivities: { rowing: ['health'] },
        workMorning: { enabled: true, window: { startMin: 480, endMin: 840 }, parts: [{ id: 'replies', label: 'Replies' }] },
      })
    );
    expect(readDirectionPrefsRow()).toEqual({
      id: DIRECTION_PREFS_ID,
      timeZone: SGT,
      labels: { work: 'Studio' },
      mapDomains: {},
      mapActivities: { rowing: ['health'] },
      mapCalendars: {},
      mapHabits: {},
      workMorning: { enabled: true, window: { startMin: 480, endMin: 840 }, parts: [{ id: 'replies', label: 'Replies' }] },
      openContextFadeDays: null,
    });
  });

  it('drops the malformed parts and keeps the rest', async () => {
    await seed(
      line(ENTITY.directionPrefs, DIRECTION_PREFS_ID, {
        timeZone: 'Atlantis/Lost_City',
        labels: { work: 'Studio', garden: 'Garden', self: 7, family: '  ' },
        mapDomains: { craft: ['build', 'nowhere'], chores: 'family', rest: [] },
        workMorning: { enabled: true, parts: [] },
        openContextFadeDays: -3,
        somethingNew: { from: 'a later build' },
      })
    );
    const prefs = readDirectionPrefsRow();
    expect(prefs?.timeZone).toBeNull();
    expect(prefs?.labels).toEqual({ work: 'Studio' });
    // An entry mapped to nothing is an answer; one mapped to a string is noise.
    expect(prefs?.mapDomains).toEqual({ craft: ['build'], rest: [] });
    expect(prefs?.workMorning).toBeNull();
    expect(prefs?.openContextFadeDays).toBeNull();
    expect(prefs).not.toHaveProperty('somethingNew');
  });

  it('keeps a part of the morning only if it has a name of its own', async () => {
    const parts = [{ id: 'a', label: 'Replies' }, { id: 'a', label: 'Again' }, { id: 'b', label: ' ' }, { label: 'No id' }, 'c'];
    await seed(line(ENTITY.directionPrefs, DIRECTION_PREFS_ID, { workMorning: { window: { startMin: 1, endMin: 2 }, parts } }));
    expect(readDirectionPrefsRow()?.workMorning).toEqual({
      enabled: false,
      window: { startMin: 1, endMin: 2 },
      parts: [{ id: 'a', label: 'Replies' }],
    });
  });

  it('carries a label named like a prototype as the data it is', async () => {
    const fields = '{"mapActivities":{"__proto__":["health"],"constructor":["work"]}}';
    seq += 1;
    await seed(
      `{"id":"e-raw","device":"seed","seq":${seq},"ts":${SEED_TS},"type":"upsert","entity":"directionPrefs","entityId":"direction","fields":${fields}}`
    );
    const table = readDirectionPrefsRow()?.mapActivities ?? {};
    expect(Object.keys(table).sort()).toEqual(['__proto__', 'constructor']);
    expect(Object.getPrototypeOf(table)).toBe(Object.prototype);
  });
});

describe('goals', () => {
  it('reads a whole goal back', async () => {
    await seed(line(ENTITY.goal, 'g-1', GOAL));
    expect(readGoalRows()).toEqual([{ id: 'g-1', ...GOAL }]);
  });

  it('skips a record that is no longer a goal, and only that one', async () => {
    await seed(
      line(ENTITY.goal, 'g-good', GOAL),
      line(ENTITY.goal, 'g-lost-area', { ...GOAL, area: 'garden' }),
      // A limit whose kind was lost must not come back as something to do more of.
      line(ENTITY.goal, 'g-lost-kind', { ...GOAL, kind: 'ceiling' }),
      line(ENTITY.goal, 'g-lost-words', { ...GOAL, text: null }),
      // What an edit arriving after a delete leaves behind.
      line(ENTITY.goal, 'g-deleted', GOAL),
      line(ENTITY.goal, 'g-deleted', {}, 'delete'),
      line(ENTITY.goal, 'g-deleted', { active: false })
    );
    expect(readGoalRows().map((row) => row.id)).toEqual(['g-good']);
  });

  it('never lets two devices\' edits meet as a ceiling with a target on it', async () => {
    await seed(
      line(ENTITY.goal, 'g-1', GOAL),
      // One device makes it a limit; the other, offline, raises the cadence.
      line(ENTITY.goal, 'g-1', { kind: 'limit', cadence: null, limit: { max: 2, per: 'week' } }),
      line(ENTITY.goal, 'g-1', { cadence: { count: 5, per: 'week' } })
    );
    expect(readGoalRows()[0]).toMatchObject({ kind: 'limit', cadence: null, limit: { max: 2, per: 'week' } });
  });

  it('reads a malformed field as absent and leaves its neighbours alone', async () => {
    await seed(
      line(ENTITY.goal, 'g-1', {
        ...GOAL,
        cadence: { count: 0, per: 'week' },
        window: 'evenings',
        counts: { habits: [3, 'h-swim'], activities: 'rowing' },
        intentionYear: 'next',
        active: 'yes',
        source: 'somewhere',
        at: 'yesterday',
      })
    );
    expect(readGoalRows()[0]).toMatchObject({
      text: GOAL.text,
      cadence: null,
      window: null,
      counts: { habits: ['h-swim'] },
      intentionYear: null,
      active: true,
      source: 'direction',
      at: '1970-01-01T00:00:00.000Z',
    });
  });
});

describe('contexts', () => {
  it('reads a whole context back', async () => {
    await seed(line(ENTITY.context, 'c-1', CONTEXT));
    expect(readContextRows()).toEqual([{ id: 'c-1', ...CONTEXT }]);
  });

  it('recovers the display dates from the instants they were computed from', async () => {
    await seed(line(ENTITY.context, 'c-1', { ...CONTEXT, startDay: 'New Year', endDay: 41 }));
    expect(readContextRows()[0]).toMatchObject({ startDay: '2026-12-31', endDay: '2027-01-04' });
  });

  it('never promotes a wish by losing a field, and never invents an end', async () => {
    const { strength, pinned, endAt, affirmedAt, ...rest } = CONTEXT;
    expect([strength, pinned, endAt, affirmedAt]).not.toContain(undefined);
    await seed(line(ENTITY.context, 'c-1', { ...rest, zone: 'Atlantis/Lost_City' }));
    const row = readContextRows()[0];
    expect(row).toMatchObject({ strength: 'soft', pinned: false, endAt: null, endDay: null });
    // Fades from when it was made, which is the last time anyone vouched for it.
    expect(row.affirmedAt).toBe(CONTEXT.createdAt);
    expect(isTimeZone(row.zone)).toBe(true);
  });

  it('skips one that has no name, no start, or no effect anyone can state', async () => {
    await seed(
      line(ENTITY.context, 'c-1', { ...CONTEXT, label: 7 }),
      line(ENTITY.context, 'c-2', { ...CONTEXT, startAt: 'soon' }),
      line(ENTITY.context, 'c-3', { ...CONTEXT, effect: 'overrule' })
    );
    expect(readContextRows()).toEqual([]);
  });

  it('merges two devices field by field, like every other entity', async () => {
    await seed(
      line(ENTITY.context, 'c-1', CONTEXT),
      line(ENTITY.context, 'c-1', { heading: 'Slow days' }),
      line(ENTITY.context, 'c-1', { endedAt: '2027-01-03T02:00:00.000Z' })
    );
    expect(readContextRows()[0]).toMatchObject({
      label: 'Lantern week',
      heading: 'Slow days',
      endedAt: '2027-01-03T02:00:00.000Z',
    });
  });
});

describe('area links', () => {
  it('tells a list the owner emptied from one nobody ever wrote', async () => {
    await seed(
      line(ENTITY.areaLink, 'pulse:p-none', { areas: [], at: '2027-01-02T00:00:00.000Z' }),
      line(ENTITY.areaLink, 'tower:t-due', { dueAt: '2027-01-12T09:00:00.000Z', estimateMin: 20 })
    );
    const rows = new Map(readAreaLinkRows().map((row) => [row.id, row]));
    expect(rows.get('pulse:p-none')).toMatchObject({ areas: [], hasAreas: true });
    expect(rows.get('tower:t-due')).toMatchObject({
      areas: [],
      hasAreas: false,
      dueAt: '2027-01-12T09:00:00.000Z',
      estimateMin: 20,
      pinned: false,
    });
  });

  it('reads an unusable due time or estimate as none recorded', async () => {
    await seed(line(ENTITY.areaLink, 'tower:t-1', { dueAt: 'friday', estimateMin: 0, pinned: 1 }));
    expect(readAreaLinkRows()[0]).toMatchObject({ dueAt: null, estimateMin: null, pinned: false });
  });
});

describe('area reports', () => {
  it('needs a real day and something said about it', async () => {
    await seed(
      line(ENTITY.areaReport, 'r-1', { areas: ['self'], stance: 'rest', day: '2027-01-02', at: '2027-01-02T03:00:00.000Z' }),
      line(ENTITY.areaReport, 'r-2', { areas: ['work'], morningPart: 'all', day: '2027-01-02' }),
      line(ENTITY.areaReport, 'r-3', { areas: ['work'], stance: 'rest', day: '2027-02-30' }),
      line(ENTITY.areaReport, 'r-4', { areas: ['work'], stance: 'magnificent', day: '2027-01-02' })
    );
    expect(readAreaReportRows().map((row) => [row.id, row.stance, row.morningPart])).toEqual([
      ['r-1', 'rest', null],
      ['r-2', null, 'all'],
    ]);
  });
});

describe('exchange receipts', () => {
  const RECEIPT = {
    origin: 'demo-assistant',
    originId: 'item-7',
    revision: 3,
    type: 'deadline',
    status: 'applied',
    payload: { title: 'Return the lantern' },
    decidedAt: '2027-01-02T00:00:00.000Z',
  };

  it('is filed under the name a replay will look for, or it is not a receipt', async () => {
    await seed(
      line(ENTITY.exchange, exchangeRowId('demo-assistant', 'item-7'), RECEIPT),
      line(ENTITY.exchange, 'demo-assistant:item-8', RECEIPT),
      line(ENTITY.exchange, 'demo-assistant:item-9', { ...RECEIPT, originId: 'item-9', revision: 'latest' })
    );
    expect(readExchangeRows()).toEqual([
      {
        id: 'demo-assistant:item-7',
        ...RECEIPT,
        occurredAt: null,
        zone: null,
        expiresAt: null,
        correlationId: null,
        doneAt: null,
      },
    ]);
  });
});
