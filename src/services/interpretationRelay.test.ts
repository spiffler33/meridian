/**
 * The two halves of the owner's own reader, put together: this app's client and
 * the Worker itself, with a stand-in only where OpenAI would be. Nothing is
 * deployed, and no real service is ever reached.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { handleNote } from '../../worker/interpret';
import type { NoteReaderEnv } from '../../worker/interpret';
import { asked, reading, SWAM_WALKED_MIGHT, swamWalkedMight } from '../interpret/fixtures';
import { validateReply } from '../interpret/validate';
import { closeDb } from '../lib/db';
import { chosenInterpreter, chooseInterpreter, INTERPRETERS, none, noteReading, relay, saveRelay } from './interpretationProviders';

const KEY = 'reader-key-for-tests-only-0123456789abcd';
let env: NoteReaderEnv;
/** What reached the Worker, and what it then asked of OpenAI. */
let counts: { app: number; openai: number };
let deployed: boolean;
let openai: () => Response;

beforeEach(async () => {
  counts = { app: 0, openai: 0 };
  deployed = true;
  openai = () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reading(swamWalkedMight)) }] }] });
  env = {
    NOTE_READER_ENABLED: 'true',
    NOTE_READER_KEY: KEY,
    OPENAI_API_KEY: 'synthetic',
    OPENAI_MODEL: 'imaginary-reader-1',
    APP_ORIGIN: 'https://app.example.invalid',
    NOTE_READER_LIMITER: { limit: async () => ({ success: true }) },
  };
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    if (input.startsWith('https://api.openai.com/')) {
      counts.openai += 1;
      return openai();
    }
    counts.app += 1;
    // Where no service has been put in front of it, a static site answers.
    if (!deployed) return new Response('<html></html>', { status: init.method === 'GET' ? 200 : 405 });
    // The browser's part: it names the page, and a page cannot.
    const headers = new Headers(init.headers);
    if (init.method === 'POST') headers.set('origin', 'https://app.example.invalid');
    const { pathname } = new URL(input);
    return handleNote(new Request(`https://app.example.invalid${pathname}`, { method: init.method, headers, body: init.body }), env);
  }));
  await saveRelay({ address: location.origin, key: KEY });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await closeDb();
  await new Promise<void>((resolve) => {
    const gone = indexedDB.deleteDatabase('meridian');
    gone.onsuccess = gone.onerror = () => resolve();
  });
});

const { request } = asked(SWAM_WALKED_MIGHT);
const read = () => relay.read!(request, new AbortController().signal);

describe('the app and its service', () => {
  it('agree about a note, in one request each', async () => {
    const answer = await read();
    if (!answer.answered) throw new Error(answer.why);
    expect(validateReply(answer.reply, request, request.revision)).toMatchObject({ ok: true, refused: [] });
    expect(counts).toEqual({ app: 1, openai: 1 });
  });

  it('agree about what went wrong, and neither tries again', async () => {
    const why = async () => {
      const answer = await read();
      return answer.answered ? null : answer.why;
    };
    openai = () => Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 });
    expect(await why()).toBe('credit');
    openai = () => new Response('', { status: 429 });
    expect(await why()).toBe('busy');
    // OpenAI refusing the service's key is not the app's key being wrong.
    openai = () => new Response('', { status: 401 });
    expect(await why()).toBe('failed');
    expect(counts).toEqual({ app: 3, openai: 3 });
    await saveRelay({ address: location.origin, key: 'another key altogether, and long enough' });
    expect(await why()).toBe('key');
    expect(counts).toEqual({ app: 4, openai: 3 });
  });

  it('can be looked at for nothing, and only the service itself can say yes', async () => {
    expect(await relay.check!()).toBe('ok');
    env.NOTE_READER_ENABLED = 'false';
    expect(await relay.check!()).toBe('closed');
    env.NOTE_READER_ENABLED = 'true';
    await saveRelay({ address: location.origin, key: 'another key altogether, and long enough' });
    expect(await relay.check!()).toBe('refused');
    deployed = false;
    expect(await relay.check!()).toBe('absent');
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError())));
    expect(await relay.check!()).toBe('unconfirmed');
    expect(counts.openai).toBe(0);
  });
});

it('one is on at a time, none to begin with, and none for one that is not known here', async () => {
  expect(INTERPRETERS[0]).toBe(none);
  expect(new Set(INTERPRETERS.map((one) => one.id)).size).toBe(INTERPRETERS.length);
  expect(await chosenInterpreter()).toBe(none);
  expect(await noteReading()).toBeNull();
  await chooseInterpreter(relay);
  expect(await noteReading()).toBe(relay);
  await chooseInterpreter({ ...none, id: 'from-a-later-build' });
  expect(await noteReading()).toBeNull();
});
