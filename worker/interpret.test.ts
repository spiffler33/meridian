// @vitest-environment node
/**
 * The note reader, exercised as a function, with a stand-in for OpenAI that
 * counts what it is sent, because a request is what is paid for.
 *
 * Nothing has been deployed, no real service is ever reached, and the model's
 * name is made up. What is held here is the door, what is passed on, what is
 * handed back, and that nothing secret or said comes out of a refusal.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { InterpretationRequest } from '../src/interpret/contract';
import { revisionOf } from '../src/interpret/revision';
import { readingSchema } from '../src/interpret/schema';
import { validateReply } from '../src/interpret/validate';
import { MAX_REQUEST_BYTES, REFUSALS } from '../src/interpret/wire';
import entry, { handleNote } from './interpret';
import type { NoteReaderEnv } from './interpret';

/*
 * The app's own fixtures build a request out of a whole profile, and with it
 * half the app. This is the finished thing, so that the type check of this
 * folder goes on proving that nothing from a browser is in it.
 */
const [YESTERDAY, TODAY, TOMORROW] = ['2027-01-13', '2027-01-14', '2027-01-15'];
const goal = (id: string, title: string) => ({ id, area: 'health' as const, title, aliases: [], counted: 'target' as const, unit: null });
const NOTE = 'I swam yesterday, walked today and might swim tomorrow';
const request: InterpretationRequest = {
  format: 'meridian.interpretation',
  version: 1,
  noteId: 'note-to-keep-back',
  revision: revisionOf(NOTE),
  text: NOTE,
  at: '2027-01-13T20:41:00.000Z',
  zone: 'Pacific/Auckland',
  day: TODAY,
  goals: [goal('swim', 'Swim'), goal('walk', 'Walk')],
  morning: [{ id: 'all', label: 'the whole work morning' }],
};
const on = (from: string) => ({ extent: 'day', from, to: null });
const did = (goalId: string, when: object, wording: string) =>
  ({ goalId, alsoPossible: [], state: 'done', basis: 'stated', when, times: null, amount: null, wording });
const reading = (over: object = {}) => ({ observations: [], intentions: [], morning: [], contexts: [], commitments: [], ...over });
const swamWalkedMight = {
  observations: [did('swim', on(YESTERDAY), 'swam yesterday'), did('walk', on(TODAY), 'walked today')],
  intentions: [{ goalId: 'swim', when: on(TOMORROW), wording: 'might swim tomorrow' }],
};

const APP = 'https://app.example.invalid';
const URL_ = `${APP}/v1/interpretations`;
const KEY = 'reader-key-for-tests-only-0123456789abcd';
const OPENAI_KEY = 'synthetic-openai-key-that-must-never-show';
const MODEL = 'imaginary-reader-1';

let allowed: boolean;
let rationed: string[];
let sent: { url: string; init: RequestInit; body: Record<string, unknown> }[];
let openai: () => Response | Promise<Response>;
let env: NoteReaderEnv;

const says = (made: unknown, over: object = {}) => () =>
  Response.json({
    status: 'completed',
    output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: typeof made === 'string' ? made : JSON.stringify(made) }] }],
    ...over,
  });

beforeEach(() => {
  allowed = true;
  rationed = [];
  sent = [];
  openai = says(reading(swamWalkedMight));
  env = {
    NOTE_READER_ENABLED: 'true',
    NOTE_READER_KEY: KEY,
    OPENAI_API_KEY: OPENAI_KEY,
    OPENAI_MODEL: MODEL,
    APP_ORIGIN: APP,
    NOTE_READER_LIMITER: { limit: async ({ key }) => (rationed.push(key), { success: allowed }) },
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), init, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return openai();
  }));
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, method);
});

afterEach(() => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) expect(console[method]).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const headers = (over: Record<string, string> = {}) => ({ authorization: `Bearer ${KEY}`, origin: APP, 'content-type': 'application/json', ...over });
const post = (body: unknown = request, over: Record<string, string> = {}) =>
  handleNote(new Request(URL_, { method: 'POST', headers: headers(over), body: typeof body === 'string' ? body : JSON.stringify(body) }), env);

