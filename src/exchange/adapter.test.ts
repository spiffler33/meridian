/**
 * The adapters: how it behaves when the other side does not.
 *
 * No adapter has ever spoken to a real assistant or a real relay, and nothing
 * here pretends otherwise. What is tested is this side of the contract: a
 * refused key is refused once and named without being repeated, a relay that is
 * not there costs three tries and nothing else, and the app never notices.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import example from '../../docs/meridian-2027/examples/exchange.example.json?raw';
import { closeDb, outboxSize } from '../lib/db';
import { resetSession } from '../lib/entities';
import { buildProjectionInput } from '../services/directionInput';
import { ManualAdapter, SyntheticAdapter } from './adapter';
import { CloudflareAdapter, RelayDisabledError } from './cloudflare';
import type { RelayConfig } from './cloudflare';
import { buildRequest } from './handoff';
import { applyInbound, classifyInbox } from './inbox';

const NOW = Date.parse('2027-02-02T00:00:00.000Z');
const OUTGOING = buildRequest({ id: 'demo-1', question: 'Is the ferry running?', nowMs: NOW, timeZone: 'Pacific/Auckland' });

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

describe('by hand', () => {
  const manual = (text: string | null) => new ManualAdapter({ read: () => Promise.resolve(text) });

  it('reads the documented example, all five kinds of it', async () => {
    const answer = await manual(example).pull();
    expect(answer.ok && answer.batch.envelopes.map((item) => item.type)).toEqual([
      'anchor', 'deadline', 'constraint', 'correction', 'cancel',
    ]);
    expect(answer.ok && answer.batch.refused).toEqual([]);
    const items = classifyInbox({ receipts: [], batch: answer.ok ? answer.batch.envelopes : [], nowMs: NOW });
    expect(items.map((item) => item.verdict)).toEqual(['new', 'cancelled', 'new', 'new', 'new']);
  });

  it('knows a change of mind from a mess', async () => {
    expect(await manual(null).pull()).toMatchObject({ ok: false, kind: 'cancelled' });
    expect(await manual('Here you go! ```json').pull()).toMatchObject({ ok: false, kind: 'unreadable' });
    const failing = new ManualAdapter({ read: () => Promise.reject(new Error('disk: /home/keeper/secret')) });
    const answer = await failing.pull();
    expect(answer).toMatchObject({ ok: false, kind: 'unreadable' });
    expect(JSON.stringify(answer)).not.toContain('secret');
  });

  it('reports sharing as what it was', async () => {
    const push = (port: ConstructorParameters<typeof ManualAdapter>[0]['port']) =>
      new ManualAdapter({ read: () => Promise.resolve(null), port }).push(OUTGOING);
    const closed = () => Promise.reject(new DOMException('closed', 'AbortError'));
    expect(await push({ share: () => Promise.resolve() })).toEqual({ ok: true, outcome: 'shared' });
    expect(await push({ copy: () => Promise.resolve() })).toEqual({ ok: true, outcome: 'copied' });
    expect(await push({ share: closed })).toMatchObject({ ok: false, kind: 'cancelled' });
    expect(await push({})).toMatchObject({ ok: false, kind: 'refused' });
  });
});

describe('a made-up assistant', () => {
  it('replays a whole conversation, outages included, and applies nothing itself', async () => {
    const items = JSON.parse(example) as unknown[];
    const assistant = new SyntheticAdapter([{ fails: 'offline' }, { items }, { items }]);
    expect(await assistant.pull()).toMatchObject({ ok: false, kind: 'offline' });
    const first = await assistant.pull();
    expect(await outboxSize()).toBe(0);
    if (!first.ok) throw new Error('the example did not read');
    for (const envelope of first.batch.envelopes) await applyInbound(envelope, { nowMs: NOW });
    const written = await outboxSize();
    // The same batch redelivered, exactly as a retrying relay would.
    const second = await assistant.pull();
    if (!second.ok) throw new Error('the example did not read');
    for (const envelope of second.batch.envelopes) await applyInbound(envelope, { nowMs: NOW + 60_000 });
    expect(await outboxSize()).toBe(written);
    await assistant.push(OUTGOING);
    expect(assistant.received).toEqual([OUTGOING.envelope]);
    expect(await assistant.pull()).toMatchObject({ ok: true, batch: { envelopes: [] } });
  });
});

describe('the relay adapter', () => {
  const KEY = 'k'.repeat(64);
  const ENDPOINT = 'https://relay.example.invalid';
  const answers = (...responses: (Response | Error)[]) => {
    const queue = [...responses];
    return vi.fn<typeof fetch>(() => {
      const next = queue.shift() ?? new Error('unscripted call');
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    });
  };
  const relay = (fetcher: typeof fetch, wait = vi.fn(() => Promise.resolve())) =>
    new CloudflareAdapter({ enabled: true, endpoint: ENDPOINT, key: KEY, fetch: fetcher, wait });

  it.each<[string, Partial<RelayConfig> | undefined]>([
    ['nothing at all', undefined],
    ['no switch', { enabled: undefined }],
    ['a switch that is not a plain yes', { enabled: 'true' as never }],
    ['no key', { key: '' }],
    ['a password for a key', { key: 'hunter2' }],
    ['no way to connect', { fetch: undefined }],
    ['plain http', { endpoint: 'http://relay.example.invalid' }],
    ['a path', { endpoint: 'https://relay.example.invalid/v1' }],
    ['credentials in the address', { endpoint: 'https://user:pass@relay.example.invalid' }],
    ['no address', { endpoint: 'relay' }],
  ])('refuses to exist when given %s', (_what, change) => {
    const config = change === undefined ? undefined : { enabled: true, endpoint: ENDPOINT, key: KEY, fetch: answers(), ...change };
    const build = () => new CloudflareAdapter(config as RelayConfig | undefined);
    expect(build).toThrow(RelayDisabledError);
    try {
      build();
    } catch (error) {
      for (const given of ['hunter2', KEY, 'user:pass', 'relay.example']) expect(String(error)).not.toContain(given);
    }
  });

  it('is imported by nothing in the app, and neither is the Worker', () => {
    const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
      query: '?raw',
      import: 'default',
      eager: true,
    });
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    const mentioning = (words: string) => Object.keys(sources).filter((path) => sources[path].includes(words));
    expect(mentioning("/cloudflare'")).toEqual([]);
    expect(mentioning('CloudflareAdapter')).toEqual(['/src/exchange/cloudflare.ts']);
    expect(mentioning("/worker/")).toEqual([]);
  });

  it('is turned away once, and does not repeat the key to anybody', async () => {
    const fetcher = answers(new Response('{"error":"unauthorized"}', { status: 401 }));
    const answer = await relay(fetcher).pull();
    expect(answer).toMatchObject({ ok: false, kind: 'auth' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(answer)).not.toContain(KEY);
    expect(await outboxSize()).toBe(0);
  });

  it('gives up on a relay that is not there, and the app does not notice', async () => {
    const fetcher = answers(new TypeError(`fetch failed ${ENDPOINT}`), new Response('', { status: 502 }), new TypeError('again'));
    const wait = vi.fn(() => Promise.resolve());
    const answer = await relay(fetcher, wait).pull();
    expect(answer).toEqual({ ok: false, kind: 'offline', message: 'the relay could not be reached' });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[300], [1200]]);
    const calendar = { mirror: null, loaded: true, configured: false, error: null, stale: false };
    expect(await buildProjectionInput({ nowMs: NOW, calendar })).toMatchObject({ evidence: [], commitments: [] });
  });

  it('waits when asked to, briefly, and otherwise leaves it to the owner', async () => {
    const pause = (seconds: string) => new Response('', { status: 429, headers: { 'retry-after': seconds } });
    const patient = answers(pause('2'), new Response('[]'));
    const wait = vi.fn(() => Promise.resolve());
    expect(await relay(patient, wait).pull()).toMatchObject({ ok: true });
    expect(wait.mock.calls).toEqual([[2000], [300]]);
    const busy = answers(pause('3600'));
    expect(await relay(busy).pull()).toMatchObject({ ok: false, kind: 'ratelimit' });
    expect(busy).toHaveBeenCalledTimes(1);
  });

  it('asks for its inbox with the key in a header and nowhere else', async () => {
    const fetcher = answers(new Response(example));
    const answer = await relay(fetcher).pull();
    expect(answer.ok && answer.batch.envelopes).toHaveLength(5);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://relay.example.invalid/v1/inbox');
    expect(init).toMatchObject({
      method: 'GET',
      headers: { authorization: `Bearer ${KEY}` },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  });

  it('hands over the envelope alone, never the words beside it', async () => {
    const fetcher = answers(new Response(null, { status: 202 }));
    expect(await relay(fetcher).push({ ...OUTGOING, text: 'PRIVATE text the owner shared by hand' })).toEqual({ ok: true, outcome: 'accepted' });
    const [, init] = fetcher.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual(OUTGOING.envelope);
  });

  it('does not take an answer that is not an exchange', async () => {
    expect(await relay(answers(new Response('<html>captive portal</html>'))).pull()).toMatchObject({ ok: false, kind: 'unreadable' });
    expect(await relay(answers(new Response('x'.repeat(50_000)))).pull()).toMatchObject({ ok: false, kind: 'unreadable' });
    expect(await relay(answers(new Response('', { status: 413 }))).push(OUTGOING)).toMatchObject({ ok: false, kind: 'refused' });
  });
});
