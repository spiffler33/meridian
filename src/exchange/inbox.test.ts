/**
 * The inbox: what a message amounts to the second, third and tenth time.
 *
 * An assistant retries. A relay redelivers. Somebody pastes last week's reply
 * again. None of that is an error and all of it is ordinary, so the claims here
 * are about repetition and order: that the same thing twice is one thing, that
 * old news does not undo new, and above all that something cancelled stays
 * cancelled however often its original turns up.
 *
 * The first half is the pure decision over receipts. The second runs the real
 * store and counts what reached the outbox.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import { closeDb, outboxSize, peekOutbox } from '../lib/db';
import type { OutboxRecord } from '../lib/db';
import { readExchangeRows } from '../lib/directionRows';
import type { ExchangeRow } from '../lib/directionRows';
import { ENTITY, hydrate, resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import { completeCommitment, getProfile, moveContext, setAreaLink, undoLastCommand } from '../services/direction';
import { buildProjectionInput } from '../services/directionInput';
import { parseEnvelope } from './envelope';
import type { Envelope } from './envelope';
import { applyInbound, classifyInbox, dismissInbound, previewInbox } from './inbox';
import type { InboxVerdict } from './inbox';

const SGT = 'Asia/Singapore';
const NOW = Date.parse('2027-01-12T06:15:00.000Z');

/** A checked envelope, by way of the real parser. */
function envelope(type: string, payload: unknown, extra: Record<string, unknown> = {}): Envelope {
  const parsed = parseEnvelope({
    format: 'meridian.exchange',
    version: 1,
    origin: 'demo-assistant',
    originId: 'item-7',
    revision: 1,
    type,
    occurredAt: '2027-01-12T01:00:00Z',
    zone: SGT,
    payload,
    ...extra,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  return parsed.envelope;
}

const DUE = '2027-01-12T17:00:00+08:00';
const deadline = (extra: Record<string, unknown> = {}, payload: Record<string, unknown> = {}) =>
  envelope('deadline', { title: 'Return the lantern', dueAt: DUE, estimateMin: 20, areas: ['family'], ...payload }, extra);
const anchor = (extra: Record<string, unknown> = {}, payload: Record<string, unknown> = {}) =>
  envelope(
    'anchor',
    { title: 'Harbour ferry', startAt: '2027-01-12T16:00:00+08:00', endAt: '2027-01-12T17:00:00+08:00', ...payload },
    { originId: 'ferry', ...extra }
  );
const constraint = (extra: Record<string, unknown> = {}, payload: Record<string, unknown> = {}) =>
  envelope(
    'constraint',
    { label: 'Away at the lighthouse', startDay: '2027-02-05', endDay: '2027-02-08', areas: ['family'], effect: 'protect', ...payload },
    { originId: 'trip', ...extra }
  );
const correction = (changes: Record<string, unknown>, extra: Record<string, unknown> = {}, target = 'item-7', targetRevision = 1) =>
  envelope('correction', { target, targetRevision, changes }, { originId: 'fix-1', occurredAt: '2027-01-12T02:00:00Z', ...extra });
const cancel = (target = 'item-7', targetRevision = 1, extra: Record<string, unknown> = {}) =>
  envelope('cancel', { target, targetRevision }, { originId: 'cancel-1', ...extra });

function receipt(from: Envelope, extra: Partial<ExchangeRow> = {}): ExchangeRow {
  return {
    id: `${from.origin}:${from.originId}`,
    origin: from.origin,
    originId: from.originId,
    revision: from.revision,
    type: from.type,
    status: 'applied',
    occurredAt: from.occurredAt,
    zone: from.zone,
    expiresAt: null,
    correlationId: null,
    payload: { ...from.payload },
    decidedAt: '2027-01-12T03:00:00.000Z',
    doneAt: null,
    ...extra,
  };
}

const verdicts = (batch: Envelope[], receipts: ExchangeRow[] = [], nowMs = NOW): InboxVerdict[] =>
  classifyInbox({ receipts, batch, nowMs }).map((item) => item.verdict);

// -----------------------------------------------------------------------------

describe('deciding', () => {
  it('knows something new, the same thing again, a later one and an earlier one', () => {
    expect(verdicts([deadline()])).toEqual(['new']);
    expect(verdicts([deadline()], [receipt(deadline())])).toEqual(['duplicate']);
    expect(verdicts([deadline({ revision: 2 })], [receipt(deadline())])).toEqual(['superseding']);
    expect(verdicts([deadline()], [receipt(deadline({ revision: 2 }))])).toEqual(['stale']);
    // The same id at another origin is another item.
    expect(verdicts([deadline({ origin: 'other-assistant' })], [receipt(deadline())])).toEqual(['new']);
  });

  it('does not ask again about something set aside, until it changes', () => {
    const aside = receipt(deadline(), { status: 'dismissed' });
    expect(verdicts([deadline()], [aside])).toEqual(['duplicate']);
    expect(verdicts([deadline({ revision: 2 })], [aside])).toEqual(['superseding']);
  });

  it('lets a cancellation outlive every replay of what it cancelled', () => {
    const gone = receipt(deadline({ revision: 2 }), { status: 'cancelled' });
    expect(verdicts([deadline(), deadline({ revision: 2 })], [gone])).toEqual(['cancelled', 'cancelled']);
    // A later version is news, and only the owner can say which to believe.
    const [again] = classifyInbox({ receipts: [gone], batch: [deadline({ revision: 3 })], nowMs: NOW });
    expect(again).toMatchObject({ verdict: 'ambiguous', choices: [{ id: 'accept' }, { id: 'dismiss' }] });
    // Having arrived together, the item is never offered at all.
    expect(verdicts([deadline(), cancel()])).toEqual(['cancelled', 'new']);
    expect(verdicts([cancel()], [gone])).toEqual(['stale']);
    expect(verdicts([cancel('item-7', 2)], [gone])).toEqual(['duplicate']);
  });

  it('ignores what is past its use, by its own word or by the clock', () => {
    expect(verdicts([deadline({ expiresAt: '2027-01-12T06:15:00Z' })])).toEqual(['expired']);
    expect(verdicts([deadline({ expiresAt: '2027-01-12T06:15:01Z' })])).toEqual(['new']);
    expect(verdicts([anchor()], [], Date.parse('2027-01-12T09:00:00Z'))).toEqual(['expired']);
    // Through the 8th in Singapore, so over as the 9th opens there.
    expect(verdicts([constraint()], [], Date.parse('2027-02-08T15:59:59Z'))).toEqual(['new']);
    expect(verdicts([constraint()], [], Date.parse('2027-02-08T16:00:00Z'))).toEqual(['expired']);
    // Late is not over. A missed deadline is still owed.
    expect(verdicts([deadline()], [], Date.parse('2027-01-20T00:00:00Z'))).toEqual(['new']);
  });

  it('recognises our own words coming back', () => {
    const summary = envelope(
      'request',
      { question: 'Is the ferry running on Friday?' },
      { origin: 'meridian', originId: 'request:1' }
    );
    expect(verdicts([summary, deadline({ origin: 'meridian' })])).toEqual(['echo', 'echo']);
    expect(verdicts([envelope('request', { question: 'And yours?' })])).toEqual(['echo']);
  });

  it('takes the latest of several versions, once', () => {
    expect(verdicts([deadline(), deadline({ revision: 3 }), deadline({ revision: 2 }), deadline({ revision: 3 })])).toEqual([
      'stale',
      'new',
      'stale',
      'duplicate',
    ]);
    // One number, two stories. Neither is guessed at.
    expect(verdicts([deadline(), deadline({}, { title: 'Return the oar' })])).toEqual(['ambiguous', 'ambiguous']);
  });

  it('corrects what is here, and only the version it was about', () => {
    const later = '2027-01-13T17:00:00+08:00';
    expect(verdicts([correction({ dueAt: later })], [receipt(deadline())])).toEqual(['new']);
    // The item has moved on; this is a correction to yesterday's version of it.
    expect(verdicts([correction({ dueAt: later })], [receipt(deadline({ revision: 2 }))])).toEqual(['stale']);
    expect(verdicts([correction({ dueAt: later })], [receipt(deadline(), { status: 'cancelled' })])).toEqual(['cancelled']);
    expect(verdicts([correction({ dueAt: later })], [receipt(deadline(), { status: 'dismissed' })])).toEqual(['stale']);
    expect(verdicts([correction({ dueAt: DUE })], [receipt(deadline())])).toEqual(['duplicate']);
    // An older correction arriving after a newer one that is already in place.
    const newer = receipt(correction({ dueAt: later }, { originId: 'fix-2', occurredAt: '2027-01-12T04:00:00Z' }));
    expect(verdicts([correction({ title: 'Return the oar' })], [receipt(deadline()), newer])).toEqual(['stale']);
  });

  it('will not guess what an unplaceable correction was for', () => {
    const only = (item: Envelope, receipts: ExchangeRow[] = []) => {
      const [answer] = classifyInbox({ receipts, batch: [item], nowMs: NOW });
      return [answer.verdict, answer.choices.map((choice) => choice.id)];
    };
    expect(only(correction({ title: 'Return the oar' }))).toEqual(['ambiguous', ['dismiss']]);
    expect(only(correction({ title: 'Return the oar' }, {}, 'item-7', 4), [receipt(deadline())])).toEqual(['ambiguous', ['dismiss']]);
    // A deadline has no start to move, and an end before a start is not an end.
    expect(only(correction({ startAt: DUE }), [receipt(deadline())])).toEqual(['ambiguous', ['dismiss']]);
    expect(only(correction({ endAt: '2027-01-12T15:00:00+08:00' }, {}, 'ferry'), [receipt(anchor())])).toEqual(['ambiguous', ['dismiss']]);
    // Unless what it is about came with it.
    expect(verdicts([correction({ title: 'Return the oar' }), deadline()])).toEqual(['new', 'new']);
  });

  it('asks before reopening something the owner finished', () => {
    const done = receipt(deadline(), { doneAt: '2027-01-12T05:00:00.000Z' });
    expect(verdicts([deadline()], [done])).toEqual(['duplicate']);
    expect(verdicts([deadline({ revision: 2 })], [done])).toEqual(['ambiguous']);
    expect(verdicts([correction({ title: 'Return the oar' })], [done])).toEqual(['ambiguous']);
  });

  it('does not depend on the order things arrive in', () => {
    const batch = [cancel('ferry'), deadline({ revision: 2 }), anchor(), correction({ title: 'Return the oar' }, {}, 'item-7', 2), deadline()];
    const forwards = classifyInbox({ receipts: [], batch, nowMs: NOW }).map((item) => [item.envelope.originId, item.envelope.revision, item.verdict]);
    const backwards = classifyInbox({ receipts: [], batch: [...batch].reverse(), nowMs: NOW }).map((item) => [
      item.envelope.originId,
      item.envelope.revision,
      item.verdict,
    ]);
    expect(backwards.reverse()).toEqual(forwards);
  });
});

describe('the preview', () => {
  it('says what it is, what it says, and what accepting would do — in the owner\'s own time', () => {
    const [line] = previewInbox({ receipts: [], batch: [deadline()], nowMs: NOW, timeZone: SGT });
    expect(line).toMatchObject({
      key: 'demo-assistant:item-7@1',
      kind: 'Deadline',
      title: 'Return the lantern',
      detail: 'due Tue 12 Jan 2027, 17:00 · takes 20 min · Family',
      before: null,
      effect: 'Adds it as something due. Nothing is marked done.',
      from: 'demo-assistant',
    });
    const [elsewhere] = previewInbox({ receipts: [], batch: [deadline()], nowMs: NOW, timeZone: 'Europe/London' });
    expect(elsewhere.detail).toContain('Tue 12 Jan 2027, 09:00');
  });

  it('shows what is here beside what would replace it', () => {
    const receipts = [receipt(deadline()), receipt(anchor())];
    const batch = [
      deadline({ revision: 2 }, { dueAt: '2027-01-13T17:00:00+08:00', estimateMin: null }),
      correction({ startAt: '2027-01-12T16:30:00+08:00', endAt: '2027-01-12T17:30:00+08:00' }, {}, 'ferry'),
      cancel('ferry', 1),
    ];
    expect(previewInbox({ receipts, batch, nowMs: NOW, timeZone: SGT }).map(({ kind, title, before, detail }) => [kind, title, before, detail])).toEqual([
      ['Deadline', 'Return the lantern', 'due Tue 12 Jan 2027, 17:00 · takes 20 min · Family', 'due Wed 13 Jan 2027, 17:00 · Family'],
      ['Correction', 'Harbour ferry', 'Tue 12 Jan 2027, 16:00–17:00', 'Tue 12 Jan 2027, 16:30–17:30'],
      ['Cancellation', 'Harbour ferry', 'Tue 12 Jan 2027, 16:00–17:00', ''],
    ]);
  });

  it('names what a cancellation is about even when the two arrive together', () => {
    const lines = previewInbox({ receipts: [], batch: [constraint(), cancel('trip')], nowMs: NOW, timeZone: SGT });
    expect(lines.map(({ title, verdict, effect }) => [title, verdict, effect !== null])).toEqual([
      ['Away at the lighthouse', 'cancelled', false],
      ['Away at the lighthouse', 'new', true],
    ]);
    const [unknown] = previewInbox({ receipts: [], batch: [cancel('nobody')], nowMs: NOW, timeZone: SGT });
    expect(unknown.title).toBe('Something not on record here');
  });
});

// -----------------------------------------------------------------------------

describe('accepting', () => {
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

  const at = { nowMs: NOW };
  const NO_CALENDAR = { mirror: null, loaded: true, configured: false, error: null, stale: false };
  const input = (nowMs = NOW) => buildProjectionInput({ nowMs, calendar: NO_CALENDAR });
  const events = async () => (await peekOutbox<JournalEvent & OutboxRecord>()).map(({ type, entity, entityId }) => `${type} ${entity} ${entityId}`);

  it('writes once for one acceptance, however many times it lands', async () => {
    const [first, second] = await Promise.all([applyInbound(deadline(), at), applyInbound(deadline(), at)]);
    expect([first.status, second.status]).toEqual(['applied', 'already']);
    resetSession();
    expect((await applyInbound(deadline(), at)).status).toBe('already');
    expect(await events()).toEqual(['upsert exchange demo-assistant:item-7']);
  });

  it('makes an accepted deadline a commitment that can be done and undone, once', async () => {
    await applyInbound(deadline(), at);
    const ref = 'exchange:demo-assistant:item-7';
    const open = (await input()).commitments;
    expect(open).toEqual([
      {
        ref,
        title: 'Return the lantern',
        areas: ['family'],
        status: 'open',
        dueMs: Date.parse(DUE),
        estimateMin: 20,
        pinned: false,
        isEvent: false,
        rev: expect.any(String),
      },
    ]);
    const command = await completeCommitment(ref, NOW + 60_000);
    expect(await completeCommitment(ref, NOW + 61_000)).toEqual(command);
    const done = await input(NOW + 120_000);
    expect(done.commitments[0]).toMatchObject({ status: 'done', doneAtMs: NOW + 60_000, rev: command?.revAfter });
    expect(done.evidence).toEqual([
      { ref, areas: ['family'], observedAt: NOW + 60_000, kind: 'confirmed', label: 'Return the lantern' },
    ]);
    expect(await undoLastCommand()).toBe('undone');
    expect((await input()).commitments).toEqual(open);
    expect(await outboxSize()).toBe(3);
  });

  it('leaves a finished thing finished when its source takes it back afterwards', async () => {
    await applyInbound(deadline(), at);
    await completeCommitment('exchange:demo-assistant:item-7', NOW + 1_000);
    await applyInbound(cancel(), { nowMs: NOW + 2_000 });
    const { commitments, evidence } = await input(NOW + 3_000);
    expect(commitments).toEqual([]);
    // It was done. That it need not have been does not change that.
    expect(evidence).toMatchObject([{ ref: 'exchange:demo-assistant:item-7', kind: 'confirmed', observedAt: NOW + 1_000 }]);
  });

  it('will not undo over a correction that arrived after the completion', async () => {
    await applyInbound(deadline(), at);
    await completeCommitment('exchange:demo-assistant:item-7', NOW + 1_000);
    vi.setSystemTime(NOW + 5_000);
    await applyInbound(deadline({ revision: 2 }), { nowMs: NOW + 5_000, answer: 'accept' });
    expect(await undoLastCommand()).toBe('stale');
  });

  it('shows an accepted time beside a calendar it cannot read, without claiming to have read it', async () => {
    await applyInbound(anchor({}, { eventId: 'ev-ferry', areas: ['self'] }), at);
    const blind = await input();
    expect(blind.calendar).toMatchObject({
      status: 'unavailable',
      reason: 'not-connected',
      events: [{ ref: 'exchange:demo-assistant:ferry', title: 'Harbour ferry', areas: ['self'], calendar: 'demo-assistant' }],
    });
    expect(blind.evidence).toMatchObject([{ kind: 'planned', sameAs: 'cal:ev-ferry' }]);

    // The same ferry on the owner's own calendar is one ferry.
    const event = { id: 'ev-ferry', calendar: 'club', title: 'Ferry', start: '2027-01-12T08:00:00Z', end: '2027-01-12T09:00:00Z', allDay: false, location: null };
    const mirror = { generatedAt: NOW, window: { start: '2027-01-01', end: '2027-02-01' }, calendars: ['club'], events: [event] };
    const sighted = await buildProjectionInput({ nowMs: NOW, calendar: { ...NO_CALENDAR, configured: true, mirror } });
    expect(sighted.calendar.events.map((item) => item.ref)).toEqual(['cal:ev-ferry']);
    // Yesterday's accepted times are nobody's next anchor.
    expect((await input(NOW + 86_400_000)).calendar.events).toEqual([]);
  });

  it('turns an accepted constraint into a soft context the owner can edit, in one commit', async () => {
    await applyInbound(constraint(), at);
    expect(await events()).toEqual([
      'upsert exchange demo-assistant:trip',
      'upsert context exchange:demo-assistant:trip',
    ]);
    const outbox = await peekOutbox<JournalEvent & OutboxRecord>();
    expect(outbox[0].ts).toBe(outbox[1].ts);
    const [context] = (await getProfile()).contexts;
    expect(context).toMatchObject({
      label: 'Away at the lighthouse',
      startDay: '2027-02-05',
      endDay: '2027-02-08',
      endMs: Date.parse('2027-02-08T16:00:00Z'),
      strength: 'soft',
      provenance: { source: 'exchange', ref: 'exchange:demo-assistant:trip', atMs: NOW },
    });
  });

  it('carries a later version through to the context, wherever the owner keeps it', async () => {
    await applyInbound(constraint(), at);
    await moveContext('exchange:demo-assistant:trip', 'device');
    const before = await outboxSize();
    await applyInbound(constraint({ revision: 2 }, { endDay: '2027-02-10' }), { nowMs: NOW + 1_000 });
    expect((await getProfile()).contexts).toMatchObject([{ endDay: '2027-02-10', scope: 'device' }]);
    // The receipt is a record of what was decided. The private context stayed private.
    expect((await events()).slice(before)).toEqual(['upsert exchange demo-assistant:trip']);
  });

  it('corrects only what a correction names', async () => {
    await applyInbound(deadline(), at);
    await applyInbound(correction({ dueAt: '2027-01-13T17:00:00+08:00' }), { nowMs: NOW + 1_000 });
    expect((await input()).commitments).toMatchObject([
      { title: 'Return the lantern', dueMs: Date.parse('2027-01-13T09:00:00Z'), estimateMin: 20 },
    ]);
    // The original, resent: known, and it does not undo the correction.
    expect((await applyInbound(deadline(), { nowMs: NOW + 2_000 })).status).toBe('already');
    expect((await input()).commitments).toMatchObject([{ dueMs: Date.parse('2027-01-13T09:00:00Z') }]);

    await applyInbound(constraint(), at);
    await applyInbound(correction({ title: 'Away on the island', endDay: '2027-02-06' }, { originId: 'fix-2' }, 'trip'), at);
    expect((await getProfile()).contexts).toMatchObject([{ label: 'Away on the island', endDay: '2027-02-06', startDay: '2027-02-05' }]);
  });

  it('takes a cancelled item away and keeps it away', async () => {
    await applyInbound(deadline(), at);
    await applyInbound(constraint(), at);
    expect((await applyInbound(cancel(), at)).status).toBe('applied');
    expect((await applyInbound(cancel('trip', 1, { originId: 'cancel-2' }), at)).status).toBe('applied');
    expect((await input()).commitments).toEqual([]);
    // Ended, not erased: the owner can see that it was there.
    expect((await getProfile()).contexts).toMatchObject([{ label: 'Away at the lighthouse', endedAtMs: NOW }]);

    const before = await outboxSize();
    expect(await applyInbound(deadline(), at)).toMatchObject({ status: 'refused', verdict: 'cancelled' });
    expect(await applyInbound(deadline(), { ...at, answer: 'accept' })).toMatchObject({ status: 'refused', verdict: 'cancelled' });
    expect((await applyInbound(cancel(), at)).status).toBe('already');
    expect(await outboxSize()).toBe(before);

    // On again, at the source, under a later number — and only on the owner's word.
    expect(await applyInbound(constraint({ revision: 2 }), at)).toMatchObject({ status: 'refused', verdict: 'ambiguous' });
    expect((await applyInbound(constraint({ revision: 2 }), { ...at, answer: 'accept' })).status).toBe('applied');
    expect((await getProfile()).contexts[0]).not.toHaveProperty('endedAtMs');
  });

  it('cancels every version up to the one it names, including ones not seen yet', async () => {
    await applyInbound(deadline(), at);
    await applyInbound(cancel('item-7', 3), at);
    expect(await applyInbound(deadline({ revision: 3 }), { ...at, answer: 'accept' })).toMatchObject({ status: 'refused', verdict: 'cancelled' });
    expect(await applyInbound(deadline({ revision: 4 }), at)).toMatchObject({ status: 'refused', verdict: 'ambiguous' });
  });

  it('remembers a cancellation that overtook the thing it cancels', async () => {
    await applyInbound(cancel('ferry', 1), at);
    expect(await applyInbound(anchor(), at)).toMatchObject({ status: 'refused', verdict: 'cancelled' });
    expect((await input()).calendar.events).toEqual([]);
  });

  it('remembers a no, keeps none of the words, and can be asked again', async () => {
    expect((await dismissInbound(deadline(), at)).status).toBe('dismissed');
    expect((await dismissInbound(deadline(), at)).status).toBe('already');
    await hydrate();
    const [aside] = readExchangeRows();
    expect([aside.status, aside.payload]).toEqual(['dismissed', {}]);
    expect((await input()).commitments).toEqual([]);
    expect((await applyInbound(deadline(), at)).status).toBe('already');
    expect((await applyInbound(deadline(), { ...at, answer: 'accept' })).status).toBe('applied');
    expect((await input()).commitments).toMatchObject([{ title: 'Return the lantern' }]);
  });

  it('keeps what was accepted when a later version is declined, and does not ask twice', async () => {
    await applyInbound(deadline(), at);
    const later = deadline({ revision: 2 }, { title: 'Return the oar' });
    await dismissInbound(later, at);
    expect((await input()).commitments).toMatchObject([{ title: 'Return the lantern', status: 'open' }]);
    expect((await applyInbound(later, at)).status).toBe('already');
  });

  it('refuses a correction whose subject has not been accepted, and writes nothing', async () => {
    expect(await applyInbound(correction({ title: 'Return the oar' }), { ...at, answer: 'accept' })).toMatchObject({ status: 'refused' });
    expect(await applyInbound(envelope('request', { question: 'And yours?' }), at)).toMatchObject({ status: 'refused', verdict: 'echo' });
    expect(await applyInbound(deadline({ expiresAt: '2027-01-12T00:00:00Z' }), at)).toMatchObject({ status: 'refused', verdict: 'expired' });
    expect(await outboxSize()).toBe(0);
  });

  it('lets the owner\'s own link outrank what an item came with', async () => {
    await applyInbound(deadline(), at);
    await setAreaLink('exchange:demo-assistant:item-7', { areas: ['build'], dueAtMs: NOW + 3_600_000, estimateMin: 45, pinned: true });
    expect((await input()).commitments).toMatchObject([
      { areas: ['build'], dueMs: NOW + 3_600_000, estimateMin: 45, pinned: true },
    ]);
  });

  it('reads past a receipt somebody edited into nonsense', async () => {
    await applyInbound(deadline(), at);
    const { commit } = await import('../lib/entities');
    await commit([{ entity: ENTITY.exchange, entityId: 'demo-assistant:item-7', type: 'upsert', fields: { payload: { title: 9 } } }]);
    const { commitments, evidence } = await input();
    expect([commitments, evidence]).toEqual([[], []]);
    expect(await completeCommitment('exchange:demo-assistant:item-7', NOW)).toBeNull();
  });
});
