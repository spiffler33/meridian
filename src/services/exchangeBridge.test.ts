/**
 * The assistant exchange as the Direction screen reaches it: the live gateway
 * with the manual exchange wired, against the real store.
 *
 * What is asserted is what the owner would be shown, what was written and how
 * many times, and — for the summary going out — what is not in it.
 *
 * Synthetic data only: the fictional example list from docs/, and invented
 * items. No assistant is spoken to; the share sheet and the clipboard are
 * stand-ins.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import example from '../../docs/meridian-2027/examples/exchange.example.json?raw';
import type { SharePort } from '../exchange/handoff';
import { closeDb, peekOutbox } from '../lib/db';
import type { OutboxRecord } from '../lib/db';
import { resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import type { InboundItem, InboundPreview } from '../views/direction/gateway';
import { createTowerItem } from './data';
import { getProfile, savePreferences, setAreaLink } from './direction';
import { createLiveGateway } from './directionGateway';
import { createManualExchange } from './exchangeBridge';

const ZONE = 'Pacific/Auckland';
/** Monday 1 February 2027, 11:00 in Auckland (+13:00). */
const MONDAY_MORNING = Date.parse('2027-02-01T11:00:00+13:00');

type Entry = Record<string, unknown> & { payload: Record<string, unknown> };
const EXAMPLE = JSON.parse(example) as Entry[];
const [FERRY, OAR, AWAY, FERRY_MOVED, OAR_CANCELLED] = EXAMPLE;

function live(share?: SharePort) {
  return createLiveGateway({ exchange: (ports) => createManualExchange({ ...ports, share }) }).gateway;
}

function items(preview: InboundPreview): InboundItem[] {
  if (!preview.ok) throw new Error(`expected a preview, got: ${preview.error}`);
  return preview.items;
}

function token(preview: InboundPreview): string {
  if (!preview.ok) throw new Error(`expected a preview, got: ${preview.error}`);
  return preview.token;
}

async function written(): Promise<string[]> {
  const events = await peekOutbox<JournalEvent & OutboxRecord>();
  return events.map((event) => `${event.type} ${event.entity} ${event.entityId}`);
}

