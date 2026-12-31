// @vitest-environment node
/**
 * The relay, exercised as a function: a request in, an answer out, and a map
 * standing in for storage.
 *
 * No Worker has been deployed and no network is involved. These hold the shape
 * of the thing: that it is shut unless every part of it is set, that no request
 * gets past the door without a key, that a key opens one box and not the other,
 * and that nothing it was ever sent comes back out of its refusals.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import entry from './index';
import { handle } from './relay';
import type { Clock, Env, RelayStore } from './relay';

const APP_KEY = 'app-key-for-tests-only-0123456789abcdef';
const ASSISTANT_KEY = 'assistant-key-for-tests-only-0123456789';
const PAGE = 'https://app.example.invalid';
const RELAY = 'https://relay.example.invalid';
const NOW = Date.parse('2027-02-01T00:00:00.000Z');
const HOUR = 3_600_000;

let nowMs = NOW;
const clock: Clock = { now: () => nowMs, wait: vi.fn(() => Promise.resolve()) };

/** Storage that forgets when it was told to, and remembers how long it was told. */
class MemoryStore implements RelayStore {
  readonly entries = new Map<string, { value: string; until: number; ttl: number }>();
  failures = 0;
  calls = 0;

  private touch(): void {
    this.calls += 1;
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error('storage: secret-internal-detail');
    }
    for (const [key, entry_] of this.entries) if (entry_.until <= nowMs) this.entries.delete(key);
  }

  async get(key: string): Promise<string | null> {
    this.touch();
    return this.entries.get(key)?.value ?? null;
  }

  async put(key: string, value: string, { expirationTtl }: { expirationTtl: number }): Promise<void> {
    this.touch();
    this.entries.set(key, { value, until: nowMs + expirationTtl * 1000, ttl: expirationTtl });
  }

  async delete(key: string): Promise<void> {
    this.touch();
    this.entries.delete(key);
  }

  async list({ prefix, limit }: { prefix: string; limit: number }): Promise<{ keys: { name: string }[] }> {
    this.touch();
    return { keys: [...this.entries.keys()].filter((key) => key.startsWith(prefix)).sort().slice(0, limit).map((name) => ({ name })) };
  }
}

let store: MemoryStore;
let limits: Map<string, number>;

const env = (extra: Partial<Env> = {}): Env => ({
  RELAY_ENABLED: 'true',
  MERIDIAN_APP_KEY: APP_KEY,
  MERIDIAN_ASSISTANT_KEY: ASSISTANT_KEY,
  ALLOWED_ORIGINS: PAGE,
  ASSISTANT_ORIGIN: 'demo-assistant',
  EXCHANGE_STORE: store,
  RATE_LIMITER: {
    limit: async ({ key }) => {
      const left = limits.get(key) ?? 1000;
      limits.set(key, left - 1);
      return { success: left > 0 };
    },
  },
  ...extra,
});

const envelope = (extra: Record<string, unknown> = {}) => ({
  format: 'meridian.exchange',
  version: 1,
  origin: 'demo-assistant',
  originId: 'item-7',
  revision: 1,
  type: 'deadline',
  occurredAt: '2027-02-01T00:00:00Z',
  zone: 'Pacific/Auckland',
  payload: { title: 'Return the borrowed oar', dueAt: '2027-02-04T17:00:00+13:00' },
  ...extra,
});
const summary = (extra: Record<string, unknown> = {}) =>
  envelope({ origin: 'meridian', originId: 'request:1', type: 'request', payload: { question: 'Is the ferry running?' }, ...extra });

type Ask = { as?: 'app' | 'assistant' | string | null; from?: string | null; body?: unknown; type?: string; headers?: Record<string, string> };

