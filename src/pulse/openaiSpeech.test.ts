/**
 * The provider that sends a finished recording to OpenAI: when it sends, how
 * often, and what it makes of every way that can go.
 *
 * `fetch` is a counted stand-in. What is counted is requests, because requests
 * are what is charged for.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const decoder = vi.hoisted(() => ({ fails: false, calls: 0 }));
vi.mock('./wav', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./wav')>();
  return {
    ...actual,
    toWav: async (sound: ArrayBuffer) => {
      decoder.calls += 1;
      if (decoder.fails) throw new Error('this browser cannot decode it');
      // A real header and one sample, without a browser to decode with.
      return actual.toWav(sound, async () => ({
        sampleRate: actual.WAV_RATE,
        numberOfChannels: 1,
        getChannelData: () => new Float32Array([0.5]),
      }));
    },
  };
});

import { closeDb } from '../lib/db';
import { openaiSpeech } from './openaiSpeech';
import { PROVIDERS, readsRecordings } from './transcription';
import type { RecordedSound } from './transcription';
import { clearVoiceKey, loadVoiceKey, saveVoiceKey } from './voiceKey';

const KEY = 'sk-not-a-real-key-0123456789';
const URL = 'https://api.openai.com/v1/audio/transcriptions';

interface Sent {
  url: string;
  file: File;
}

let sent: Sent[] = [];
let answers: (() => Promise<Response>)[] = [];

const says = (text: string) => async () => new Response(JSON.stringify({ text, languages: [] }), { status: 200 });
const refuses = (status: number, code?: string) => async () =>
  new Response(JSON.stringify({ error: { code } }), { status });

const sound = (mime = 'audio/mp4'): RecordedSound => ({
  blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: mime }),
  mime,
  durationMs: 12_000,
});

const read = (given = sound(), signal = new AbortController().signal) => {
  if (!readsRecordings(openaiSpeech)) throw new Error('it is meant to read recordings');
  return openaiSpeech.transcribe(given, signal);
};

function online(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => value });
}

beforeEach(async () => {
  sent = [];
  answers = [says('the gate was left open')];
  decoder.fails = false;
  decoder.calls = 0;
  online(true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), file: (init?.body as FormData).get('file') as File });
      const next = answers.shift();
      if (next === undefined) throw new Error('asked more often than this test allows');
      return next();
    })
  );
  await saveVoiceKey(KEY);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  online(true);
  await clearVoiceKey();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

describe('what it is', () => {
  it('can be chosen, works from the recording, and listens to nothing', () => {
    expect(PROVIDERS).toContain(openaiSpeech);
    expect(readsRecordings(openaiSpeech)).toBe(true);
    expect(openaiSpeech.start()).toBeNull();
  });

  it('says where the sound goes and who is charged, before anyone switches it on', () => {
    expect(openaiSpeech.privacy).toContain('sends each recording to OpenAI');
    expect(openaiSpeech.privacy).toContain('charged to your OpenAI account');
  });

  it('is unavailable until there is a key, and says what is missing', async () => {
    expect(await openaiSpeech.availability()).toEqual({ available: true });
    await clearVoiceKey();
    expect(await openaiSpeech.availability()).toEqual({ available: false, why: 'add an OpenAI API key first.' });
  });

  it('keeps the key trimmed, on this device, under its own name', async () => {
    await saveVoiceKey(`  ${KEY}\n`);
    expect(await loadVoiceKey()).toBe(KEY);
  });
});

describe('sending a recording', () => {
  it('sends it once, as it was recorded, and returns the words exactly', async () => {
    expect(await read()).toEqual({ text: 'the gate was left open' });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(URL);
    expect(sent[0].file.name).toBe('recording.mp4');
    expect(decoder.calls).toBe(0);
  });

  it('sends nothing without a key', async () => {
    await clearVoiceKey();
    expect(await read()).toEqual({ text: null, why: 'key' });
    expect(sent).toHaveLength(0);
  });

  it('sends nothing when the device knows it is offline', async () => {
    online(false);
    expect(await read()).toEqual({ text: null, why: 'offline' });
    expect(sent).toHaveLength(0);
  });

  it('returns an empty answer as empty. whoever asked decides what silence means', async () => {
    answers = [says('')];
    expect(await read()).toEqual({ text: '' });
  });

  const failures: [string, () => Promise<Response>, string][] = [
    ['a refused key', refuses(401, 'invalid_api_key'), 'key'],
    ['an account with no credit', refuses(429, 'insufficient_quota'), 'credit'],
    ['a busy service', refuses(429, 'rate_limit_exceeded'), 'busy'],
    ['a service in trouble', refuses(500), 'failed'],
    ['a file over the ceiling', refuses(413), 'failed'],
    [
      'no connection after all',
      async () => {
        throw new TypeError('Failed to fetch');
      },
      'offline',
    ],
  ];
  for (const [what, answer, why] of failures) {
    it(`${what} is "${why}", and is not tried again`, async () => {
      answers = [answer];
      expect(await read()).toEqual({ text: null, why });
      expect(sent).toHaveLength(1);
      expect(decoder.calls).toBe(0);
    });
  }

  it('is called back when the owner throws the recording away', async () => {
    const control = new AbortController();
    answers = [
      () =>
        new Promise<Response>((_resolve, reject) => {
          control.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    ];
    const waiting = read(sound(), control.signal);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    control.abort();
    expect(await waiting).toEqual({ text: null, why: 'abandoned' });
  });
});

describe('a file refused as sound', () => {
  it('is offered once more as plain WAV, and that answer is the answer', async () => {
    answers = [refuses(400, 'invalid_audio'), says('the ferry left early')];
    expect(await read(sound('audio/mp4'))).toEqual({ text: 'the ferry left early' });

    expect(sent).toHaveLength(2);
    expect(sent[0].file.name).toBe('recording.mp4');
    expect(sent[1].file.name).toBe('recording.wav');
    expect(sent[1].file.type).toBe('audio/wav');
    const bytes = new Uint8Array(await sent[1].file.arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE');
  });

  it('stops there: refused twice is failed, and there is no third request', async () => {
    answers = [refuses(400, 'invalid_audio'), refuses(400, 'invalid_audio')];
    expect(await read()).toEqual({ text: null, why: 'failed' });
    expect(sent).toHaveLength(2);
  });

  it('says so when the second attempt fails for a reason of its own', async () => {
    answers = [refuses(400, 'invalid_audio'), refuses(429, 'insufficient_quota')];
    expect(await read()).toEqual({ text: null, why: 'credit' });
    expect(sent).toHaveLength(2);
  });

  it('is not sent again when this browser cannot rewrite it', async () => {
    decoder.fails = true;
    answers = [refuses(400, 'invalid_audio')];
    expect(await read()).toEqual({ text: null, why: 'failed' });
    expect(sent).toHaveLength(1);
  });

  it('is not rewritten when it was plain already', async () => {
    answers = [refuses(400, 'invalid_audio')];
    expect(await read(sound('audio/wav'))).toEqual({ text: null, why: 'failed' });
    expect(sent).toHaveLength(1);
    expect(decoder.calls).toBe(0);
  });

  it('is rewritten for a container the service does not list, without a wasted request', async () => {
    answers = [says('the bell rang twice')];
    expect(await read(sound('audio/3gpp'))).toEqual({ text: 'the bell rang twice' });
    expect(sent).toHaveLength(1);
    expect(sent[0].file.name).toBe('recording.wav');
  });
});
