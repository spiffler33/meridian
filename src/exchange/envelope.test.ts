/**
 * The envelope: what may cross, and that nothing else does.
 *
 * The dangerous input here is not garbage. It is a perfectly good message with
 * one field too many — the mail it came from, the price, the guest list — sent
 * by a tool being helpful. So most of these are well-formed envelopes carrying
 * something extra, and the claim is that they do not get in.
 */

import { describe, expect, it } from 'vitest';

import { BATCH_MAX_CHARS, BATCH_MAX_ITEMS, itemKey, parseBatch, parseEnvelope, readPayload } from './envelope';
import { toInstant } from './reading';

const envelope = (type: string, payload: unknown, extra: Record<string, unknown> = {}) => ({
  format: 'meridian.exchange',
  version: 1,
  origin: 'demo-assistant',
  originId: 'item-7',
  revision: 3,
  type,
  occurredAt: '2027-01-12T09:00:00+08:00',
  zone: 'Asia/Singapore',
  payload,
  ...extra,
});

const DEADLINE = { title: 'Return the lantern', dueAt: '2027-01-12T17:00:00+08:00', estimateMin: 20, areas: ['family'] };
const ANCHOR = { title: 'Harbour ferry', startAt: '2027-01-12T16:00:00+08:00', endAt: '2027-01-12T17:00:00+08:00' };
const CONSTRAINT = { label: 'Away at the lighthouse', startDay: '2027-02-05', endDay: '2027-02-08', effect: 'protect' };

const paths = (value: unknown): string[] => {
  const parsed = parseEnvelope(value);
  return parsed.ok ? [] : parsed.errors.map((error) => error.path);
};

describe('reading an envelope', () => {
  it('reads each inbound kind, with every optional answered and every instant in one form', () => {
    expect(parseEnvelope(envelope('deadline', DEADLINE))).toEqual({
      ok: true,
      envelope: {
        ...envelope('deadline', { ...DEADLINE, dueAt: '2027-01-12T09:00:00.000Z' }),
        occurredAt: '2027-01-12T01:00:00.000Z',
        expiresAt: null,
        correlationId: null,
      },
    });
    for (const [type, payload] of [
      ['anchor', ANCHOR],
      ['constraint', CONSTRAINT],
      ['correction', { target: 'item-6', targetRevision: 1, changes: { dueAt: '2027-01-13T17:00:00+08:00' } }],
      ['cancel', { target: 'item-6', targetRevision: 2 }],
      ['request', { question: 'Is the ferry running on Friday?' }],
    ] as const) {
      expect([type, parseEnvelope(envelope(type, payload)).ok]).toEqual([type, true]);
    }
  });

  it('refuses what is not one, on that alone', () => {
    expect(paths(null)).toEqual(['format']);
    expect(paths({ ...envelope('deadline', DEADLINE), format: 'something.else' })).toEqual(['format']);
    expect(paths({ ...envelope('deadline', DEADLINE), version: 2 })).toEqual(['version']);
    expect(paths({ ...envelope('newsletter', {}) })).toContain('type');
  });

  it.each<[string, unknown]>([
    ['origin', envelope('deadline', DEADLINE, { origin: 'Demo Assistant' })],
    ['origin', envelope('deadline', DEADLINE, { origin: 'demo:assistant' })],
    ['originId', envelope('deadline', DEADLINE, { originId: '' })],
    ['originId', envelope('deadline', DEADLINE, { originId: 'item 7' })],
    ['revision', envelope('deadline', DEADLINE, { revision: -1 })],
    ['revision', envelope('deadline', DEADLINE, { revision: '3' })],
    ['occurredAt', envelope('deadline', DEADLINE, { occurredAt: '2027-01-12' })],
    ['zone', envelope('deadline', DEADLINE, { zone: 'Atlantis/Lost_City' })],
    ['expiresAt', envelope('deadline', DEADLINE, { expiresAt: 'soon' })],
    ['payload.title', envelope('deadline', { ...DEADLINE, title: '' })],
    ['payload.dueAt', envelope('deadline', { ...DEADLINE, dueAt: 'Friday at five' })],
    // No zone on it: five o'clock where?
    ['payload.dueAt', envelope('deadline', { ...DEADLINE, dueAt: '2027-01-12T17:00:00' })],
    ['payload.estimateMin', envelope('deadline', { ...DEADLINE, estimateMin: 'about twenty' })],
    ['payload.areas[0]', envelope('deadline', { ...DEADLINE, areas: ['garden'] })],
    // An anchor with no end is a length somebody would have to make up.
    ['payload.endAt', envelope('anchor', { title: 'Harbour ferry', startAt: ANCHOR.startAt })],
    ['payload.endAt', envelope('anchor', { ...ANCHOR, endAt: ANCHOR.startAt })],
    ['payload.endAt', envelope('anchor', { ...ANCHOR, endAt: '2027-01-14T17:00:00+08:00' })],
    // Temporary means it ends.
    ['payload.endDay', envelope('constraint', { ...CONSTRAINT, endDay: undefined })],
    ['payload.endDay', envelope('constraint', { ...CONSTRAINT, endDay: '2027-02-04' })],
    ['payload.endDay', envelope('constraint', { ...CONSTRAINT, endDay: '2027-09-01' })],
    ['payload.changes', envelope('correction', { target: 'item-6', targetRevision: 1, changes: {} })],
    ['payload.targetRevision', envelope('cancel', { target: 'item-6' })],
  ])('names %s when it is wrong', (path, value) => {
    expect(paths(value)).toContain(path);
  });
});