async function ask(method: string, path: string, { as = null, from, body, type = 'application/json', headers = {} }: Ask = {}, using = env()) {
  const key = as === 'app' ? APP_KEY : as === 'assistant' ? ASSISTANT_KEY : as;
  // A browser names the page it is on. A server does not.
  const page = from === undefined ? (as === 'app' ? PAGE : null) : from;
  const request = new Request(`${RELAY}${path}`, {
    method,
    headers: {
      ...(key === null ? {} : { authorization: `Bearer ${key}` }),
      ...(page === null ? {} : { origin: page }),
      ...(body === undefined ? {} : { 'content-type': type }),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const response = await handle(request, using, clock);
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, json: text.length > 0 ? (JSON.parse(text) as unknown) : null };
}

const leave = (body: unknown = envelope()) => ask('POST', '/v1/inbox', { as: 'assistant', body });
const collect = () => ask('GET', '/v1/inbox', { as: 'app' });

beforeEach(() => {
  nowMs = NOW;
  store = new MemoryStore();
  limits = new Map();
  vi.mocked(clock.wait).mockClear();
});

// -----------------------------------------------------------------------------

describe('switched off', () => {
  it.each<[string, Partial<Env>]>([
    ['not enabled', { RELAY_ENABLED: undefined }],
    ['enabled almost', { RELAY_ENABLED: 'TRUE' }],
    ['no app key', { MERIDIAN_APP_KEY: undefined }],
    ['a short key', { MERIDIAN_ASSISTANT_KEY: 'hunter2' }],
    ['one key for both', { MERIDIAN_ASSISTANT_KEY: APP_KEY }],
    ['no allowed page', { ALLOWED_ORIGINS: '' }],
    ['every page allowed', { ALLOWED_ORIGINS: '*' }],
    ['a page over http', { ALLOWED_ORIGINS: 'http://app.example.invalid' }],
    ['a page with a path', { ALLOWED_ORIGINS: `${PAGE}/` }],
    ['no signature for the assistant', { ASSISTANT_ORIGIN: undefined }],
    ['an assistant signing as the app', { ASSISTANT_ORIGIN: 'meridian' }],
    ['nowhere to keep anything', { EXCHANGE_STORE: undefined }],
    ['no way to say slow down', { RATE_LIMITER: undefined }],
    ['kept for ever', { RETENTION_HOURS: '100000' }],
    ['kept for a word', { RETENTION_HOURS: 'forever' }],
  ])('answers nobody when %s', async (_what, missing) => {
    for (const as of ['app', 'assistant'] as const) {
      const answer = await ask('GET', as === 'app' ? '/v1/inbox' : '/v1/outbox', { as }, env(missing));
      expect([answer.status, answer.json]).toEqual([503, { error: 'disabled' }]);
    }
    expect(store.calls).toBe(0);
  });

  it('is off as it stands, with no configuration at all', async () => {
    const response = await entry.fetch(new Request(`${RELAY}/v1/inbox`), {});
    expect(response.status).toBe(503);
  });
});

describe('at the door', () => {
  it('opens nothing without a key, and does not say what exists', async () => {
    for (const path of ['/v1/inbox', '/v1/outbox', '/', '/health', '/v1/inbox/', '/admin']) {
      for (const method of ['GET', 'POST', 'DELETE', 'PUT', 'HEAD']) {
        for (const as of [null, 'x', `${APP_KEY}x`, APP_KEY.slice(0, -1), '']) {
          const { status } = await ask(method, path, { as, body: method === 'GET' || method === 'HEAD' ? undefined : '{}' });
          expect([method, path, status]).toEqual([method, path, 401]);
        }
      }
    }
    expect(store.calls).toBe(0);
  });

  it('takes the key as a bearer key or not at all', async () => {
    for (const authorization of [APP_KEY, `Basic ${APP_KEY}`, `bearer ${APP_KEY}`]) {
      expect((await ask('GET', '/v1/inbox', { from: PAGE, headers: { authorization } })).status).toBe(401);
    }
    expect((await ask('GET', `/v1/inbox?key=${APP_KEY}`, { from: PAGE })).status).toBe(401);
  });

  it('gives each key one box to fill and one to empty', async () => {
    const allowed = async (as: 'app' | 'assistant', method: string, path: string, body?: unknown) => (await ask(method, path, { as, body })).status;
    expect(await allowed('assistant', 'POST', '/v1/inbox', envelope())).toBe(202);
    expect(await allowed('app', 'GET', '/v1/inbox')).toBe(200);
    expect(await allowed('app', 'POST', '/v1/outbox', summary())).toBe(202);
    expect(await allowed('assistant', 'GET', '/v1/outbox')).toBe(200);
    expect(await allowed('app', 'POST', '/v1/inbox', envelope())).toBe(403);
    expect(await allowed('assistant', 'GET', '/v1/inbox')).toBe(403);
    expect(await allowed('assistant', 'POST', '/v1/outbox', summary())).toBe(403);
    expect(await allowed('app', 'GET', '/v1/outbox')).toBe(403);
    expect(await allowed('assistant', 'DELETE', '/v1/inbox', { id: 'demo-assistant:item-7', revision: 1 })).toBe(403);
  });

  it('answers the app only from its own page', async () => {
    expect((await ask('GET', '/v1/inbox', { as: 'app' })).headers.get('access-control-allow-origin')).toBe(PAGE);
    for (const from of [null, 'https://evil.example.invalid', `${PAGE}.evil.invalid`, 'http://app.example.invalid', 'null']) {
      const answer = await ask('GET', '/v1/inbox', { as: 'app', from });
      expect([from, answer.status]).toEqual([from, 403]);
      expect(answer.headers.get('access-control-allow-origin')).toBeNull();
    }
    // The assistant is a server. With somebody's page behind it, it is not.
    expect((await ask('GET', '/v1/outbox', { as: 'assistant', from: 'https://evil.example.invalid' })).status).toBe(403);
  });

  it('answers a preflight to an allowed page, and with nothing but methods', async () => {
    const yes = await ask('OPTIONS', '/v1/inbox', { from: PAGE });
    expect([yes.status, yes.text]).toEqual([204, '']);
    expect(yes.headers.get('access-control-allow-origin')).toBe(PAGE);
    const no = await ask('OPTIONS', '/v1/inbox', { from: 'https://evil.example.invalid' });
    expect([no.status, no.headers.get('access-control-allow-methods')]).toEqual([403, null]);
    expect((await ask('OPTIONS', '/v1/inbox')).status).toBe(401);
    expect(store.calls).toBe(0);
  });

  it('says slow down, to guessers and to the two it knows, separately', async () => {
    limits.set('refused', 1);
    expect((await ask('GET', '/v1/inbox', { as: 'guess' })).status).toBe(401);
    const answer = await ask('GET', '/v1/inbox', { as: 'guess' });
    expect([answer.status, answer.json, answer.headers.get('retry-after')]).toEqual([429, { error: 'rate_limited' }, '60']);
    expect((await collect()).status).toBe(200);
    limits.set('assistant', 0);
    expect((await leave()).status).toBe(429);
    expect((await collect()).status).toBe(200);
  });

  it('knows its two routes and three methods, once it knows who is asking', async () => {
    expect((await ask('GET', '/v1/everything', { as: 'app' })).status).toBe(404);
    expect((await ask('GET', '/v1/inbox?limit=9', { as: 'app' })).status).toBe(404);
    expect((await ask('GET', '/constructor', { as: 'app' })).status).toBe(404);
    const put = await ask('PUT', '/v1/inbox', { as: 'assistant', body: envelope() });
    expect([put.status, put.headers.get('allow')]).toEqual([405, 'GET, POST, DELETE']);
  });
});

describe('leaving something', () => {
  it('takes one small checked envelope and nothing else', async () => {
    const status = async (body: unknown, extra: Ask = {}) => (await ask('POST', '/v1/inbox', { as: 'assistant', body, ...extra })).status;
    expect(await status(envelope(), { type: 'text/plain' })).toBe(415);
    expect(await status(envelope(), { type: 'application/json; charset=utf-8' })).toBe(202);
    expect(await status('{ not json')).toBe(400);
    expect(await status('x'.repeat(20_000))).toBe(413);
    expect(await status({ hello: 1 })).toBe(422);
    expect(await status([envelope()])).toBe(422);
    expect(await status(envelope({ payload: { ...envelope().payload, body: 'Dear keeper' } }))).toBe(422);
    expect(await status(envelope({ originId: 'late', expiresAt: '2027-01-31T00:00:00Z' }))).toBe(422);
    expect(store.entries.size).toBe(2);
  });

  it('stops reading at the limit, whatever length it was promised', async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(4096).fill(120));
      },
    });
    const request = new Request(`${RELAY}/v1/inbox`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ASSISTANT_KEY}`, 'content-type': 'application/json' },
      body,
      duplex: 'half',
    } as RequestInit);
    expect((await handle(request, env(), clock)).status).toBe(413);
    expect(pulled).toBeLessThan(10);
  });

  it('lets a key speak only as itself', async () => {
    expect((await leave(envelope({ origin: 'meridian' }))).status).toBe(403);
    expect((await leave(envelope({ origin: 'other-assistant' }))).status).toBe(403);
    expect((await leave(summary({ origin: 'demo-assistant' }))).status).toBe(422);
    expect((await ask('POST', '/v1/outbox', { as: 'app', body: envelope({ origin: 'meridian' }) })).status).toBe(422);
    expect(store.entries.size).toBe(0);
  });

  it('keeps one version of an item, the latest, however often it is told', async () => {
    const statuses = [];
    for (const revision of [2, 2, 1, 3]) statuses.push((await leave(envelope({ revision }))).json);
    expect(statuses).toEqual([{ status: 'accepted' }, { status: 'duplicate' }, { status: 'stale' }, { status: 'accepted' }]);
    const { json } = await collect();
    expect(json).toMatchObject([{ originId: 'item-7', revision: 3 }]);
  });

  it('holds a few and then says so, without turning away news of one it has', async () => {
    for (let at = 0; at < 20; at += 1) expect((await leave(envelope({ originId: `item-${at}` }))).status).toBe(202);
    const full = await leave(envelope({ originId: 'one-more' }));
    expect([full.status, full.json]).toEqual([429, { error: 'full' }]);
    expect((await leave(envelope({ originId: 'item-3', revision: 2 }))).status).toBe(202);
    expect((await collect()).json).toHaveLength(20);
  });
});

describe('collecting', () => {
  it('hands over what is waiting, oldest first, and still has it if the answer is lost', async () => {
    await leave(envelope({ originId: 'second', occurredAt: '2027-02-01T00:00:02Z' }));
    await leave(envelope({ originId: 'first', occurredAt: '2027-02-01T00:00:01Z' }));
    const ids = async () => ((await collect()).json as { originId: string }[]).map((item) => item.originId);
    expect(await ids()).toEqual(['first', 'second']);
    expect(await ids()).toEqual(['first', 'second']);
    expect((await ask('GET', '/v1/outbox', { as: 'assistant' })).json).toEqual([]);
  });

  it('forgets the words once they are collected, and remembers only the number', async () => {
    await leave();
    const done = await ask('DELETE', '/v1/inbox', { as: 'app', body: { id: 'demo-assistant:item-7', revision: 1 } });
    expect(done.status).toBe(204);
    expect((await collect()).json).toEqual([]);
    expect([...store.entries].map(([key, entry_]) => [key, entry_.value])).toEqual([['inbox/seen/demo-assistant:item-7', '1']]);
    // Resent after it was dealt with: known, and not delivered twice.
    expect((await leave()).json).toEqual({ status: 'duplicate' });
    expect((await collect()).json).toEqual([]);
  });

  it('does not throw away a newer version than the one that was read', async () => {
    await leave(envelope({ revision: 2 }));
    await ask('DELETE', '/v1/inbox', { as: 'app', body: { id: 'demo-assistant:item-7', revision: 1 } });
    expect((await collect()).json).toHaveLength(1);
    expect((await ask('DELETE', '/v1/inbox', { as: 'app', body: { id: 7 } })).status).toBe(400);
    expect((await ask('DELETE', '/v1/inbox', { as: 'app', body: { id: 'x'.repeat(500), revision: 1 } })).status).toBe(400);
  });

  it('keeps nothing longer than it said it would', async () => {
    await leave(envelope({ originId: 'plain' }));
    await leave(envelope({ originId: 'brief', expiresAt: '2027-02-01T02:00:00Z' }));
    await leave(envelope({ originId: 'long', expiresAt: '2028-01-01T00:00:00Z' }));
    const ttl = (id: string) => store.entries.get(`inbox/item/demo-assistant:${id}`)?.ttl;
    expect([ttl('plain'), ttl('brief'), ttl('long')]).toEqual([72 * 3600, 2 * 3600, 72 * 3600]);
    // Not one entry of any kind is written without a time to be forgotten.
    expect([...store.entries.values()].every((entry_) => entry_.ttl > 0 && entry_.ttl <= 168 * 3600)).toBe(true);
    nowMs = NOW + 3 * HOUR;
    expect((await collect()).json).toHaveLength(2);
    nowMs = NOW + 73 * HOUR;
    expect((await collect()).json).toEqual([]);
    expect(store.entries.size).toBe(0);
  });

  it('skips an entry it did not write', async () => {
    await leave();
    await store.put('inbox/item/zz', 'not an envelope', { expirationTtl: 3600 });
    expect((await collect()).json).toHaveLength(1);
  });
});

describe('when it goes wrong', () => {
  it('tries storage three times and then gives up plainly', async () => {
    store.failures = 2;
    expect((await collect()).status).toBe(200);
    expect(vi.mocked(clock.wait).mock.calls).toEqual([[50], [100]]);
    store.calls = 0;
    store.failures = 100;
    const answer = await collect();
    expect([answer.status, answer.json, store.calls]).toEqual([503, { error: 'unavailable' }, 3]);
  });

  it('is shut, not open, when the limiter is what broke', async () => {
    const broken = env({ RATE_LIMITER: { limit: () => Promise.reject(new Error('secret-internal-detail')) } });
    const answer = await ask('GET', '/v1/inbox', { as: 'app' }, broken);
    expect([answer.status, answer.json]).toEqual([503, { error: 'unavailable' }]);
  });

  it('puts nothing it was sent, or knows, into a refusal', async () => {
    const planted = envelope({ originId: 'PLANTED-id', note: 'PLANTED-note', payload: { title: 'PLANTED-title', dueAt: 'PLANTED' } });
    store.failures = 0;
    const answers = [
      await ask('POST', '/v1/inbox', { as: 'assistant', body: planted, headers: { 'x-planted': 'PLANTED-header' } }),
      await ask('POST', '/v1/inbox', { as: 'PLANTED-key-guess', body: planted }),
      await ask('POST', '/v1/inbox', { as: 'assistant', body: '{"PLANTED": ' }),
      await ask('GET', '/v1/PLANTED', { as: 'app' }),
      await ask('GET', '/v1/inbox', { as: 'app', from: 'https://planted.example.invalid' }),
      (store.failures = 9, await collect()),
    ];
    for (const { status, text, headers } of answers) {
      expect(status).toBeGreaterThanOrEqual(400);
      const everything = `${text} ${[...headers].map(([name, value]) => `${name}: ${value}`).join(' ')}`.toLowerCase();
      for (const secret of ['planted', 'secret-internal', APP_KEY, ASSISTANT_KEY]) expect(everything).not.toContain(secret.toLowerCase());
      expect(Object.keys(JSON.parse(text) as object)).toEqual(['error']);
      expect(headers.get('cache-control')).toBe('no-store');
    }
  });
});