async function refused(response: Response): Promise<string> {
  const text = await response.text();
  for (const secret of [KEY, OPENAI_KEY, MODEL, 'swam', 'Swim']) expect(text).not.toContain(secret);
  const { error } = JSON.parse(text) as { error: keyof typeof REFUSALS };
  expect(response.status).toBe(REFUSALS[error]);
  return error;
}

describe('the door', () => {
  it.each(['NOTE_READER_ENABLED', 'NOTE_READER_KEY', 'OPENAI_API_KEY', 'OPENAI_MODEL', 'APP_ORIGIN', 'NOTE_READER_LIMITER'] as const)(
    'is shut to everybody without %s',
    async (name) => {
      delete env[name];
      expect(await refused(await post())).toBe('disabled');
      expect([sent, rationed]).toEqual([[], []]);
    }
  );

  it.each<[string, NoteReaderEnv]>([
    ['anything but "true"', { NOTE_READER_ENABLED: 'yes' }],
    ['a short key', { NOTE_READER_KEY: 'short' }],
    ['one key for both', { NOTE_READER_KEY: OPENAI_KEY }],
    ['a blank model', { OPENAI_MODEL: '  ' }],
    ['a wildcard for a page', { APP_ORIGIN: '*' }],
    ['a page with a path', { APP_ORIGIN: `${APP}/` }],
  ])('and with %s', async (_, over) => {
    Object.assign(env, over);
    expect(await refused(await post())).toBe('disabled');
  });

  it('opens to one key, from one page, and rations guesses apart from the owner', async () => {
    expect(await refused(await post(request, { authorization: 'Bearer wrong' }))).toBe('unauthorized');
    expect(await refused(await post(request, { authorization: KEY }))).toBe('unauthorized');
    expect(rationed).toEqual(['refused', 'refused']);
    expect(await refused(await post(request, { origin: 'https://elsewhere.invalid' }))).toBe('forbidden');
    const nowhere = new Request(URL_, { method: 'POST', headers: { authorization: `Bearer ${KEY}` }, body: '{}' });
    expect(await refused(await handleNote(nowhere, env))).toBe('forbidden');
    expect((await post()).status).toBe(200);
    expect(rationed.at(-1)).toBe('app');
    allowed = false;
    expect(await refused(await post())).toBe('rate_limited');
    expect(sent).toHaveLength(1);
  });

  it('says it is ready to its own key, and asks nobody anything to do it', async () => {
    const look = (authorization: string) => handleNote(new Request(URL_, { headers: { authorization } }), env);
    expect(await (await look(`Bearer ${KEY}`)).json()).toEqual({ ready: true });
    expect(await refused(await look('Bearer wrong'))).toBe('unauthorized');
    expect(sent).toEqual([]);
  });

  it('has one address and two methods', async () => {
    const at = (url: string, method: string) => entry.fetch(new Request(url, { method, headers: headers() }), env);
    expect(await refused(await at(`${APP}/v1/other`, 'GET'))).toBe('not_found');
    expect(await refused(await at(`${URL_}?a=1`, 'GET'))).toBe('not_found');
    expect(await refused(await at(URL_, 'DELETE'))).toBe('method_not_allowed');
  });
});

describe('what it accepts', () => {
  it('nothing but the app’s own request, whole', async () => {
    const wrong: unknown[] = [
      'not json', [], {}, { ...request, extra: 1 }, { ...request, version: 2 }, { ...request, text: '' }, { ...request, text: 'a'.repeat(8_001) },
      { ...request, text: 'other words' }, { ...request, zone: 'Nowhere/Here' }, { ...request, day: '2027-02-30' },
      { ...request, goals: [{ ...request.goals[0], importance: 'essential' }] }, { ...request, goals: [{ ...request.goals[0], counted: 'outcome' }] },
      { ...request, goals: Array.from({ length: 201 }, () => request.goals[0]) }, { ...request, morning: [{ id: 'all' }] },
    ];
    for (const body of wrong) expect(await refused(await post(body))).toBe('unreadable');
    expect(await refused(await post(request, { 'content-type': 'text/plain' }))).toBe('unsupported_media_type');
    expect(await refused(await post('a'.repeat(MAX_REQUEST_BYTES + 1)))).toBe('too_large');
    expect(sent).toEqual([]);
  });
});

