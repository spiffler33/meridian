/**
 * The adapters: what the home screen is allowed to believe.
 *
 * Each of these turns a stored row into a claim about somebody's life, so the
 * failures worth pinning are the ones that overclaim and look fine: a plan
 * counted as done, a meal nobody could size counted as zero, one dinner counted
 * twice because two sources saw it, a calendar that never arrived read as a
 * free day.
 *
 * Most of them run the whole path — journal lines, the real session, the real
 * readers — because that is where a hand-edited line or a late enrichment does
 * its damage. The food ones are checked against `dayNutrition` itself: whatever
 * the ledger says a day came to is what the evidence for it must add up to.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import { project } from '../direction';
import type { AreaMappings, Evidence } from '../direction/types';
import { parseCalendar } from '../lib/calendar';
import type { CalendarEvent, CalendarMirror } from '../lib/calendar';
import { closeDb, outboxSize, putCachedFile } from '../lib/db';
import { ENTITY, readPulseRows, resetSession } from '../lib/entities';
import type { PulseRow, PulseSignal } from '../lib/entities';
import { dayNutrition } from '../lib/ledger';
import { completeTowerItem, createTowerItem, updateTowerItem } from './data';
import { completeCommitment, saveContext, saveGoal, savePreferences, setAreaLink } from './direction';
import {
  buildProjectionInput,
  calendarInput,
  evidenceWindow,
  parseRef,
  pulseEvidence,
} from './directionInput';
import type { CalendarSnapshot } from './directionInput';

const SGT = 'Asia/Singapore';
/** Tuesday 12 January 2027, 14:15 in Singapore. */
const NOW = Date.parse('2027-01-12T06:15:00.000Z');
const SEED_TS = Date.parse('2027-01-01T00:00:00.000Z');

const HEALTH_FOOD: Record<string, string[]> = { eating: ['health'], supper: ['family', 'health'], rowing: ['health'] };

// --- fixtures ----------------------------------------------------------------

let seq = 0;
const lines: string[] = [];

/** One journal line from another device. `raw` fields go in exactly as given. */
function line(entity: string, entityId: string, fields: unknown, ts = SEED_TS): void {
  seq += 1;
  lines.push(JSON.stringify({ id: `e-${seq}`, device: 'seed', seq, ts: ts + seq, type: 'upsert', entity, entityId, fields }));
}

function tombstone(entity: string, entityId: string, ts: number): void {
  seq += 1;
  lines.push(JSON.stringify({ id: `e-${seq}`, device: 'seed', seq, ts, type: 'delete', entity, entityId }));
}

/** What a sync leaves behind: the file cached, the session dropped. */
async function pull(): Promise<void> {
  await putCachedFile({ path: 'journal/2027-01.seed.jsonl', text: lines.join('\n'), sha: null, fetchedAt: 0 });
  resetSession();
}

/** A coded pulse, said when it happened unless told otherwise. */
function pulse(id: string, signal: PulseSignal, start: string, extra: Record<string, unknown> = {}): void {
  line(ENTITY.pulse, id, {
    text: `note ${id}`,
    at: start,
    signal,
    domain: null,
    activity: null,
    people: [],
    span: { start, end: null, approx: false },
    links: { eventId: null },
    coderRev: 4,
    ...extra,
  });
}

function prefs(fields: Record<string, unknown>): void {
  line(ENTITY.directionPrefs, 'direction', { timeZone: SGT, ...fields });
}

