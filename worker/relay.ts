/**
 * A relay for the assistant exchange — a proof, switched off, never deployed.
 *
 * It answers one question: if the owner ever wants an assistant to be able to
 * leave something for the app to pick up, what is the least that has to sit in
 * between? This is it. Two parties, each with its own key, each able to drop
 * one small checked envelope in one box and read the other. It holds what
 * nobody has collected yet, for days and not longer, and it holds nothing else.
 *
 * It decides nothing. It cannot apply, complete or schedule anything; the inbox
 * on the owner's device does the judging and the owner does the accepting. If
 * this disappeared tomorrow the app would not notice.
 *
 * Plain TypeScript against the Fetch API. No dependency, no framework, and no
 * import from the app except the envelope's own rules — the same file, so the
 * two ends cannot disagree about what an envelope is.
 *
 * Closed by default at every step. Not enabled, or enabled with anything
 * missing: every request is refused before it is read. There is no route that
 * answers without a key, and that includes the ones that do not exist. What it
 * says when it refuses is a word from a short list, never anything it was sent.
 *
 * Configuration names and what switching it on would take:
 * docs/meridian-2027/CLOUDFLARE.md.
 */

import {
  BATCH_MAX_ITEMS,
  INBOUND_TYPES,
  itemKey,
  OUTBOUND_TYPES,
  OWN_ORIGIN,
  parseEnvelope,
} from '../src/exchange/envelope';
import type { Envelope } from '../src/exchange/envelope';

// ============================================================================
// What it needs
// ============================================================================

/** The part of a key-value namespace it uses. Every write names when it is to be forgotten. */
export interface RelayStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options: { expirationTtl: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: { prefix: string; limit: number }): Promise<{ keys: { name: string }[] }>;
}

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export type Env = {
  /** Must be exactly `true`. */
  RELAY_ENABLED?: string;
  /** Secrets, one per party. Never the same one. */
  MERIDIAN_APP_KEY?: string;
  MERIDIAN_ASSISTANT_KEY?: string;
  /** The app's own web origin, exactly. More than one is separated by commas. */
  ALLOWED_ORIGINS?: string;
  /** The one `origin` the assistant may sign its envelopes with. */
  ASSISTANT_ORIGIN?: string;
  /** How long anything is kept, in hours. 72 unless it says otherwise, and never more than a week. */
  RETENTION_HOURS?: string;
  EXCHANGE_STORE?: RelayStore;
  RATE_LIMITER?: RateLimiter;
};

/** Time, passed in so that a test can hold it still. */
export type Clock = { now: () => number; wait: (ms: number) => Promise<void> };

const REAL_CLOCK: Clock = {
  now: () => Date.now(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const MIN_KEY_LENGTH = 32;
/** An envelope is at most 4,000 characters, and a character at most four bytes. */
const MAX_BODY_BYTES = 16_384;
/** An origin, a colon and an id, at their longest. */
const MAX_ITEM_KEY = 161;
/** Waiting to be collected, in each direction. Everything waiting always fits in one answer. */
const MAX_WAITING = BATCH_MAX_ITEMS;
const DEFAULT_RETENTION_HOURS = 72;
const MAX_RETENTION_HOURS = 168;
const SECONDS_PER_HOUR = 3600;
/** The shortest life a key-value entry can be given. */
const MIN_TTL_SECONDS = 60;
const RETRY_AFTER_SECONDS = 60;
const STORE_ATTEMPTS = 3;
const STORE_BACKOFF_MS = 50;

// ============================================================================
// Answers
// ============================================================================

/** Everything it can say when it says no. A closed list, so nothing it was sent can be in there. */
type Refusal =
  | 'disabled'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'method_not_allowed'
  | 'unsupported_media_type'
  | 'too_large'
  | 'unreadable'
  | 'invalid_envelope'
  | 'expired'
  | 'full'
  | 'rate_limited'
  | 'unavailable';

const STATUS: Readonly<Record<Refusal, number>> = {
  disabled: 503,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  unsupported_media_type: 415,
  too_large: 413,
  unreadable: 400,
  invalid_envelope: 422,
  expired: 422,
  full: 429,
  rate_limited: 429,
  unavailable: 503,
};

/** Thrown to leave early. Carries a word and nothing else. */
class Refused extends Error {
  readonly why: Refusal;
  readonly headers: Record<string, string>;

  constructor(why: Refusal, headers: Record<string, string> = {}) {
    super(why);
    this.why = why;
    this.headers = headers;
  }
}

const COMMON_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'content-type': 'application/json',
  'x-content-type-options': 'nosniff',
  vary: 'Origin',
};

function answer(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { ...COMMON_HEADERS, ...headers } });
}

