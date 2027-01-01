/**
 * The note reader: a small service of the owner's own that has one saved note
 * read by OpenAI and hands back what it says. Written and tested here, and
 * never deployed.
 *
 * Not to be confused with `relay.ts`, which is a proof for the assistant
 * exchange. They share no key, no store, no route and no code, and either can
 * be thrown away without the other noticing.
 *
 *     the app  ──  the note, goals by name  ──▶  this  ──  the same, less its id  ──▶  OpenAI
 *              ◀──  a reading, checked  ───────        ◀──  a reading, promised  ────
 *
 * It exists so that the key that spends money is never in a browser. The app
 * holds a key to this service and to nothing else, and this service holds the
 * other one as a secret.
 *
 * Closed by default. Not enabled, or enabled with anything missing, it refuses
 * every request before reading it, and that includes the name of a model: there
 * is none written here to fall back on. It keeps nothing, writes nothing to any
 * log, asks OpenAI once for one request and never again for the same one, and
 * when it refuses it says one word from a short list (`src/interpret/wire.ts`).
 *
 * What comes back from OpenAI is checked as if nothing had been promised about
 * it: the exact shape that was asked for, and then the app's own validator. A
 * refusal, an answer cut short or anything off the schema is `no_reading`, and
 * never part of a reading. A statement in the right shape that cannot be true,
 * such as a day that has not come said to be done, is passed on as it is. The
 * app refuses it with the same validator, and can tell the owner that it did.
 *
 * Switching it on: docs/meridian-2027/INTERPRETATION.md.
 */

import { acceptRequest } from '../src/interpret/accept';
import type { InterpretationRequest } from '../src/interpret/contract';
import { fits } from '../src/interpret/fits';
import { INSTRUCTIONS, materialFor } from '../src/interpret/instructions';
import { readingSchema } from '../src/interpret/schema';
import { validateReply } from '../src/interpret/validate';
import { INTERPRETATIONS_PATH, MAX_REPLY_CHARS, MAX_REQUEST_BYTES, REFUSALS } from '../src/interpret/wire';
import type { WireRefusal } from '../src/interpret/wire';

// ============================================================================
// What it needs
// ============================================================================

export type NoteReaderEnv = {
  /** Must be exactly `true`. */
  NOTE_READER_ENABLED?: string;
  /** Secret. The app's key to this service: at least 32 characters, made for this and used nowhere else. */
  NOTE_READER_KEY?: string;
  /** Secret. What pays for a reading. It never leaves here but to OpenAI. */
  OPENAI_API_KEY?: string;
  /** Which model reads. Required: there is no default and no list of others to try. */
  OPENAI_MODEL?: string;
  /** The app's own web origin, exactly, and only one. */
  APP_ORIGIN?: string;
  NOTE_READER_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
};

type Config = { key: string; openaiKey: string; model: string; origin: string; limiter: NonNullable<NoteReaderEnv['NOTE_READER_LIMITER']> };

const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses';
const MIN_KEY_LENGTH = 32;
/** Less than the app waits for this, so that it is this that gives up and says so. */
const OPENAI_TIMEOUT_MS = 25_000;
/** Room for a full reading, and for a model that thinks before it writes. */
const MAX_OUTPUT_TOKENS = 8_000;
const RETRY_AFTER_SECONDS = '60';

// ============================================================================
// Answers
// ============================================================================

/** Thrown to leave early. Carries a word and nothing else. */
class Refused extends Error {
  readonly why: WireRefusal;

  constructor(why: WireRefusal) {
    super(why);
    this.why = why;
  }
}

function answer(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'cache-control': 'no-store', 'content-type': 'application/json', 'x-content-type-options': 'nosniff', ...headers },
  });
}

function refuse(why: WireRefusal): Response {
  const headers: Record<string, string> = {};
  if (why === 'rate_limited') headers['retry-after'] = RETRY_AFTER_SECONDS;
  if (why === 'unauthorized') headers['www-authenticate'] = 'Bearer';
  if (why === 'method_not_allowed') headers.allow = 'GET, POST';
  return answer(REFUSALS[why], { error: why }, headers);
}

// ============================================================================
// Configuration, and who is asking
// ============================================================================

function isHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  } catch {
    return false;
  }
}

/** The whole configuration, or null when any of it is missing. */
function configOf(env: NoteReaderEnv): Config | null {
  if (env.NOTE_READER_ENABLED !== 'true') return null;
  const { NOTE_READER_KEY: key = '', OPENAI_API_KEY: openaiKey = '', OPENAI_MODEL = '', APP_ORIGIN: origin = '', NOTE_READER_LIMITER: limiter } = env;
  const model = OPENAI_MODEL.trim();
  if (key.length < MIN_KEY_LENGTH || openaiKey.length === 0 || key === openaiKey) return null;
  if (model.length === 0 || !isHttpsOrigin(origin) || limiter === undefined) return null;
  return { key, openaiKey, model, origin, limiter };
}

async function digest(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Whether two keys are the same, taking as long to say no as to say yes. Both are hashed, so neither length shows. */
async function sameKey(given: string, known: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(given), digest(known)]);
  let difference = 0;
  for (let at = 0; at < a.length; at += 1) difference |= a[at] ^ b[at];
  return difference === 0;
}

const BEARER = 'Bearer ';