function timed(id: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent {
  return { id, calendar: 'club', title: id, start, end, allDay: false, location: null, ...extra };
}

function allDay(id: string, start: string, end: string): CalendarEvent {
  return { id, calendar: 'club', title: id, start, end, allDay: true, location: null };
}

function calendar(events: CalendarEvent[] | null, extra: Partial<CalendarSnapshot> = {}): CalendarSnapshot {
  const mirror: CalendarMirror | null =
    events === null
      ? null
      : { generatedAt: NOW, window: { start: '2026-12-01', end: '2027-03-01' }, calendars: ['club'], events };
  return { mirror, loaded: true, configured: true, error: null, stale: false, ...extra };
}

const build = (snapshot: CalendarSnapshot = calendar([])) => buildProjectionInput({ nowMs: NOW, calendar: snapshot });

const byRef = (evidence: readonly Evidence[], ref: string) => evidence.find((fact) => fact.ref === ref);

/** What the evidence for one local day adds up to, the way a consumer would add it. */
function kcalOn(evidence: readonly Evidence[], day: string): number {
  const { startMs } = evidenceWindow(Date.parse(`${day}T04:00:00.000Z`), SGT);
  const opens = startMs + 27 * 86_400_000;
  const dropped = new Set(evidence.map((fact) => fact.supersedes));
  return evidence
    .filter((fact) => fact.observedAt >= opens && fact.observedAt < opens + 86_400_000 && !dropped.has(fact.ref))
    .reduce((total, fact) => total + (fact.measure?.unit === 'kcal' ? fact.measure.value : 0), 0);
}

beforeEach(() => {
  seq = 0;
  lines.length = 0;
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

describe('the window', () => {
  it('is 28 local days ending today, each edge its own midnight', () => {
    const window = evidenceWindow(NOW, SGT);
    expect(window.days).toHaveLength(28);
    expect([window.days[0], window.today, window.tomorrow]).toEqual(['2026-12-16', '2027-01-12', '2027-01-13']);
    expect(new Date(window.startMs).toISOString()).toBe('2026-12-15T16:00:00.000Z');
    expect(new Date(window.factsEndMs).toISOString()).toBe('2027-01-12T16:00:00.000Z');
    expect(new Date(window.plansEndMs).toISOString()).toBe('2027-01-13T16:00:00.000Z');
  });

  it('does not lose or gain an hour across a clock change', () => {
    // New York moved to daylight time on 14 March 2027, inside this window.
    const window = evidenceWindow(Date.parse('2027-03-20T12:00:00.000Z'), 'America/New_York');
    expect(new Date(window.startMs).toISOString()).toBe('2027-02-21T05:00:00.000Z');
    expect(new Date(window.factsEndMs).toISOString()).toBe('2027-03-21T04:00:00.000Z');
  });
});

describe('refs', () => {
  it('come apart into the record behind them', () => {
    expect(parseRef('pulse:p-1')).toEqual({ kind: 'pulse', id: 'p-1' });
    expect(parseRef('pulse:p-1:2027-01-08')).toEqual({ kind: 'pulse', id: 'p-1', day: '2027-01-08' });
    expect(parseRef('habit:h-1:2027-01-08')).toEqual({ kind: 'habit', id: 'h-1', day: '2027-01-08' });
    expect(parseRef('exchange:demo:item:7')).toEqual({ kind: 'exchange', id: 'demo:item:7' });
    expect(parseRef('nothing')).toBeNull();
    expect(parseRef('pulse:')).toBeNull();
  });
});

describe('an empty device', () => {
  it('knows nothing, says so, and writes nothing', async () => {
    const input = await build(calendar(null, { configured: false }));
    expect(input).toMatchObject({
      nowMs: NOW,
      evidence: [],
      commitments: [],
      calendar: { status: 'unavailable', reason: 'not-connected', events: [], allDay: [] },
      lastCommand: null,
    });
    expect(await outboxSize()).toBe(0);
  });
});

describe('pulses', () => {
  it('sees one swim once, though a pulse and the calendar both saw it', async () => {
    prefs({ mapActivities: { swim: ['health'] }, mapCalendars: { club: ['health'] } });
    pulse('p-swim', 'event', '2027-01-11T10:00:00.000Z', {
      activity: 'swim',
      span: { start: '2027-01-11T10:00:00.000Z', end: '2027-01-11T10:45:00.000Z', approx: false },
      links: { eventId: 'ev-swim' },
    });
    await pull();
    const { evidence } = await build(calendar([timed('ev-swim', '2027-01-11T10:00:00Z', '2027-01-11T11:00:00Z')]));

    expect(evidence).toHaveLength(2);
    expect(byRef(evidence, 'pulse:p-swim')).toMatchObject({
      kind: 'reported',
      areas: ['health'],
      sameAs: 'cal:ev-swim',
      tags: { activity: 'swim' },
      measure: { unit: 'minutes', value: 45, quality: 'stated' },
    });
    // Over since yesterday, and still only ever a plan.
    expect(byRef(evidence, 'cal:ev-swim')).toMatchObject({ kind: 'planned', areas: ['health'] });
    expect(byRef(evidence, 'cal:ev-swim')).not.toHaveProperty('measure');
  });

  it('never lets a future workout become one that happened', async () => {
    prefs({ mapActivities: { swim: ['health'] } });
    pulse('p-plan', 'plan', '2027-01-13T10:00:00.000Z', { activity: 'swim', at: '2027-01-12T01:00:00.000Z' });
    // Coded as a block, and it starts tonight. It has not happened either.
    pulse('p-tonight', 'block', '2027-01-12T11:00:00.000Z', { activity: 'swim', at: '2027-01-12T01:00:00.000Z' });
    // A plan whose time came and went is still a plan.
    pulse('p-old-plan', 'plan', '2027-01-08T10:00:00.000Z', { activity: 'swim' });
    // The day after tomorrow is further than this looks.
    pulse('p-later', 'plan', '2027-01-14T10:00:00.000Z', { activity: 'swim', at: '2027-01-12T01:00:00.000Z' });
    await pull();
    const { evidence } = await build();
    expect(evidence.map((fact) => [fact.ref, fact.kind, fact.measure])).toEqual([
      ['pulse:p-old-plan', 'planned', undefined],
      ['pulse:p-tonight', 'planned', undefined],
      ['pulse:p-plan', 'planned', undefined],
    ]);
  });

  it('credits one family walk to two areas and its time once', async () => {
    pulse('p-walk', 'block', '2027-01-10T09:00:00.000Z', {
      activity: 'walk',
      span: { start: '2027-01-10T09:00:00.000Z', end: '2027-01-10T10:30:00.000Z', approx: true },
    });
    await pull();
    await setAreaLink('pulse:p-walk', { areas: ['family', 'health'] });
    const { evidence } = await build();
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({
      areas: ['health', 'family'],
      // The coder placed it approximately, so ninety minutes is an estimate.
      measure: { unit: 'minutes', value: 90, quality: 'estimated' },
    });
  });

  it('asks the link, then the activity, then the domain — and stops at the first answer', async () => {
    prefs({ mapActivities: { sketch: ['build'], admin: [] }, mapDomains: { studio: ['work'] } });
    pulse('p-linked', 'block', '2027-01-10T01:00:00.000Z', { activity: 'sketch', domain: 'studio' });
    pulse('p-activity', 'block', '2027-01-10T02:00:00.000Z', { activity: 'sketch', domain: 'studio' });
    pulse('p-domain', 'block', '2027-01-10T03:00:00.000Z', { activity: 'unlisted', domain: 'studio' });
    // An activity mapped to nothing has answered; its domain is not asked.
    pulse('p-nothing', 'block', '2027-01-10T04:00:00.000Z', { activity: 'admin', domain: 'studio' });
    pulse('p-unknown', 'block', '2027-01-10T05:00:00.000Z', { activity: 'constructor', domain: 'toString' });
    await pull();
    await setAreaLink('pulse:p-linked', { areas: [] });
    const { evidence } = await build();
    expect(evidence.map((fact) => [fact.ref, fact.areas])).toEqual([
      ['pulse:p-linked', []],
      ['pulse:p-activity', ['build']],
      ['pulse:p-domain', ['work']],
      ['pulse:p-nothing', []],
      ['pulse:p-unknown', []],
    ]);
  });

  it('counts a block still under way only up to now', async () => {
    pulse('p-now', 'block', '2027-01-12T06:00:00.000Z');
    await pull();
    const { evidence } = await build();
    // The ledger would close it at the four-hour cap, which is 18:00 tonight.
    expect(evidence[0].measure).toEqual({ unit: 'minutes', value: 15, quality: 'estimated' });
  });

  it('closes a block at the next one, as the ledger does, and calls that an estimate', async () => {
    pulse('p-a', 'block', '2027-01-10T01:00:00.000Z');
    pulse('p-b', 'event', '2027-01-10T01:40:00.000Z', {
      span: { start: '2027-01-10T01:40:00.000Z', end: '2027-01-10T02:00:00.000Z', approx: false },
    });
    await pull();
    const { evidence } = await build();
    expect(evidence.map((fact) => fact.measure)).toEqual([
      { unit: 'minutes', value: 40, quality: 'estimated' },
      { unit: 'minutes', value: 20, quality: 'stated' },
    ]);
  });

  it('takes nothing from a remark, unless the owner says what it was about', async () => {
    prefs({ mapDomains: { kin: ['family'] } });
    for (const signal of ['note', 'state', 'task', 'claim'] as const) {
      pulse(`p-${signal}`, signal, '2027-01-11T01:00:00.000Z', { domain: 'kin' });
      pulse(`q-${signal}`, signal, '2027-01-11T02:00:00.000Z', { domain: 'kin' });
    }
    line(ENTITY.pulse, 'p-uncoded', { text: 'uncoded and unlinked', at: '2027-01-11T03:00:00.000Z' });
    line(ENTITY.pulse, 'q-uncoded', { text: 'uncoded and linked', at: '2027-01-11T04:00:00.000Z' });
    await pull();
    for (const id of ['q-note', 'q-state', 'q-task', 'q-claim', 'q-uncoded']) {
      await setAreaLink(`pulse:${id}`, { areas: ['self'] });
    }
    const { evidence } = await build();
    expect(evidence.map((fact) => [fact.ref, fact.kind, fact.areas])).toEqual([
      // Something intended is not something done, however it was linked.
      ['pulse:q-claim', 'planned', ['self']],
      ['pulse:q-note', 'reported', ['self']],
      ['pulse:q-state', 'reported', ['self']],
      ['pulse:q-task', 'planned', ['self']],
      ['pulse:q-uncoded', 'reported', ['self']],
    ]);
  });

  it('does not let a remark about tomorrow\'s event stand for having been there', async () => {
    pulse('p-looking-forward', 'note', '2027-01-12T01:00:00.000Z', { links: { eventId: 'ev-play' } });
    await pull();
    await setAreaLink('pulse:p-looking-forward', { areas: ['family'] });
    const { evidence } = await build(calendar([timed('ev-play', '2027-01-13T10:00:00Z', '2027-01-13T12:00:00Z')]));
    expect(byRef(evidence, 'pulse:p-looking-forward')).not.toHaveProperty('sameAs');
    expect(byRef(evidence, 'cal:ev-play')?.kind).toBe('planned');
  });

  it('forgets a deleted pulse, however late its coding or its link arrives', async () => {
    prefs({ mapActivities: { eating: ['health'] } });
    pulse('p-gone', 'event', '2027-01-11T05:00:00.000Z', { activity: 'eating', nutrition: { kcal: 700, kcalSource: 'stated' } });
    tombstone(ENTITY.pulse, 'p-gone', SEED_TS + 1_000_000);
    line(
      ENTITY.pulse,
      'p-gone',
      {
        signal: 'event',
        activity: 'eating',
        span: { start: '2027-01-11T05:00:00.000Z', end: null, approx: false },
        nutrition: { kcal: 700, kcalSource: 'stated' },
        corrections: [{ date: '2027-01-11', kcal: 2000 }],
      },
      SEED_TS + 2_000_000
    );
    line(ENTITY.areaLink, 'pulse:p-gone', { areas: ['health'] }, SEED_TS + 3_000_000);
    await pull();
    expect((await build()).evidence).toEqual([]);
  });

  it('shortens a long note for a label and never reads it', async () => {
    pulse('p-long', 'block', '2027-01-11T01:00:00.000Z', { text: `${'🌊'.repeat(100)} health work family` });
    await pull();
    const [fact] = (await build()).evidence;
    expect(Array.from(fact.label ?? '')).toHaveLength(80);
    expect(fact.areas).toEqual([]);
  });
});

describe('food', () => {
  it('leaves a meal nobody could size uncounted, and the day partial', async () => {
    prefs({ mapActivities: HEALTH_FOOD });
    pulse('p-lunch', 'event', '2027-01-11T04:00:00.000Z', { activity: 'eating', nutrition: { kcal: 620, kcalSource: 'stated' } });
    pulse('p-buffet', 'note', '2027-01-11T10:00:00.000Z', { activity: 'eating', nutrition: { kcal: null, kcalSource: 'estimated' } });
    pulse('p-snack', 'note', '2027-01-11T12:00:00.000Z', { activity: 'eating', nutrition: { kcal: 150, kcalSource: 'estimated' } });
    pulse('p-shake', 'note', '2027-01-11T13:00:00.000Z', {
      activity: 'eating',
      nutrition: { kcal: null, kcalSource: 'estimated', proteinG: 30, proteinSource: 'stated' },
    });
    await pull();
    const { evidence } = await build();
    expect(byRef(evidence, 'pulse:p-lunch')?.measure).toEqual({ unit: 'kcal', value: 620, quality: 'stated' });
    expect(byRef(evidence, 'pulse:p-snack')?.measure).toEqual({ unit: 'kcal', value: 150, quality: 'estimated' });
    // It happened, and it has no figure. Not a zero: a zero would make the day look light.
    expect(byRef(evidence, 'pulse:p-buffet')).toMatchObject({ kind: 'reported', areas: ['health'] });
    expect(byRef(evidence, 'pulse:p-buffet')).not.toHaveProperty('measure');
    expect(byRef(evidence, 'pulse:p-shake')?.measure).toEqual({ unit: 'proteinG', value: 30, quality: 'stated' });

    const ledger = dayNutrition(readPulseRows(), '2027-01-11', SGT);
    expect(ledger).toMatchObject({ kcal: 770, uncounted: 2 });
    expect(kcalOn(evidence, '2027-01-11')).toBe(ledger.kcal);
  });

  it('does not count a supper that has not been eaten yet', async () => {
    prefs({ mapActivities: HEALTH_FOOD });
    pulse('p-tonight', 'note', '2027-01-12T11:00:00.000Z', {
      activity: 'eating',
      at: '2027-01-12T05:00:00.000Z',
      nutrition: { kcal: 700, kcalSource: 'estimated' },
    });
    await pull();
    const [fact] = (await build()).evidence;
    expect(fact).toMatchObject({ ref: 'pulse:p-tonight', kind: 'planned' });
    expect(fact).not.toHaveProperty('measure');
  });

  it('is Health\'s business only where the owner mapped it to Health', async () => {
    prefs({ mapDomains: { kin: ['family'] } });
    pulse('p-dinner', 'event', '2027-01-11T11:00:00.000Z', {
      domain: 'kin',
      span: { start: '2027-01-11T11:00:00.000Z', end: '2027-01-11T12:00:00.000Z', approx: false },
      nutrition: { kcal: 900, kcalSource: 'estimated' },
    });
    pulse('p-coffee', 'note', '2027-01-11T01:00:00.000Z', { domain: 'kin', nutrition: { kcal: 40, kcalSource: 'estimated' } });
    await pull();
    const { evidence } = await build();
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({ areas: ['family'], measure: { unit: 'minutes', value: 60 } });

    await setAreaLink('pulse:p-coffee', { areas: ['health'] });
    expect(byRef((await build()).evidence, 'pulse:p-coffee')?.measure).toEqual({ unit: 'kcal', value: 40, quality: 'estimated' });
  });

  it('takes the owner\'s word for a day, and adds only what came after it', async () => {
    prefs({ mapActivities: HEALTH_FOOD });
    pulse('p-breakfast', 'event', '2027-01-12T00:00:00.000Z', { activity: 'eating', nutrition: { kcal: 300, kcalSource: 'estimated' } });
    pulse('p-brunch', 'event', '2027-01-12T02:30:00.000Z', { activity: 'supper', nutrition: { kcal: 500, kcalSource: 'estimated' } });
    pulse('p-total', 'note', '2027-01-12T03:00:00.000Z', { corrections: [{ date: '2027-01-12', kcal: 880 }] });
    pulse('p-lunch', 'event', '2027-01-12T05:00:00.000Z', { activity: 'eating', nutrition: { kcal: 610, kcalSource: 'estimated' } });
    await pull();
    const { evidence } = await build();

    expect(byRef(evidence, 'pulse:p-total:2027-01-12')).toMatchObject({
      kind: 'corrected',
      supersedes: 'pulse:p-brunch',
      // It stands in for a meal that was Family's too, so Family keeps it.
      areas: ['health', 'family'],
      tags: { activity: 'supper' },
      measure: { unit: 'kcal', value: 880, quality: 'stated' },
      observedAt: Date.parse('2027-01-12T03:00:00.000Z'),
    });
    // Covered: it happened, and its own estimate no longer counts.
    expect(byRef(evidence, 'pulse:p-breakfast')?.kind).toBe('reported');
    expect(byRef(evidence, 'pulse:p-breakfast')?.measure?.unit).not.toBe('kcal');
    // Eaten after the owner said it, so it is on top, and still an estimate.
    expect(byRef(evidence, 'pulse:p-lunch')?.measure).toEqual({ unit: 'kcal', value: 610, quality: 'estimated' });

    expect(kcalOn(evidence, '2027-01-12')).toBe(1490);
    expect(dayNutrition(readPulseRows(), '2027-01-12', SGT).kcal).toBe(1490);
  });

  it('agrees with the ledger on every shape a corrected day can take', async () => {
    prefs({ mapActivities: HEALTH_FOOD });
    const meal = (id: string, at: string, kcal: number | null, extra: Record<string, unknown> = {}) =>
      pulse(id, 'event', at, { activity: 'eating', nutrition: { kcal, kcalSource: 'estimated' }, ...extra });
    // Friday, settled on Saturday along with Saturday's own running total.
    meal('p-fri-1', '2027-01-08T04:00:00.000Z', 700);
    meal('p-fri-2', '2027-01-08T11:00:00.000Z', null);
    meal('p-sat-1', '2027-01-09T01:00:00.000Z', 400);
    pulse('p-said', 'note', '2027-01-09T02:00:00.000Z', {
      corrections: [
        { date: '2027-01-08', kcal: 2400 },
        { date: '2027-01-09', kcal: 450 },
      ],
    });
    meal('p-sat-2', '2027-01-09T05:00:00.000Z', 600);
    // A second thought, in the same breath as a meal.
    meal('p-sat-3', '2027-01-09T11:00:00.000Z', 620, { corrections: [{ date: '2027-01-09', kcal: 1500 }] });
    meal('p-sat-4', '2027-01-09T14:00:00.000Z', 200);
    // A day with a total and nothing logged under it.
    pulse('p-sunday', 'note', '2027-01-11T01:00:00.000Z', { activity: 'eating', corrections: [{ date: '2027-01-10', kcal: 1900 }] });
    // An untouched day.
    meal('p-mon', '2027-01-11T04:00:00.000Z', 555);
    await pull();

    const { evidence } = await build();
    const rows = readPulseRows();
    for (const day of ['2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11']) {
      expect([day, kcalOn(evidence, day)]).toEqual([day, dayNutrition(rows, day, SGT).kcal]);
    }
    expect(kcalOn(evidence, '2027-01-09')).toBe(1700);
    // One pulse settled two days, and each is its own fact.
    expect(byRef(evidence, 'pulse:p-said:2027-01-08')).toMatchObject({ supersedes: 'pulse:p-fri-2' });
    expect(byRef(evidence, 'pulse:p-said:2027-01-09')).toBeUndefined();
    expect(byRef(evidence, 'pulse:p-sat-3:2027-01-09')).toMatchObject({ supersedes: 'pulse:p-sat-3' });
    expect(byRef(evidence, 'pulse:p-sunday:2027-01-10')).not.toHaveProperty('supersedes');
    expect(new Set(evidence.map((fact) => fact.ref)).size).toBe(evidence.length);
  });

  it('says nothing about a corrected day that Health was never told about', async () => {
    pulse('p-meal', 'event', '2027-01-08T04:00:00.000Z', { domain: 'kin', nutrition: { kcal: 700, kcalSource: 'estimated' } });
    pulse('p-said', 'note', '2027-01-09T02:00:00.000Z', { corrections: [{ date: '2027-01-08', kcal: 2400 }] });
    await pull();
    expect((await build()).evidence.map((fact) => [fact.ref, fact.kind])).toEqual([['pulse:p-meal', 'reported']]);
  });
});

describe('sparse days', () => {
  it('yields nothing for a day with nothing on it, and never a zero', async () => {
    prefs({ mapActivities: HEALTH_FOOD });
    pulse('p-one', 'block', '2026-12-20T01:00:00.000Z', { activity: 'rowing' });
    line(ENTITY.habit, 'h-1', { label: 'Stretch', category: 'health' });
    line(ENTITY.habitCompletion, 'h-1:2027-01-09', { habit_id: 'h-1', date: '2027-01-09', created_at: '2027-01-09T01:00:00.000Z' });
    await pull();
    const { evidence } = await build();
    expect(evidence.map((fact) => fact.ref)).toEqual(['pulse:p-one', 'habit:h-1:2027-01-09']);
    expect(evidence.some((fact) => fact.measure?.value === 0)).toBe(false);
  });

  it('looks back 28 days and not a day further', async () => {
    pulse('p-in', 'block', '2026-12-15T16:00:00.000Z');
    pulse('p-out', 'block', '2026-12-15T15:59:59.000Z');
    await pull();
    // Both evidence without a zone set would follow the device; pin it.
    await savePreferences({ timeZone: SGT }, 'device');
    expect((await build()).evidence.map((fact) => fact.ref)).toEqual(['pulse:p-in']);
  });
});

describe('habits', () => {
  it('is confirmed on the day it was ticked for, not the day of the tick', async () => {
    prefs({ mapHabits: { 'h-read': ['build'], 'h-odd': [] } });
    line(ENTITY.habit, 'h-read', { label: 'Read', category: 'learning' });
    line(ENTITY.habit, 'h-learn', { label: 'Phrases', category: 'learning' });
    line(ENTITY.habit, 'h-kin', { label: 'Call', category: 'family', archived_at: '2027-01-11T00:00:00.000Z' });
    line(ENTITY.habit, 'h-other', { label: 'Tidy', category: 'other' });
    line(ENTITY.habit, 'h-odd', { label: 'Odd', category: 'health' });
    const ticks: Array<[string, string, string | undefined]> = [
      ['h-read', '2027-01-11', '2027-01-12T01:00:00.000Z'],
      ['h-learn', '2027-01-11', '2027-01-11T03:00:00.000Z'],
      ['h-kin', '2027-01-10', undefined],
      ['h-other', '2027-01-10', undefined],
      ['h-odd', '2027-01-10', undefined],
      // Built in, and never stored: a device that customised nothing ticks these.
      ['strength', '2027-01-09', undefined],
      ['h-gone', '2027-01-09', undefined],
      ['h-read', '2027-01-13', undefined],
      ['h-read', 'someday', undefined],
    ];
    for (const [habit, date, created] of ticks) {
      line(ENTITY.habitCompletion, `${habit}:${date}`, { habit_id: habit, date, ...(created ? { created_at: created } : {}) });
    }
    await pull();
    const { evidence } = await build();
    const facts = new Map(evidence.map((fact) => [fact.ref, fact]));
    expect(evidence.every((fact) => fact.kind === 'confirmed')).toBe(true);
    expect(facts.get('habit:h-read:2027-01-11')).toMatchObject({
      areas: ['build'],
      label: 'Read',
      tags: { habit: 'h-read' },
      // Ticked the next morning. It is a fact about the 11th.
      observedAt: Date.parse('2027-01-10T16:00:00.000Z'),
    });
    expect(facts.get('habit:h-learn:2027-01-11')).toMatchObject({
      // Filed under "learning", which is not a thing the owner said about a
      // light. This used to read Self, and an old journal lit three lights.
      areas: [],
      observedAt: Date.parse('2027-01-11T03:00:00.000Z'),
    });
    expect(facts.get('habit:h-kin:2027-01-10')?.areas).toEqual([]);
    expect(facts.get('habit:h-other:2027-01-10')?.areas).toEqual([]);
    expect(facts.get('habit:h-odd:2027-01-10')?.areas).toEqual([]);
    expect(facts.get('habit:strength:2027-01-09')?.areas).toEqual([]);
    expect(facts.get('habit:strength:2027-01-09')?.label).toBeTruthy();
    expect(facts.get('habit:h-gone:2027-01-09')?.areas).toEqual([]);
    expect(evidence).toHaveLength(7);
  });

  it('lights nothing from an old journal nobody has mapped', async () => {
    line(ENTITY.habit, 'h-kin', { label: 'Call', category: 'family' });
    for (const habit of ['strength', 'h-kin', 'smoke-free']) {
      for (const date of ['2027-01-09', '2027-01-11', '2027-01-12']) line(ENTITY.habitCompletion, `${habit}:${date}`, { habit_id: habit, date });
    }
    await pull();
    const { lights, levels } = project(await build());
    for (const light of Object.values(lights)) expect(light).toEqual({ state: 'unknown', refs: [] });
    for (const level of Object.values(levels ?? {})) expect(level).toMatchObject({ brightness: 0.65, height: 0 });
  });
});

describe('Tower', () => {
  it('takes a due time and minutes only from where the owner recorded them', async () => {
    const at = { last_touched: '2027-01-11T00:00:00.000Z', created_at: '2027-01-11T00:00:00.000Z' };
    line(ENTITY.towerItem, 't-signoff', { text: 'Project sign-off', status: 'active', effort: 'quick', expects_by: '2027-01-15', ...at });
    line(ENTITY.towerItem, 't-wait', { text: 'Ferry refund', status: 'waiting', waiting_on: 'the office', expects_by: 'friday', ...at });
    line(ENTITY.towerItem, 't-some', { text: 'Paper boat', status: 'someday', ...at });
    line(ENTITY.towerItem, 't-walk', { text: 'Lantern walk', status: 'active', is_event: true, ...at });
    line(ENTITY.areaLink, 'tower:t-signoff', { areas: ['work'], dueAt: '2027-01-12T09:00:00.000Z', estimateMin: 20, pinned: true });
    await pull();
    const { commitments } = await build();
    expect(commitments).toEqual([
      {
        ref: 'tower:t-signoff',
        title: 'Project sign-off',
        areas: ['work'],
        status: 'open',
        dueMs: Date.parse('2027-01-12T09:00:00.000Z'),
        dueDay: '2027-01-15',
        estimateMin: 20,
        pinned: true,
        isEvent: false,
        rev: 'active@2027-01-11T00:00:00.000Z',
      },
      // A hope that is not a date is not a due day.
      { ref: 'tower:t-some', title: 'Paper boat', areas: [], status: 'held', pinned: false, isEvent: false, rev: expect.any(String) },
      { ref: 'tower:t-wait', title: 'Ferry refund', areas: [], status: 'waiting', pinned: false, isEvent: false, rev: expect.any(String) },
      { ref: 'tower:t-walk', title: 'Lantern walk', areas: [], status: 'open', pinned: false, isEvent: true, rev: expect.any(String) },
    ]);
  });

  it('is confirmed once done, and not once undone — however it was undone', async () => {
    const viaTower = await createTowerItem({ text: 'Undone from Tower' });
    const kept = await createTowerItem({ text: 'Done and left done' });
    await setAreaLink(`tower:${kept.id}`, { areas: ['build'] });
    await completeTowerItem(viaTower.id);
    // What Tower's own way back writes: the status alone. `done_at` stays behind.
    await updateTowerItem(viaTower.id, { status: 'active' });
    const command = await completeCommitment(`tower:${kept.id}`, NOW);

    const { evidence, commitments, lastCommand } = await build();
    expect(evidence).toEqual([
      { ref: `tower:${kept.id}`, areas: ['build'], observedAt: NOW, kind: 'confirmed', label: 'Done and left done' },
    ]);
    const statuses = new Map(commitments.map((item) => [item.ref, item]));
    expect(statuses.get(`tower:${viaTower.id}`)).toMatchObject({ status: 'open' });
    expect(statuses.get(`tower:${viaTower.id}`)).not.toHaveProperty('doneAtMs');
    expect(statuses.get(`tower:${kept.id}`)).toMatchObject({ status: 'done', doneAtMs: NOW, rev: command?.revAfter });
    expect(lastCommand).toEqual(command);
  });
});

describe('reports', () => {
  it('carries what was said, as said, on the day it was about', async () => {
    line(ENTITY.areaReport, 'r-rest', { areas: ['self'], stance: 'rest', day: '2027-01-12', at: '2027-01-12T03:00:00.000Z', note: 'an early night' });
    line(ENTITY.areaReport, 'r-late', { areas: ['health', 'family'], stance: 'strain', day: '2027-01-10', at: '2027-01-12T03:00:00.000Z' });
    line(ENTITY.areaReport, 'r-morning', { areas: ['work'], morningPart: 'all', day: '2027-01-12', at: '2027-01-12T02:00:00.000Z' });
    line(ENTITY.areaReport, 'r-old', { areas: ['self'], stance: 'rest', day: '2026-11-01', at: '2026-11-01T03:00:00.000Z' });
    prefs({});
    await pull();
    expect((await build()).evidence).toEqual([
      { ref: 'report:r-late', areas: ['health', 'family'], observedAt: Date.parse('2027-01-09T16:00:00.000Z'), kind: 'reported', stance: 'strain' },
      { ref: 'report:r-morning', areas: ['work'], observedAt: Date.parse('2027-01-12T02:00:00.000Z'), kind: 'reported', morningPart: 'all' },
      {
        ref: 'report:r-rest',
        areas: ['self'],
        observedAt: Date.parse('2027-01-12T03:00:00.000Z'),
        kind: 'reported',
        stance: 'rest',
        label: 'an early night',
      },
    ]);
  });
});

describe('a day somebody hoped for', () => {
  const at = { last_touched: '2027-01-01T00:00:00.000Z', created_at: '2027-01-01T00:00:00.000Z' };

  it('is carried while it is today or ahead, and is nothing once it has gone by', async () => {
    // NOW is Tuesday 12 January in Singapore.
    line(ENTITY.towerItem, 't-ahead', { text: 'Collect the banner', status: 'active', expects_by: '2027-01-15', ...at });
    line(ENTITY.towerItem, 't-today', { text: 'Ring the caterer', status: 'active', expects_by: '2027-01-12', ...at });
    line(ENTITY.towerItem, 't-gone', { text: 'Hear back about the venue', status: 'active', expects_by: '2027-01-05', ...at });
    // Linked to an area by the owner, and still not a commitment that was due.
    line(ENTITY.areaLink, 'tower:t-gone', { areas: ['family'] });
    await pull();

    const { commitments } = await build();
    const dueDays = new Map(commitments.map((item) => [item.ref, item.dueDay]));
    expect(dueDays.get('tower:t-ahead')).toBe('2027-01-15');
    expect(dueDays.get('tower:t-today')).toBe('2027-01-12');
    expect(dueDays.get('tower:t-gone')).toBeUndefined();
    // It is still an open item of the owner's; only the date has no say.
    expect(commitments.find((item) => item.ref === 'tower:t-gone')).toMatchObject({ status: 'open', areas: ['family'] });
  });

  it('does not raise a light after ten days away', async () => {
    line(ENTITY.towerItem, 't-gone', { text: 'Hear back about the venue', status: 'active', expects_by: '2027-01-02', ...at });
    line(ENTITY.areaLink, 'tower:t-gone', { areas: ['family'] });
    await pull();

    const projection = project(await build());
    expect(projection.lights.family.state).toBe('unknown');
    expect(projection.direction.kind).not.toBe('commitment');
  });

  it('leaves a due time the owner recorded exactly as it was, however long ago', async () => {
    line(ENTITY.towerItem, 't-owed', { text: 'Send the invoice', status: 'active', ...at });
    line(ENTITY.areaLink, 'tower:t-owed', { areas: ['work'], dueAt: '2027-01-04T09:00:00.000Z', estimateMin: 15 });
    await pull();

    const input = await build();
    expect(input.commitments.find((item) => item.ref === 'tower:t-owed')?.dueMs).toBe(Date.parse('2027-01-04T09:00:00.000Z'));
    // That one is real, and one calm line says so.
    const projection = project(input);
    expect(projection.direction).toMatchObject({ kind: 'commitment', title: 'Send the invoice' });
    expect(projection.lights.work.state).toBe('attention');
  });
});

describe('the calendar', () => {
  const NO_MAPS: AreaMappings = { domains: {}, activities: {}, calendars: {}, habits: {} };
  const read = (snapshot: CalendarSnapshot, nowMs = NOW) =>
    calendarInput(snapshot, NO_MAPS, new Map(), evidenceWindow(nowMs, SGT));

  it('says why it cannot be read, and never that the day is free', () => {
    expect(read(calendar(null, { configured: false }))).toMatchObject({ status: 'unavailable', reason: 'not-connected' });
    expect(read(calendar(null))).toMatchObject({ status: 'unavailable', reason: 'never-synced' });
    // A refresh that failed before anything ever arrived is not a broken file.
    expect(read(calendar(null, { error: 'the read token was refused — check it in settings' }))).toMatchObject({ reason: 'never-synced' });
    for (const text of ['not json', '[]', '{"generated_at":"2027-01-12T00:00:00Z"}']) {
      const { error } = parseCalendar(text);
      expect(error).not.toBeNull();
      expect(read(calendar(null, { error }))).toMatchObject({ status: 'unavailable', reason: 'unreadable' });
    }
    const early = read(calendar(null, { loaded: false }));
    expect(early.status).toBe('unavailable');
    expect(early).not.toHaveProperty('reason');
  });

  it('is current when empty and fresh, stale when quiet or when it does not reach today', () => {
    expect(read(calendar([]))).toEqual({
      status: 'current',
      events: [],
      allDay: [],
      coversFromDay: '2026-12-01',
      coversToDay: '2027-03-01',
      // The mirror's own word for when it was written.
      syncedAtMs: NOW,
    });
    expect(read(calendar([], { stale: true })).status).toBe('stale');
    // Its window ran out. "No events" is then no news about today at all.
    expect(read(calendar([]), Date.parse('2027-04-01T00:00:00.000Z')).status).toBe('stale');
    // A failed refresh over a mirror that is here and fresh changes nothing.
    expect(read(calendar([], { error: 'offline — showing the last mirror that synced' })).status).toBe('current');
  });

  it('keeps what touches today or tomorrow, once each, in a stable order', () => {
    const events = [
      timed('ev-home', '2027-01-12T11:00:00Z', '2027-01-12T12:00:00Z'),
      timed('ev-gym', '2027-01-12T08:00:00Z', '2027-01-12T09:00:00Z', { title: 'Gym' }),
      timed('ev-gym', '2027-01-12T08:00:00Z', '2027-01-12T09:00:00Z', { title: 'Gym', calendar: 'studio' }),
      // Began yesterday, ends at 01:00 today: still on today.
      timed('ev-overnight', '2027-01-11T14:00:00Z', '2027-01-11T17:00:00Z'),
      // Ended exactly as today began: not on it.
      timed('ev-yesterday', '2027-01-11T14:00:00Z', '2027-01-11T16:00:00Z'),
      timed('ev-tomorrow', '2027-01-13T01:00:00Z', '2027-01-13T02:00:00Z'),
      timed('ev-thursday', '2027-01-14T01:00:00Z', '2027-01-14T02:00:00Z'),
      timed('ev-broken-end', '2027-01-12T09:30:00Z', 'later'),
      timed('ev-broken', 'whenever', '2027-01-12T09:30:00Z'),
      allDay('ev-market', '2027-01-11', '2027-01-13'),
      allDay('ev-market-tomorrow', '2027-01-13', '2027-01-14'),
    ];
    const forwards = read(calendar(events));
    expect(forwards.events.map((event) => event.ref)).toEqual([
      'cal:ev-overnight',
      'cal:ev-gym',
      'cal:ev-broken-end',
      'cal:ev-home',
      'cal:ev-tomorrow',
    ]);
    // No readable end is no duration, rather than an invented hour.
    const broken = forwards.events.find((event) => event.ref === 'cal:ev-broken-end');
    expect(broken?.endMs).toBe(broken?.startMs);
    expect(forwards.allDay).toEqual([{ ref: 'cal:ev-market', title: 'ev-market', calendar: 'club' }]);
    expect(read(calendar([...events].reverse()))).toEqual(forwards);
  });

  it('plans across the whole window, and an all-day date is that date in every zone', async () => {
    prefs({ mapCalendars: { club: ['family'] } });
    await pull();
    await setAreaLink('cal:ev-gym', { areas: ['health'] });
    const { evidence, calendar: input } = await build(
      calendar([
        allDay('ev-market', '2027-01-10', '2027-01-11'),
        timed('ev-gym', '2027-01-12T08:00:00Z', '2027-01-12T09:00:00Z'),
        timed('ev-long-ago', '2026-11-01T08:00:00Z', '2026-11-01T09:00:00Z'),
      ])
    );
    expect(evidence.map((fact) => [fact.ref, fact.kind, fact.areas, new Date(fact.observedAt).toISOString()])).toEqual([
      ['cal:ev-market', 'planned', ['family'], '2027-01-09T16:00:00.000Z'],
      ['cal:ev-gym', 'planned', ['health'], '2027-01-12T08:00:00.000Z'],
    ]);
    expect(input.events[0].areas).toEqual(['health']);
  });
});

describe('a journal somebody edited by hand', () => {
  it('reads what it can and throws at nothing', async () => {
    prefs({ mapActivities: { rowing: ['health'] } });
    pulse('p-good', 'block', '2027-01-11T01:00:00.000Z', { activity: 'rowing' });
    line(ENTITY.pulse, 'p-no-span', { text: 'x', at: '2027-01-11T02:00:00.000Z', signal: 'block', activity: 'rowing', span: 'morning' });
    line(ENTITY.pulse, 'p-no-time', { text: 'x', at: 'whenever', signal: 'block', activity: 'rowing' });
    line(ENTITY.pulse, 'p-bad-total', { text: 'x', at: 'whenever', signal: 'note', activity: 'rowing', corrections: [{ date: '2027-01-11', kcal: 1000 }] });
    line(ENTITY.pulse, 'p-numbers', { text: 4, at: 4, signal: 'block', nutrition: [], corrections: 'none' });
    line(ENTITY.towerItem, 't-odd', { text: 9, status: 'finished', done_at: 'then', expects_by: 12 });
    line(ENTITY.habitCompletion, 'odd', { habit_id: 5, date: 7 });
    line(ENTITY.areaLink, 'pulse:p-good', { areas: 'health', dueAt: {} });
    line(ENTITY.context, 'c-odd', { label: 'x' });
    line(ENTITY.goal, 'g-odd', []);
    await pull();
    const { evidence, commitments, profile } = await build();
    expect(evidence.map((fact) => fact.ref)).toEqual(['pulse:p-good', 'pulse:p-no-span', 'pulse:p-bad-total:2027-01-11']);
    // Placed by when it was said, and with no length anybody could vouch for.
    expect(byRef(evidence, 'pulse:p-no-span')).not.toHaveProperty('measure');
    expect(commitments).toMatchObject([{ ref: 'tower:t-odd', title: '', status: 'open' }]);
    expect(profile).toMatchObject({ goals: [], contexts: [] });
  });
});

describe('a profile kept on this device', () => {
  it('shapes everything here and never reaches the journal', async () => {
    await savePreferences(
      { timeZone: SGT, labels: { work: 'Studio' }, mappings: { calendars: { club: ['family'] } }, openContextFadeDays: 5 },
      'device'
    );
    await saveGoal({ area: 'health', kind: 'wish', text: 'move most days' }, 'device');
    await saveContext({ label: 'Lantern week', startDay: '2027-01-11', effect: 'protect', areas: ['family'] }, 'device');
    resetSession();

    const input = await build(calendar([timed('ev-play', '2027-01-12T08:00:00Z', '2027-01-12T09:00:00Z')]));
    expect(input.profile.preferences.labels.work).toBe('Studio');
    expect(input.profile.goals).toMatchObject([{ scope: 'device' }]);
    expect(input.profile.contexts).toMatchObject([{ scope: 'device', zone: SGT }]);
    expect(input.calendar.events[0].areas).toEqual(['family']);
    expect(await outboxSize()).toBe(0);
  });
});

describe('purity', () => {
  it('answers the same whatever order the rows arrive in, and changes none of them', () => {
    const row = (id: string, signal: PulseSignal, start: string, extra: Partial<PulseRow> = {}): PulseRow => ({
      id,
      text: id,
      at: start,
      signal,
      activity: 'eating',
      span: { start, end: null, approx: false },
      ...extra,
    });
    const rows = [
      row('a', 'event', '2027-01-11T01:00:00.000Z', { nutrition: { kcal: 300, kcalSource: 'stated' } }),
      row('b', 'event', '2027-01-11T04:00:00.000Z', { nutrition: { kcal: 500, kcalSource: 'estimated' } }),
      row('c', 'note', '2027-01-11T05:00:00.000Z', { corrections: [{ date: '2027-01-11', kcal: 900 }] }),
      row('d', 'block', '2027-01-11T06:00:00.000Z'),
    ];
    const before = JSON.stringify(rows);
    const mappings: AreaMappings = { domains: {}, activities: { eating: ['health'] }, calendars: {}, habits: {} };
    const window = evidenceWindow(NOW, SGT);
    const forwards = pulseEvidence(rows, mappings, new Map(), window);
    expect(pulseEvidence([...rows].reverse(), mappings, new Map(), window)).toEqual(forwards);
    expect(JSON.stringify(rows)).toBe(before);
  });
});