// ============================================================================
// Configuration
// ============================================================================

type Party = 'app' | 'assistant';

type Config = {
  keys: Readonly<Record<Party, string>>;
  /** The `origin` each party signs with. Neither can speak as the other. */
  signs: Readonly<Record<Party, string>>;
  origins: readonly string[];
  retentionSeconds: number;
  store: RelayStore;
  limiter: RateLimiter;
};

/** The whole configuration, or null when any of it is missing. Half a relay is no relay. */
function configOf(env: Env): Config | null {
  if (env.RELAY_ENABLED !== 'true') return null;
  const { MERIDIAN_APP_KEY: app = '', MERIDIAN_ASSISTANT_KEY: assistant = '', EXCHANGE_STORE: store, RATE_LIMITER: limiter } = env;
  if (app.length < MIN_KEY_LENGTH || assistant.length < MIN_KEY_LENGTH || app === assistant) return null;
  if (store === undefined || limiter === undefined) return null;

  const origins = (env.ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter((origin) => origin.length > 0);
  if (origins.length === 0 || !origins.every(isHttpsOrigin)) return null;
  const signer = env.ASSISTANT_ORIGIN ?? '';
  if (signer.length === 0 || signer === OWN_ORIGIN) return null;

  const hours = env.RETENTION_HOURS === undefined ? DEFAULT_RETENTION_HOURS : Number(env.RETENTION_HOURS);
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_RETENTION_HOURS) return null;
  return {
    keys: { app, assistant },
    signs: { app: OWN_ORIGIN, assistant: signer },
    origins,
    retentionSeconds: hours * SECONDS_PER_HOUR,
    store,
    limiter,
  };
}

/** Exactly an origin. A wildcard is not one, and neither is an address with a path. */
function isHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  } catch {
    return false;
  }
}

// ============================================================================
// Who is asking
// ============================================================================

async function digest(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/**
 * Whether two keys are the same, taking as long to say no as to say yes.
 *
 * Both are hashed first, so the comparison is always over thirty-two bytes and
 * neither the length of the real key nor how much of it a guess got right shows
 * in the time it takes.
 */
async function sameKey(given: string, known: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(given), digest(known)]);
  let difference = 0;
  for (let at = 0; at < a.length; at += 1) difference |= a[at] ^ b[at];
  return difference === 0;
}

const BEARER = 'Bearer ';

/** Which party holds this key. Both are always tried, for the same reason. */
async function partyOf(request: Request, config: Config): Promise<Party | null> {
  const header = request.headers.get('authorization') ?? '';
  const given = header.startsWith(BEARER) ? header.slice(BEARER.length) : '';
  const [isApp, isAssistant] = await Promise.all([
    sameKey(given, config.keys.app),
    sameKey(given, config.keys.assistant),
  ]);
  if (isApp) return 'app';
  return isAssistant ? 'assistant' : null;
}

async function limited(config: Config, key: string): Promise<void> {
  const { success } = await config.limiter.limit({ key });
  if (!success) throw new Refused('rate_limited', { 'retry-after': String(RETRY_AFTER_SECONDS) });
}

// ============================================================================
// The two boxes
// ============================================================================

/** `inbox` is what the assistant leaves for the app; `outbox` is the other way. */
type Box = 'inbox' | 'outbox';

const BOXES: Readonly<Record<string, Box>> = { '/v1/inbox': 'inbox', '/v1/outbox': 'outbox' };
const WRITER: Readonly<Record<Box, Party>> = { inbox: 'assistant', outbox: 'app' };
const TYPES: Readonly<Record<Box, readonly string[]>> = { inbox: INBOUND_TYPES, outbox: OUTBOUND_TYPES };

