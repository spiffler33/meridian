/**
 * The live gateway, against the real store.
 *
 * The Direction screen is tested against a fake; this is the other half — that
 * the real thing keeps the fake's promises. What the screen is told after a
 * write is the claim; what reached the outbox, and what stayed off it, is the
 * other half of it.
 *
 * Synthetic data only: the fictional example file from docs/, and invented
 * contexts.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import example from '../../docs/meridian-2027/examples/settings.example.json?raw';
import { closeDb, outboxSize, peekOutbox } from '../lib/db';
import type { OutboxRecord } from '../lib/db';
import { resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import { createLiveGateway } from './directionGateway';

/** Friday 1 January 2027, 08:15 in Singapore. */
const NEW_YEAR_MORNING = Date.parse('2027-01-01T00:15:00.000Z');
/** Tuesday 12 January 2027, 09:30 in Singapore — inside a weekday morning. */
const TUESDAY_MORNING = Date.parse('2027-01-12T01:30:00.000Z');
const SGT = 'Asia/Singapore';

async function entities(): Promise<string[]> {
  const events = await peekOutbox<JournalEvent & OutboxRecord>();
  return events.map(event => `${event.type} ${event.entity}`);
}

beforeEach(() => {
  resetSession();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NEW_YEAR_MORNING);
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

describe('an untouched device', () => {
  it('loads a calm, complete snapshot and writes nothing to do it', async () => {
    const { gateway } = createLiveGateway();

    const snapshot = await gateway.load();

    expect(snapshot.heading.title).toBe('Today');
    expect(snapshot.influences).toEqual([]);
    expect(Object.keys(snapshot.lights)).toEqual(['health', 'work', 'family', 'build', 'self']);
    expect(Object.values(snapshot.lights).map(light => light.state)).toEqual([
      'unknown',
      'unknown',
      'unknown',
      'unknown',
      'unknown',
    ]);
    expect(snapshot.morning).toBeNull();
    expect(snapshot.canUndoImport).toBe(false);
    expect(snapshot.exchangeReady).toBe(false);
    expect(await outboxSize()).toBe(0);
  });
});

describe('areas', () => {
  it('renames an area, and an empty name gives it its own back', async () => {
    const { gateway } = createLiveGateway();

    await gateway.rename('work', '  Workshop  ');
    expect((await gateway.load()).profile.preferences.labels.work).toBe('Workshop');

    await gateway.rename('work', '   ');
    expect((await gateway.load()).profile.preferences.labels.work).toBe('Work');
  });

  it('saves a goal where the draft says, and moves it only when asked to', async () => {
    const { gateway } = createLiveGateway();

    await gateway.saveGoal({
      area: 'health',
      kind: 'wish',
      text: 'A swim before the ferry',
      cadence: { count: 3, per: 'week' },
      limit: null,
      intentionYear: 2027,
      scope: 'device',
    });
    // Device-only: nothing reached the journal's outbox.
    expect(await outboxSize()).toBe(0);
    const [goal] = (await gateway.load()).profile.goals;
    expect(goal).toMatchObject({ text: 'A swim before the ferry', scope: 'device', intentionYear: 2027 });

    await gateway.keep('goal', goal.id, 'journal');
    expect((await gateway.load()).profile.goals[0]).toMatchObject({ id: goal.id, scope: 'journal' });
    expect(await entities()).toEqual(['upsert goal']);
  });
});

describe('contexts', () => {
  it('a break through Monday is the direction, and ending it can be undone', async () => {
    const { gateway } = createLiveGateway();
    await gateway.rename('work', 'Work');
    await gateway.saveContext({
      label: 'Winter break',
      heading: 'Time together',
      startDay: '2026-12-31',
      endDay: '2027-01-04',
      zone: SGT,
      areas: ['family', 'self'],
      window: null,
      effect: 'protect',
      strength: 'soft',
      pinned: false,
      scope: 'journal',
    });

    let snapshot = await gateway.load();
    // The device's own zone decides "today" here, so only assert what cannot depend on it.
    const [context] = snapshot.profile.contexts;
    expect(context).toMatchObject({ label: 'Winter break', endDay: '2027-01-04', scope: 'journal' });

    await gateway.endContext(context.id);
    snapshot = await gateway.load();
    expect(snapshot.profile.contexts[0].endedAtMs).toBeTypeOf('number');
    expect(snapshot.influences).toEqual([]);

    await gateway.reviveContext(context.id);
    snapshot = await gateway.load();
    expect(snapshot.profile.contexts[0].endedAtMs).toBeUndefined();
  });
});

describe('the work morning', () => {
  it('covers the whole morning in one tap, once, and takes it back', async () => {
    vi.setSystemTime(TUESDAY_MORNING);
    const { gateway } = createLiveGateway();
    await gateway.saveWorkMorning({
      enabled: true,
      // The whole day, so the test does not depend on which zone the machine is in.
      window: { startMin: 0, endMin: 1440 },
      parts: [
        { id: 'replies', label: 'Replies' },
        { id: 'team', label: 'Team' },
      ],
    });

    let snapshot = await gateway.load();
    expect(snapshot.morning).toEqual({ inWindow: true, covered: [], reports: [] });

    const first = await gateway.report({ areas: ['work'], morningPart: 'all' });
    const again = await gateway.report({ areas: ['work'], morningPart: 'all' });
    expect(again).toBe(first);

    snapshot = await gateway.load();
    expect(snapshot.morning?.covered).toEqual(['all']);
    expect(snapshot.morning?.reports).toEqual([{ id: first, part: 'all' }]);

    await gateway.retractReport(first);
    snapshot = await gateway.load();
    expect(snapshot.morning?.covered).toEqual([]);
  });
});

describe('the settings file', () => {
  it('previews without writing, applies to the device without touching the journal, and undoes', async () => {
    const { gateway } = createLiveGateway();

    const preview = await gateway.previewImport(example);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.places.device.changes.length).toBeGreaterThan(0);
    // A preview is only a preview.
    expect((await gateway.load()).profile.preferences.labels.work).toBe('Work');
    expect(await outboxSize()).toBe(0);

    await gateway.applyImport(preview.token, 'device');
    let snapshot = await gateway.load();
    expect(snapshot.profile.preferences.labels.work).toBe('Lantern studio');
    expect(snapshot.profile.preferences.timeZone).toBe('Pacific/Auckland');
    expect(snapshot.profile.goals.length).toBeGreaterThan(0);
    expect(snapshot.profile.goals.every(goal => goal.scope === 'device')).toBe(true);
    expect(snapshot.canUndoImport).toBe(true);
    // The whole point of the device tier: not one event for the journal.
    expect(await outboxSize()).toBe(0);

    // The token named that preview and no other.
    await expect(gateway.applyImport(preview.token, 'device')).rejects.toThrow();

    expect(await gateway.undoImport()).toBe(true);
    snapshot = await gateway.load();
    expect(snapshot.profile.preferences.labels.work).toBe('Work');
    expect(snapshot.profile.goals).toEqual([]);
    expect(snapshot.canUndoImport).toBe(false);
  });

  it('applies the same file a second time and changes nothing', async () => {
    const { gateway } = createLiveGateway();
    const first = await gateway.previewImport(example);
    if (!first.ok) throw new Error('the example file must parse');
    await gateway.applyImport(first.token, 'device');

    const second = await gateway.previewImport(example);
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.places.device).toMatchObject({ changes: [], keptInJournal: [] });
  });

  it('shows a rejected file its reasons and writes nothing', async () => {
    const { gateway } = createLiveGateway();

    const notJson = await gateway.previewImport('not a settings file');
    expect(notJson.ok).toBe(false);

    const wrongFormat = await gateway.previewImport(JSON.stringify({ format: 'something.else', version: 1 }));
    expect(wrongFormat.ok).toBe(false);
    if (!wrongFormat.ok) expect(wrongFormat.error.length).toBeGreaterThan(0);

    expect(await outboxSize()).toBe(0);
  });

  it('reports a field it does not know, and never applies it', async () => {
    const { gateway } = createLiveGateway();
    const withExtra = JSON.stringify({
      format: 'meridian.settings',
      version: 1,
      labels: { self: 'Tide pool' },
      runThis: 'fetch("https://example.invalid")',
    });

    const preview = await gateway.previewImport(withExtra);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.ignored).toEqual(['runThis']);

    await gateway.applyImport(preview.token, 'device');
    const exported = await gateway.exportSettings();
    expect(exported).toContain('Tide pool');
    expect(exported).not.toContain('runThis');
  });
});

describe('the assistant, on a build with no exchange wired', () => {
  it('says so rather than pretending', async () => {
    const { gateway } = createLiveGateway();

    expect(await gateway.shareHandoff('anything')).toBe('failed');
    expect(await gateway.previewInbound('{}')).toEqual({ ok: false, error: 'The exchange is not set up on this build.' });
    await expect(gateway.buildHandoff('day')).rejects.toThrow();
  });
});

describe('being told', () => {
  it('tells the screen after a write, including one the journal never sees', async () => {
    const { gateway, setCalendar } = createLiveGateway();
    let told = 0;
    const stop = gateway.subscribe(() => {
      told += 1;
    });

    await gateway.saveGoal({
      area: 'self',
      kind: 'wish',
      text: 'An hour with the tide tables',
      cadence: null,
      limit: null,
      intentionYear: null,
      scope: 'device',
    });
    expect(told).toBeGreaterThan(0);

    const before = told;
    setCalendar({ mirror: null, loaded: true, configured: false, error: null, stale: false });
    expect(told).toBe(before + 1);

    stop();
    setCalendar({ mirror: null, loaded: true, configured: true, error: null, stale: false });
    expect(told).toBe(before + 1);
  });
});
