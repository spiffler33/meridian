/**
 * The relay adapter — built, tested against mocks, and switched off.
 *
 * **Nothing in the app imports this file**, and a test holds that to be so. It
 * could not work if something did: the page's Content-Security-Policy allows
 * connections to two hosts and a relay is neither. Turning it on is a decision
 * with its own checklist, in docs/meridian-2027/CLOUDFLARE.md.
 *
 * It refuses to exist without being told, in full: `enabled: true`, an https
 * origin, a key long enough to be one, and a `fetch` to use. There is no
 * default for any of them, and in particular it never reaches for the global
 * `fetch` — a half-configured relay is one that cannot make a call by accident.
 *
 * The key arrives as an argument and lives in this object. Where it is kept
 * between visits is the caller's decision and there is one right answer, the
 * same as for every other secret here: IndexedDB `meta`, never source, never a
 * bundle, never the journal.
 */

import { failure } from './adapter';
import type { ExchangeAdapter, ExchangeFailure, Outgoing, Pulled, Pushed } from './adapter';
import { BATCH_MAX_CHARS, itemKey, parseBatch } from './envelope';
import type { Envelope } from './envelope';

/** The bytes of a 256-bit key in hex would be 64; anything under half that is a password. */
const MIN_KEY_LENGTH = 32;
const MAX_ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;
/** The longest it will wait because a server asked it to. Past this, it is the owner's turn. */
const MAX_WAIT_MS = 5_000;
const BACKOFF_MS: readonly number[] = [300, 1_200];

export type RelayConfig = {
  /** Must be exactly `true`. */
  enabled: boolean;
  /** The relay's origin and nothing after it: `https://relay.example.invalid`. */
  endpoint: string;
  key: string;
  fetch: typeof fetch;
  /** For tests. Defaults to a timer. */
  wait?: (ms: number) => Promise<void>;
};

/** Thrown only by the constructor. Names what is missing and never what was given. */
export class RelayDisabledError extends Error {
  constructor(reason: string) {
    super(`the relay is switched off: ${reason}`);
    this.name = 'RelayDisabledError';
  }
}

function originOf(endpoint: string): string {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new RelayDisabledError('its address is not one');
  }
  if (url.protocol !== 'https:') throw new RelayDisabledError('its address is not https');
  // An address with credentials, a path or a query in it is an address somebody
  // pasted from somewhere else, and this one is about to be given a key.
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new RelayDisabledError('its address must be an origin and nothing more');
  }
  return url.origin;
}

export class CloudflareAdapter implements ExchangeAdapter {
  readonly name = 'cloudflare';
  readonly proof = 'Contract-tested against mocks. It has never reached a real relay.';
  private readonly origin: string;
  private readonly key: string;
  private readonly fetcher: typeof fetch;
  private readonly wait: (ms: number) => Promise<void>;

  constructor(config: RelayConfig | undefined) {
    if (config?.enabled !== true) throw new RelayDisabledError('nobody has switched it on');
    if (typeof config.fetch !== 'function') throw new RelayDisabledError('it was given no way to connect');
    if (typeof config.key !== 'string' || config.key.length < MIN_KEY_LENGTH) throw new RelayDisabledError('its key is missing or too short');
    this.origin = originOf(config.endpoint);
    this.key = config.key;
    this.fetcher = config.fetch;
    this.wait = config.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async pull(): Promise<Pulled> {
    const answer = await this.call('GET', '/v1/inbox');
    if (!answer.ok) return answer;
    if (answer.text.length > BATCH_MAX_CHARS) return failure('unreadable', 'the relay answered with far more than an exchange');
    // An empty inbox is the ordinary answer, and it is not an unreadable one.
    if (answer.text.trim() === '[]') return { ok: true, batch: { envelopes: [], refused: [], error: null } };
    const batch = parseBatch(answer.text);
    return batch.error === null ? { ok: true, batch } : failure('unreadable', 'the relay answered with something that is not an exchange');
  }

  async push({ envelope }: Outgoing): Promise<Pushed> {
    const answer = await this.call('POST', '/v1/outbox', JSON.stringify(envelope));
    return answer.ok ? { ok: true, outcome: 'accepted' } : answer;
  }

  /** Whether it worked changes nothing here: what is not let go of now expires by itself. */
  async acknowledge(envelope: Envelope): Promise<void> {
    await this.call('DELETE', '/v1/inbox', JSON.stringify({ id: itemKey(envelope), revision: envelope.revision }));
  }

  /**
   * One request, tried at most three times.
   *
   * Again only when trying again could help: nothing answered, the server broke,
   * or it asked for a moment. A refused key is refused on the first try — asking
   * twice more is how a device gets itself locked out.
   */
  private async call(method: 'GET' | 'POST' | 'DELETE', path: string, body?: string): Promise<{ ok: true; text: string } | ExchangeFailure> {
    let last = failure('offline', 'the relay could not be reached');
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      if (attempt > 0) await this.wait(BACKOFF_MS[attempt - 1]);
      let response: Response;
      try {
        response = await this.fetcher(`${this.origin}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${this.key}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          body,
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.ok) return { ok: true, text: await response.text() };
      } catch {
        // Whatever it was, its message may carry the address. Not repeated.
        last = failure('offline', 'the relay could not be reached');
        continue;
      }
      if (response.status === 401 || response.status === 403) return failure('auth', 'the relay did not accept this device\'s key');
      if (response.status === 429) {
        const asked = Number(response.headers.get('retry-after')) * 1000;
        last = failure('ratelimit', 'the relay asked for a pause');
        if (!Number.isFinite(asked) || asked > MAX_WAIT_MS) return last;
        await this.wait(asked);
        continue;
      }
      if (response.status < 500) return failure('refused', `the relay refused this (${response.status})`);
      last = failure('offline', 'the relay is not working at the moment');
    }
    return last;
  }
}