/** What a party may do to a box: leave something in one, collect from the other. */
function mayUse(party: Party, box: Box, method: string): boolean {
  return method === 'POST' ? WRITER[box] === party : WRITER[box] !== party;
}

/*
 * Two entries per item, so that forgetting the words does not mean forgetting
 * that they were seen:
 *
 *   <box>/item/<origin>:<originId>  the envelope, until it is collected
 *   <box>/seen/<origin>:<originId>  the highest revision accepted, and nothing else
 */
const itemEntry = (box: Box, id: string): string => `${box}/item/${id}`;
const seenEntry = (box: Box, id: string): string => `${box}/seen/${id}`;

/** A storage call, tried a few times and then given up on. Why it failed is nobody's business but the operator's. */
async function steady<T>(clock: Clock, work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch {
      if (attempt >= STORE_ATTEMPTS) throw new Refused('unavailable', { 'retry-after': String(RETRY_AFTER_SECONDS) });
      await clock.wait(STORE_BACKOFF_MS * attempt);
    }
  }
}

/** The body as text, never holding more of it than an envelope could need, whatever it claimed its length was. */
async function bodyOf(request: Request): Promise<string> {
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new Refused('unsupported_media_type');
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) throw new Refused('too_large');
  if (request.body === null) throw new Refused('unreadable');

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Refused('too_large');
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    throw error instanceof Refused ? error : new Refused('unreadable');
  }
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Refused('unreadable');
  }
}

/** Seconds this may be kept: the retention, or its own expiry if that comes first. */
function lifeOf(envelope: Envelope, config: Config, nowMs: number): number {
  if (envelope.expiresAt === null) return config.retentionSeconds;
  const left = Math.floor((Date.parse(envelope.expiresAt) - nowMs) / 1000);
  if (left <= 0) throw new Refused('expired');
  return Math.max(MIN_TTL_SECONDS, Math.min(config.retentionSeconds, left));
}

/**
 * Leave one envelope.
 *
 * A repeat is answered `duplicate`, and an older version `stale`, both as
 * success. The sender did nothing wrong by asking twice, and an error would
 * only make it ask again.
 */
async function leave(request: Request, box: Box, party: Party, config: Config, clock: Clock): Promise<Response> {
  const parsed = parseEnvelope(jsonOf(await bodyOf(request)));
  if (!parsed.ok) throw new Refused('invalid_envelope');
  const { envelope } = parsed;
  // A key speaks for one signature. This is what stops an assistant's key from
  // being used to put words in the owner's mouth.
  if (envelope.origin !== config.signs[party]) throw new Refused('forbidden');
  if (!TYPES[box].includes(envelope.type)) throw new Refused('invalid_envelope');

  const { store } = config;
  const life = lifeOf(envelope, config, clock.now());
  const id = itemKey(envelope);
  const seen = await steady(clock, () => store.get(seenEntry(box, id)));
  if (seen !== null && envelope.revision <= Number(seen)) {
    return answer(200, { status: envelope.revision === Number(seen) ? 'duplicate' : 'stale' });
  }

  // A later version of something still waiting takes its place, so it needs no
  // room. Anything else does.
  const waiting = await steady(clock, () => store.list({ prefix: itemEntry(box, ''), limit: MAX_WAITING }));
  const replaces = waiting.keys.some((key) => key.name === itemEntry(box, id));
  if (!replaces && waiting.keys.length >= MAX_WAITING) throw new Refused('full', { 'retry-after': String(RETRY_AFTER_SECONDS) });

  // The item first. If the mark is never made, a retry stores the same thing
  // again; the other way round, a retry would be told it had already arrived.
  await steady(clock, () => store.put(itemEntry(box, id), JSON.stringify(envelope), { expirationTtl: life }));
  await steady(clock, () => store.put(seenEntry(box, id), String(envelope.revision), { expirationTtl: config.retentionSeconds }));
  return answer(202, { status: 'accepted' });
}

/** What an entry holds, or null: it expired between the listing and the read, or this never wrote it. */
function storedEnvelope(text: string | null): Envelope | null {
  try {
    const parsed = parseEnvelope(JSON.parse(text ?? 'null'));
    return parsed.ok ? parsed.envelope : null;
  } catch {
    return null;
  }
}