describe('what it passes on', () => {
  it('asks once, strictly, for nothing to be kept, and leaves out what OpenAI has no use for', async () => {
    await post();
    expect(sent).toHaveLength(1);
    const [{ url, init, body }] = sent;
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${OPENAI_KEY}`);
    expect(body).toMatchObject({ model: MODEL, store: false, text: { format: { type: 'json_schema', strict: true, schema: readingSchema(request) } } });
    const input = JSON.parse(String(body.input)) as Record<string, unknown>;
    expect(Object.keys(input).sort()).toEqual(['day', 'goals', 'morning', 'note', 'time', 'weekdays']);
    expect(input).toMatchObject({ note: NOTE, day: TODAY, goals: request.goals });
    const everything = JSON.stringify(body);
    for (const kept of [request.noteId, request.revision, KEY, OPENAI_KEY]) expect(everything).not.toContain(kept);
  });
});

describe('what it hands back', () => {
  it('is a reading the app’s own validator takes, for that note and no other', async () => {
    const reply: unknown = await (await post()).json();
    expect(reply).toEqual({ noteId: request.noteId, revision: request.revision, reading: reading(swamWalkedMight) });
    expect(validateReply(reply, request, request.revision)).toMatchObject({ ok: true, refused: [] });
  });

  it('carries a statement that cannot be true for the app to refuse, so that the owner can be told', async () => {
    openai = says(reading({ observations: [did('swim', on(TOMORROW), 'might swim')] }));
    const reply: unknown = await (await post()).json();
    expect(validateReply(reply, request, request.revision)).toMatchObject({ ok: true, interpretation: { observations: [] }, refused: [{ why: 'not-yet' }] });
  });

  const swam = did('swim', on(TODAY), 'swam');
  it.each<[string, () => Response | Promise<Response>]>([
    ['a refusal', () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'swam' }] }] })],
    ['a refusal beside some text', () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reading()) }, { type: 'refusal', refusal: 'no' }] }] })],
    ['an answer cut short, though what there is can be read', says(reading(), { status: 'incomplete' })],
    ['words that are not JSON', says('swam')],
    ['a list missing', says({ observations: [swam] })],
    ['a field nobody asked for', says(reading({ observations: [{ ...swam, aside: 'swam' }] }))],
    ['a goal that was not asked about', says(reading({ observations: [did('invented', on(TODAY), 'swam')] }))],
    ['one bad statement beside a good one', says(reading({ observations: [swam, { ...did('walk', on(TODAY), 'x'), state: 'perhaps' }] }))],
    ['a statement with no words behind it', says(reading({ observations: [{ ...swam, wording: ' ' }] }))],
    ['a page instead of an answer', () => new Response('<html>swam</html>')],
    ['its key being refused', () => Response.json({ error: { message: OPENAI_KEY } }, { status: 401 })],
    ['a request it did not like', () => Response.json({ error: { message: 'swam' } }, { status: 400 })],
    ['a broken connection', () => Promise.reject(new Error(OPENAI_KEY))],
    ['more than a reading can be', () => new Response('a'.repeat(200_000))],
  ])('is never part of a reading: %s', async (_, made) => {
    openai = made;
    expect(await refused(await post())).toBe('no_reading');
    expect(sent).toHaveLength(1);
  });

  it('tells having no credit from being asked to slow down, and tries neither again', async () => {
    openai = () => Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 });
    expect(await refused(await post())).toBe('no_credit');
    openai = () => Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: 429 });
    expect(await refused(await post())).toBe('rate_limited');
    openai = () => new Response('', { status: 503 });
    expect(await refused(await post())).toBe('unavailable');
    expect(sent).toHaveLength(3);
  });
});