async function admit(request: Request, config: Config): Promise<void> {
  const origin = request.headers.get('origin');
  // A browser names the page behind every POST. It names none behind a plain
  // look at its own origin, which is what the check in Settings is.
  const named = origin === config.origin || (origin === null && request.method === 'GET');
  if (!named) throw new Refused('forbidden');
  const header = request.headers.get('authorization') ?? '';
  const known = await sameKey(header.startsWith(BEARER) ? header.slice(BEARER.length) : '', config.key);
  // Guessing is rationed by itself, so that it cannot use up the owner's share.
  const { success } = await config.limiter.limit({ key: known ? 'app' : 'refused' });
  if (!success) throw new Refused('rate_limited');
  if (!known) throw new Refused('unauthorized');
}

// ============================================================================
// Bodies
// ============================================================================

/** A body as text, never holding more of it than it may be, whatever it claimed its length was. */
async function textOf(body: ReadableStream<Uint8Array> | null, max: number, tooLarge: WireRefusal, unreadable: WireRefusal): Promise<string> {
  if (body === null) throw new Refused(unreadable);
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new Refused(tooLarge);
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    throw error instanceof Refused ? error : new Refused(unreadable);
  }
}

function jsonOf(text: string, unreadable: WireRefusal): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Refused(unreadable);
  }
}

// ============================================================================
// Having it read
// ============================================================================

type Json = { readonly [key: string]: unknown };
const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** What OpenAI's own refusal means to the app. Whose key was refused is not said: it is not the app's. */
async function refusalOf(response: Response): Promise<WireRefusal> {
  if (response.status === 429) {
    // Two things arrive as 429, told apart by a code: no credit, and too fast.
    const body = await textOf(response.body, MAX_REPLY_CHARS, 'no_reading', 'no_reading').then(JSON.parse).catch(() => null) as unknown;
    const error = isJson(body) ? body.error : null;
    return isJson(error) && error.code === 'insufficient_quota' ? 'no_credit' : 'rate_limited';
  }
  await response.body?.cancel().catch(() => undefined);
  return response.status === 503 ? 'unavailable' : 'no_reading';
}

/** The one piece of text a finished answer holds, or null for an answer that is anything else. */
function finishedText(body: unknown): string | null {
  if (!isJson(body) || body.status !== 'completed' || !Array.isArray(body.output)) return null;
  const parts = body.output.flatMap((item: unknown) =>
    isJson(item) && item.type === 'message' && Array.isArray(item.content) ? (item.content as unknown[]) : []
  );
  // A refusal comes as a part of its own. Beside one, nothing else counts.
  const [part] = parts;
  return parts.length === 1 && isJson(part) && part.type === 'output_text' && typeof part.text === 'string' ? part.text : null;
}

async function readWithOpenAI(request: InterpretationRequest, { openaiKey, model }: Config): Promise<unknown> {
  const schema = readingSchema(request);
  let response: Response;
  let text: string;
  const signal = AbortSignal.timeout(OPENAI_TIMEOUT_MS);
  try {
    response = await fetch(OPENAI_RESPONSES_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${openaiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        instructions: INSTRUCTIONS,
        input: materialFor(request),
        text: { format: { type: 'json_schema', name: 'reading', strict: true, schema } },
        max_output_tokens: MAX_OUTPUT_TOKENS,
        // Not kept over there to be looked up later either.
        store: false,
      }),
      signal,
    });
    if (!response.ok) throw new Refused(await refusalOf(response));
    text = await textOf(response.body, MAX_REPLY_CHARS, 'no_reading', 'no_reading');
  } catch (error) {
    // What was thrown is not looked at or passed on.
    throw error instanceof Refused ? error : new Refused('no_reading');
  }

  const said = finishedText(jsonOf(text, 'no_reading'));
  if (said === null) throw new Refused('no_reading');
  const reading = jsonOf(said, 'no_reading');
  if (!fits(schema, reading)) throw new Refused('no_reading');
  const checked = validateReply({ noteId: request.noteId, revision: request.revision, reading }, request, request.revision);
  if (!checked.ok || checked.refused.some(({ why }) => why === 'malformed')) throw new Refused('no_reading');
  return reading;
}

// ============================================================================
// The door
// ============================================================================

async function respond(request: Request, config: Config): Promise<Response> {
  await admit(request, config);
  const { pathname, search } = new URL(request.url);
  if (pathname !== INTERPRETATIONS_PATH || search.length > 0) throw new Refused('not_found');
  // Is it there, is it switched on, and is this its key. Nothing is asked of OpenAI.
  if (request.method === 'GET') return answer(200, { ready: true });
  if (request.method !== 'POST') throw new Refused('method_not_allowed');

  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new Refused('unsupported_media_type');
  const asked = acceptRequest(jsonOf(await textOf(request.body, MAX_REQUEST_BYTES, 'too_large', 'unreadable'), 'unreadable'));
  if (asked === null) throw new Refused('unreadable');
  const reading = await readWithOpenAI(asked, config);
  return answer(200, { noteId: asked.noteId, revision: asked.revision, reading });
}

/** One request, start to finish. Never throws, and never says why beyond a word from the list. */
export async function handleNote(request: Request, env: NoteReaderEnv): Promise<Response> {
  const config = configOf(env);
  if (config === null) return refuse('disabled');
  try {
    return await respond(request, config);
  } catch (error) {
    return refuse(error instanceof Refused ? error.why : 'unavailable');
  }
}

/** The Worker's own entry point. Nothing deploys it, and nothing in the app imports it. */
export default {
  fetch: (request: Request, env: NoteReaderEnv): Promise<Response> => handleNote(request, env),
};