beforeEach(async () => {
  resetSession();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MONDAY_MORNING);
  await savePreferences({ timeZone: ZONE }, 'device');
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

describe('a build with the manual exchange wired', () => {
  it('says so, and writes nothing to say it', async () => {
    const gateway = live();
    expect((await gateway.load()).exchangeReady).toBe(true);
    expect(await written()).toEqual([]);
  });
});

describe('a summary going out', () => {
  it('is lines the owner can read, and leaves out every word they wrote', async () => {
    const item = await createTowerItem({ text: 'Varnish the skiff before the regatta' });
    await setAreaLink(`tower:${item.id}`, {
      areas: ['build'],
      dueAtMs: Date.parse('2027-02-01T17:00:00+13:00'),
      estimateMin: 20,
    });
    await savePreferences({ labels: { build: 'Boatshed' } }, 'device');

    const draft = await live().buildHandoff('day');

    expect(draft.question).toBe('');
    expect(draft.lines.length).toBeGreaterThan(0);
    for (const line of draft.lines) {
      expect(Object.keys(line).sort()).toEqual(['id', 'included', 'text']);
      expect(line.included).toBe(true);
    }
    const everything = draft.lines.map((line) => line.text).join('\n');
    // Something is due, and when: that much crosses.
    expect(everything).toContain('17:00');
    // What it is called, and what the owner calls the area, do not.
    expect(everything).not.toContain('Varnish');
    expect(everything).not.toContain('skiff');
    expect(everything).not.toContain('Boatshed');
  });

  it('hands exactly the approved text to the share sheet, once, and reports what the platform said', async () => {
    const share = vi.fn(async () => undefined);
    const copy = vi.fn(async () => undefined);
    const gateway = live({ share, copy });

    expect(await gateway.shareHandoff('Monday 1 February\nNothing recorded for today.')).toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith('Monday 1 February\nNothing recorded for today.');
    expect(copy).not.toHaveBeenCalled();
  });

  it('does not copy behind a share sheet the owner closed', async () => {
    const closed = Object.assign(new Error('closed'), { name: 'AbortError' });
    const copy = vi.fn(async () => undefined);
    const gateway = live({ share: () => Promise.reject(closed), copy });

    expect(await gateway.shareHandoff('anything')).toBe('cancelled');
    expect(copy).not.toHaveBeenCalled();
  });

  it('falls back to the clipboard where there is no share sheet, and says failed when there is neither', async () => {
    const copy = vi.fn(async () => undefined);
    expect(await live({ copy }).shareHandoff('anything')).toBe('copied');
    expect(await live({}).shareHandoff('anything')).toBe('failed');
  });
});

describe('something pasted in', () => {
  it('is refused whole, in a sentence, when it is not an exchange at all — and nothing is written', async () => {
    const gateway = live();

    expect(await gateway.previewInbound('   ')).toEqual({ ok: false, error: 'There is nothing here.' });
    const prose = await gateway.previewInbound('Your ferry is booked for Friday at 9:15.');
    expect(prose.ok).toBe(false);
    if (!prose.ok) expect(prose.error).toMatch(/^This is not readable JSON/);
    expect(await written()).toEqual([]);
  });

  it('shows each item of a list for what it is, in the owner’s own time, and writes nothing to show it', async () => {
    const preview = await live().previewInbound(JSON.stringify([FERRY, OAR, AWAY]));
    const [ferry, oar, away] = items(preview);

    expect(ferry.summary).toBe('Fixed time: Ferry to the lighthouse');
    expect(ferry.verdict).toBe('new');
    expect(ferry.acceptable).toBe(true);
    expect(ferry.detail).toContain('09:15');
    expect(ferry.detail).toContain('From demo-assistant');

    expect(oar.summary).toBe('Deadline: Return the borrowed oar');
    expect(oar.detail).toContain('Nothing is marked done');

    expect(away.summary).toBe('Temporary context: Away at the lighthouse');
    expect(away.detail).toContain('edit or end in Direction');

    expect(new Set(items(preview).map((item) => item.id)).size).toBe(3);
    expect(await written()).toEqual([]);
  });

  it('keeps the readable items of a list with a broken entry in it, and names the rule without repeating the value', async () => {
    const broken = { ...OAR, originId: 'oar-with-no-offset', payload: { ...OAR.payload, dueAt: '2027-02-04T17:00:00' } };
    const preview = await live().previewInbound(JSON.stringify([FERRY, broken, 'just a sentence']));
    const [ferry, second, third] = items(preview);

    expect(ferry.acceptable).toBe(true);
    expect(second).toMatchObject({ verdict: 'unreadable', acceptable: false, summary: 'Entry 2 of the list' });
    expect(second.detail).toContain('dueAt');
    expect(second.detail).not.toContain('2027-02-04T17:00:00');
    expect(third).toMatchObject({ verdict: 'unreadable', acceptable: false, summary: 'Entry 3 of the list' });
  });

  it('recognises Meridian’s own summary coming back, and offers nothing for it', async () => {
    const echo = {
      format: 'meridian.exchange',
      version: 1,
      origin: 'meridian',
      originId: 'summary:2027-02-01',
      revision: 1,
      type: 'summary',
      occurredAt: '2027-02-01T10:00:00+13:00',
      zone: ZONE,
      payload: { span: 'day', startDay: '2027-02-01', endDay: '2027-02-01', areas: [], due: [], fixed: [], uncertain: [], question: null },
    };
    const preview = await live().previewInbound(JSON.stringify(echo));
    // Either the envelope reads as ours and is an echo, or its payload is not
    // one this build writes and it is unreadable. Never something to accept.
    for (const item of items(preview)) {
      expect(item.acceptable).toBe(false);
      expect(['echo', 'unreadable']).toContain(item.verdict);
    }
  });
});

describe('accepting', () => {
  it('takes exactly what was ticked, once, and leaves the rest untouched', async () => {
    const gateway = live();
    const preview = await gateway.previewInbound(JSON.stringify([FERRY, OAR, AWAY]));
    const [, oar] = items(preview);

    await gateway.applyInbound(token(preview), [oar.id]);

    expect(await written()).toEqual(['upsert exchange demo-assistant:return-the-borrowed-oar']);
    const profile = await getProfile();
    expect(profile.contexts).toEqual([]);

    // Pasted again: the accepted one is already here; the others are still new.
    const again = items(await gateway.previewInbound(JSON.stringify([FERRY, OAR, AWAY])));
    expect(again.map((item) => item.verdict)).toEqual(['new', 'duplicate', 'new']);
    expect(again[1].acceptable).toBe(false);
  });

  it('writes once however many times the same screenful is applied', async () => {
    const gateway = live();
    const text = JSON.stringify([OAR]);
    const first = await gateway.previewInbound(text);
    const second = await gateway.previewInbound(text);

    await gateway.applyInbound(token(first), [items(first)[0].id]);
    // The second screen is now out of date. It is refused before any write.
    await expect(gateway.applyInbound(token(second), [items(second)[0].id])).rejects.toThrow();

    expect(await written()).toEqual(['upsert exchange demo-assistant:return-the-borrowed-oar']);
  });

  it('turns an accepted constraint into a context the owner can see and end in Direction', async () => {
    const gateway = live();
    const preview = await gateway.previewInbound(JSON.stringify([AWAY]));

    await gateway.applyInbound(token(preview), [items(preview)[0].id]);

    const { contexts } = await getProfile();
    expect(contexts).toHaveLength(1);
    expect(contexts[0]).toMatchObject({
      label: 'Away at the lighthouse',
      heading: 'Time on the island',
      startDay: '2027-02-05',
      endDay: '2027-02-08',
      effect: 'protect',
      // An assistant can say the owner is away; it cannot make that binding.
      strength: 'soft',
    });
    expect(contexts[0].provenance.source).toBe('exchange');
  });

  it('accepts an item and the correction to it together, in the order they were written', async () => {
    const gateway = live();
    const preview = await gateway.previewInbound(JSON.stringify([FERRY, FERRY_MOVED]));
    const [ferry, moved] = items(preview);
    expect(moved.summary).toBe('Correction: Ferry to the lighthouse');
    expect(moved.acceptable).toBe(true);

    // Ticked in the other order on purpose.
    await gateway.applyInbound(token(preview), [moved.id, ferry.id]);

    const after = items(await gateway.previewInbound(JSON.stringify([FERRY, FERRY_MOVED])));
    expect(after.every((item) => !item.acceptable)).toBe(true);
  });

  it('refuses a correction ticked without the item it corrects, before writing anything', async () => {
    const gateway = live();
    const preview = await gateway.previewInbound(JSON.stringify([FERRY, FERRY_MOVED]));
    const [, moved] = items(preview);

    await expect(gateway.applyInbound(token(preview), [moved.id])).rejects.toThrow();

    expect(await written()).toEqual([]);
  });

  it('keeps a cancelled item away when the old message is pasted again later', async () => {
    const gateway = live();
    const first = await gateway.previewInbound(JSON.stringify([OAR]));
    await gateway.applyInbound(token(first), [items(first)[0].id]);

    const cancel = await gateway.previewInbound(JSON.stringify([OAR_CANCELLED]));
    const [cancellation] = items(cancel);
    expect(cancellation.summary).toBe('Cancellation: Return the borrowed oar');
    await gateway.applyInbound(token(cancel), [cancellation.id]);

    const replay = items(await gateway.previewInbound(JSON.stringify([OAR])));
    expect(replay[0].verdict).toBe('cancelled');
    expect(replay[0].acceptable).toBe(false);
  });

  it('refuses a token it no longer holds, and ticks it was never shown', async () => {
    const gateway = live();
    const preview = await gateway.previewInbound(JSON.stringify([OAR]));

    await expect(gateway.applyInbound('inbound-999', [items(preview)[0].id])).rejects.toThrow();
    await expect(gateway.applyInbound(token(preview), ['7:somebody:else@1'])).rejects.toThrow();
    expect(await written()).toEqual([]);
  });
});
