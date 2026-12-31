// @vitest-environment node
/**
 * Both halves of the relay contract, in one process.
 *
 * The app's adapter on one side, the Worker's handler on the other, and a
 * function call where the network would be. It shows that the two agree about
 * routes, headers, envelopes and refusals. It is NOT a round trip: nothing has
 * been deployed, no request has left this machine, and no real assistant was at
 * the other end.
 */

import { describe, expect, it, vi } from 'vitest';

import example from '../../docs/meridian-2027/examples/exchange.example.json?raw';
import { handle } from '../../worker/relay';
import type { Env } from '../../worker/relay';
import { CloudflareAdapter } from './cloudflare';
import { buildRequest } from './handoff';
import { classifyInbox } from './inbox';

const APP_KEY = 'app-key-for-tests-only-0123456789abcdef';
const ASSISTANT_KEY = 'assistant-key-for-tests-only-0123456789';
const PAGE = 'https://app.example.invalid';
const RELAY = 'https://relay.example.invalid';
const NOW = Date.parse('2027-02-02T00:00:00.000Z');

function relay(extra: Partial<Env> = {}) {
  const entries = new Map<string, string>();
  const env: Env = {
    RELAY_ENABLED: 'true',
    MERIDIAN_APP_KEY: APP_KEY,
    MERIDIAN_ASSISTANT_KEY: ASSISTANT_KEY,
    ALLOWED_ORIGINS: PAGE,
    ASSISTANT_ORIGIN: 'demo-assistant',
    EXCHANGE_STORE: {
      get: async (key) => entries.get(key) ?? null,
      put: async (key, value) => void entries.set(key, value),
      delete: async (key) => void entries.delete(key),
      list: async ({ prefix, limit }) => ({ keys: [...entries.keys()].filter((key) => key.startsWith(prefix)).slice(0, limit).map((name) => ({ name })) }),
    },
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    ...extra,
  };
  const clock = { now: () => NOW, wait: () => Promise.resolve() };
  /** What a browser does on the way out: names its page. */
  const asPage: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('origin', PAGE);
    return handle(new Request(input as string, { method: init?.method, headers, body: init?.body }), env, clock);
  };
  const assistant = (method: string, path: string, body?: unknown) =>
    handle(
      new Request(`${RELAY}${path}`, {
        method,
        headers: { authorization: `Bearer ${ASSISTANT_KEY}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env,
      clock
    );
  return { asPage, assistant };
}

const adapterOver = (fetcher: typeof fetch, key = APP_KEY) =>
  new CloudflareAdapter({ enabled: true, endpoint: RELAY, key, fetch: fetcher, wait: () => Promise.resolve() });

describe('the adapter and the relay, talking to each other', () => {
  it('carries the documented example in, and lets go of it when told', async () => {
    const { asPage, assistant } = relay();
    const items = JSON.parse(example) as unknown[];
    for (const item of [...items, ...items]) expect((await assistant('POST', '/v1/inbox', item)).ok).toBe(true);

    const adapter = adapterOver(asPage);
    const answer = await adapter.pull();
    if (!answer.ok) throw new Error(answer.message);
    expect(answer.batch.refused).toEqual([]);
    expect(answer.batch.envelopes).toHaveLength(items.length);
    const verdicts = classifyInbox({ receipts: [], batch: answer.batch.envelopes, nowMs: NOW }).map((item) => item.verdict);
    expect(verdicts.sort()).toEqual(['cancelled', 'new', 'new', 'new', 'new']);

    for (const envelope of answer.batch.envelopes) await adapter.acknowledge(envelope);
    expect(await adapter.pull()).toMatchObject({ ok: true, batch: { envelopes: [] } });
  });

  it('carries a question out, as an envelope and no words beside it', async () => {
    const { asPage, assistant } = relay();
    const outgoing = buildRequest({ id: 'demo-1', question: 'Is the ferry running?', nowMs: NOW, timeZone: 'Pacific/Auckland' });
    expect(await adapterOver(asPage).push(outgoing)).toEqual({ ok: true, outcome: 'accepted' });
    const waiting = await assistant('GET', '/v1/outbox');
    expect(await waiting.json()).toEqual([outgoing.envelope]);
  });

  it('understands being refused, and a relay that is switched off', async () => {
    const wrongKey = vi.fn(relay().asPage);
    expect(await adapterOver(wrongKey, 'not-the-key-but-quite-long-enough-0000').pull()).toMatchObject({ ok: false, kind: 'auth' });
    expect(wrongKey).toHaveBeenCalledTimes(1);
    expect(await adapterOver(relay({ RELAY_ENABLED: 'false' }).asPage).pull()).toMatchObject({ ok: false, kind: 'offline' });
  });
});