/** Everything waiting, oldest first. Reading takes nothing away: an answer can be lost on the way. */
async function collect(box: Box, config: Config, clock: Clock): Promise<Response> {
  const { store } = config;
  const { keys } = await steady(clock, () => store.list({ prefix: itemEntry(box, ''), limit: MAX_WAITING }));
  const stored = await Promise.all(keys.map(({ name }) => steady(clock, () => store.get(name))));
  const envelopes = stored.flatMap((text) => {
    const envelope = storedEnvelope(text);
    return envelope === null ? [] : [envelope];
  });
  envelopes.sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || (itemKey(a) < itemKey(b) ? -1 : 1));
  return answer(200, envelopes);
}

/** The reader has it. The words go now rather than when they would have expired; the revision stays. */
async function discard(request: Request, box: Box, config: Config, clock: Clock): Promise<Response> {
  const receipt = jsonOf(await bodyOf(request));
  const { id, revision } = (typeof receipt === 'object' && receipt !== null ? receipt : {}) as Record<string, unknown>;
  if (typeof id !== 'string' || id.length > MAX_ITEM_KEY || typeof revision !== 'number') throw new Refused('unreadable');
  const { store } = config;
  const envelope = storedEnvelope(await steady(clock, () => store.get(itemEntry(box, id))));
  // A later version may have taken its place while the reader was reading.
  if (envelope !== null && envelope.revision <= revision) await steady(clock, () => store.delete(itemEntry(box, id)));
  return answer(204, null);
}

// ============================================================================
// The door
// ============================================================================

const METHODS = 'GET, POST, DELETE';

function corsFor(origin: string): Record<string, string> {
  return { 'access-control-allow-origin': origin };
}

/**
 * A browser asks this before it will send a key, so it cannot carry one. It is
 * the one thing answered without, it is answered only to an allowed page, and
 * it says nothing but which methods exist.
 */
function preflight(origin: string): Response {
  return answer(204, null, {
    ...corsFor(origin),
    'access-control-allow-methods': METHODS,
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '600',
  });
}

async function admit(request: Request, config: Config, clock: Clock, origin: string | null): Promise<Response> {
  const party = await partyOf(request, config);
  if (party === null) {
    // Guessing is rationed separately, so that it cannot use up either party's own share.
    await limited(config, 'refused');
    throw new Refused('unauthorized', { 'www-authenticate': 'Bearer' });
  }
  // The app lives in a browser and always says which page it is. A request with
  // the app's key and no page behind it is that key somewhere it should not be.
  if (party === 'app' && origin === null) throw new Refused('forbidden');
  await limited(config, party);

  const url = new URL(request.url);
  const box = Object.hasOwn(BOXES, url.pathname) ? BOXES[url.pathname] : null;
  if (box === null || url.search.length > 0) throw new Refused('not_found');
  const { method } = request;
  if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') throw new Refused('method_not_allowed', { allow: METHODS });
  if (!mayUse(party, box, method)) throw new Refused('forbidden');

  if (method === 'POST') return leave(request, box, party, config, clock);
  if (method === 'DELETE') return discard(request, box, config, clock);
  return collect(box, config, clock);
}

/** One request, start to finish. Never throws, and never says why beyond a word from the list. */
export async function handle(request: Request, env: Env, clock: Clock = REAL_CLOCK): Promise<Response> {
  const config = configOf(env);
  if (config === null) return answer(STATUS.disabled, { error: 'disabled' });

  const origin = request.headers.get('origin');
  // Not on the list: refused before the key is looked at, and with no header
  // that would let the page read the refusal.
  if (origin !== null && !config.origins.includes(origin)) return answer(STATUS.forbidden, { error: 'forbidden' });
  const cors = origin === null ? {} : corsFor(origin);
  if (request.method === 'OPTIONS' && origin !== null) return preflight(origin);

  try {
    const response = await admit(request, config, clock, origin);
    for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
    return response;
  } catch (error) {
    const refused = error instanceof Refused ? error : new Refused('unavailable');
    return answer(STATUS[refused.why], { error: refused.why }, { ...cors, ...refused.headers });
  }
}