describe('what may not come in', () => {
  it.each<[string, unknown, string]>([
    ['a mail body', envelope('deadline', { ...DEADLINE, body: 'Dear keeper…' }), 'payload.body'],
    ['an amount', envelope('deadline', { ...DEADLINE, amount: { value: 40, currency: 'XTS' } }), 'payload.amount'],
    ['a guest list', envelope('anchor', { ...ANCHOR, attendees: ['a@example.invalid'] }), 'payload.attendees'],
    ['somewhere to fetch', envelope('anchor', { ...ANCHOR, url: 'https://example.invalid' }), 'payload.url'],
    ['something to run', envelope('deadline', DEADLINE, { action: 'complete' }), 'action'],
    ['a strength it may not choose', envelope('constraint', { ...CONSTRAINT, strength: 'commitment' }), 'payload.strength'],
    ['an extra change', envelope('correction', { target: 'x', targetRevision: 1, changes: { title: 'A', done: true } }), 'payload.changes.done'],
  ])('refuses %s', (_what, value, path) => {
    expect(paths(value)).toContain(path);
  });

  it('takes a title and not a document', () => {
    expect(paths(envelope('deadline', { ...DEADLINE, title: 'Subject: hello\nFrom: somebody' }))).toEqual(['payload.title']);
    expect(paths(envelope('deadline', { ...DEADLINE, title: 'x'.repeat(121) }))).toEqual(['payload.title']);
    expect(paths(envelope('deadline', { ...DEADLINE, title: 'two\u2028lines' }))).toEqual(['payload.title']);
  });

  it('takes a few changes and not a calendar', () => {
    const many = Array.from({ length: BATCH_MAX_ITEMS + 1 }, (_, at) => envelope('anchor', ANCHOR, { originId: `item-${at}` }));
    expect(parseBatch(JSON.stringify(many))).toMatchObject({ envelopes: [], error: expect.stringContaining('at most') });
    expect(parseBatch(' '.repeat(BATCH_MAX_CHARS + 1) + '[]').error).not.toBeNull();
  });

  it('repeats nothing it was given when it refuses', () => {
    const parsed = parseBatch(JSON.stringify([envelope('deadline', { ...DEADLINE, title: 7, note: 'secret-words' }, { origin: 'SECRET' })]));
    expect(parsed.refused).toHaveLength(1);
    expect(JSON.stringify(parsed)).not.toContain('secret-words');
    expect(JSON.stringify(parsed)).not.toContain('SECRET');
  });
});

describe('a batch', () => {
  it('is one envelope or a list, and one bad entry does not lose the rest', () => {
    expect(parseBatch(JSON.stringify(envelope('deadline', DEADLINE))).envelopes).toHaveLength(1);
    const mixed = parseBatch(JSON.stringify([envelope('deadline', DEADLINE), { hello: 1 }, envelope('cancel', { target: 'a', targetRevision: 1 })]));
    expect(mixed.envelopes.map((item) => item.type)).toEqual(['deadline', 'cancel']);
    expect(mixed.refused).toMatchObject([{ at: 1, errors: [{ path: 'format' }] }]);
    expect(mixed.error).toBeNull();
  });

  it('says so when there is nothing to read', () => {
    for (const text of ['', '   ', '[]', 'Sure! Here is the JSON: {']) expect(parseBatch(text).error).not.toBeNull();
  });
});

describe('instants', () => {
  it('needs a zone, and lands on the same moment however it was written', () => {
    expect(toInstant('2027-01-12T17:00:00+08:00')).toBe('2027-01-12T09:00:00.000Z');
    expect(toInstant('2027-01-12T09:00:00Z')).toBe('2027-01-12T09:00:00.000Z');
    expect(toInstant('2027-01-12T17:00+08:00')).toBe('2027-01-12T09:00:00.000Z');
    for (const loose of ['2027-01-12', '2027-01-12T17:00:00', '12 January 2027', '2027-02-30T00:00:00Z', 'now', 7, null]) {
      expect([loose, toInstant(loose)]).toEqual([loose, null]);
    }
  });
});

describe('a stored payload', () => {
  it('is checked again on the way out, by the same rules', () => {
    expect(readPayload('deadline', { title: 'Return the lantern', dueAt: '2027-01-12T09:00:00.000Z' })).toMatchObject({ estimateMin: null, areas: [] });
    expect(readPayload('deadline', { title: 'Return the lantern', dueAt: 'whenever' })).toBeNull();
    expect(readPayload('deadline', { title: 'x', dueAt: '2027-01-12T09:00:00.000Z', smuggled: 1 })).toBeNull();
    expect(readPayload('anchor', null)).toBeNull();
  });

  it('keeps the item under one name whatever its revision', () => {
    const parsed = parseEnvelope(envelope('deadline', DEADLINE, { originId: 'a:b' }));
    expect(parsed.ok && itemKey(parsed.envelope)).toBe('demo-assistant:a:b');
  });
});
