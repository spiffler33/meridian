/**
 * The OpenAI client: what it sends, what it makes of every answer, and what it
 * never lets out.
 *
 * `fetch` is a counted stand-in throughout. Nothing here, or anywhere in these
 * tests, speaks to the real service: a request to it is charged for.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CHECK_TIMEOUT_MS,
  MAX_UPLOAD_BYTES,
  OpenAIError,
  TRANSCRIBE_TIMEOUT_MS,
  TRANSCRIPTION_MODEL,
  checkKey,
  fileNameFor,
  transcribe,
} from './openai';
import type { OpenAIErrorKind } from './openai';

const KEY = 'sk-not-a-real-key-0123456789';

interface Sent {
  url: string;
  init: RequestInit;
}

let sent: Sent[] = [];
let answer: (sent: Sent) => Promise<Response>;

const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

const sound = (mime = 'audio/mp4', bytes = 16) => ({ blob: new Blob([new Uint8Array(bytes)], { type: mime }), mime });

beforeEach(() => {
  sent = [];
  answer = json(200, { text: 'the gate was left open', languages: [{ code: 'en' }] });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const one = { url: String(input), init: init ?? {} };
      sent.push(one);
      return answer(one);
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function failure(run: Promise<unknown>): Promise<OpenAIError> {
  try {
    await run;
  } catch (error) {
    expect(error).toBeInstanceOf(OpenAIError);
    return error as OpenAIError;
  }
  throw new Error('expected it to reject');
}

describe('transcribe', () => {
  it('sends one recording, to the one address, with the key as its credential and nothing else', async () => {
    const text = await transcribe(KEY, sound('audio/mp4'));
    expect(text).toBe('the gate was left open');

    expect(sent).toHaveLength(1);
    const [{ url, init }] = sent;
    expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ Authorization: `Bearer ${KEY}` });

    const form = init.body as FormData;
    expect(Array.from(form.keys()).sort()).toEqual(['file', 'languages[]', 'languages[]', 'model', 'prompt', 'response_format']);
    expect(form.get('model')).toBe(TRANSCRIPTION_MODEL);
    expect(form.get('response_format')).toBe('json');
    expect(form.getAll('languages[]')).toEqual(['en', 'hi']);
    expect(form.get('prompt')).toContain('negations');
    const file = form.get('file') as File;
    expect(file.name).toBe('recording.mp4');
    expect(file.type).toBe('audio/mp4');
    expect(file.size).toBe(16);
  });

  it('names the file for its container, whatever codec the recorder added to the type', async () => {
    await transcribe(KEY, sound('audio/webm;codecs=opus'));
    const file = (sent[0].init.body as FormData).get('file') as File;
    expect(file.name).toBe('recording.webm');
    expect(file.type).toBe('audio/webm');

    expect(fileNameFor('audio/mp4')).toBe('recording.mp4');
    expect(fileNameFor('audio/ogg; codecs=opus')).toBe('recording.ogg');
    expect(fileNameFor('AUDIO/WAV')).toBe('recording.wav');
    expect(fileNameFor('audio/x-m4a')).toBe('recording.m4a');
    expect(fileNameFor('video/quicktime')).toBeNull();
    expect(fileNameFor('')).toBeNull();
  });

  it('returns what was said and nothing it was not: an empty answer is empty', async () => {
    answer = json(200, { text: '   ', languages: [] });
    expect(await transcribe(KEY, sound())).toBe('');
  });

  it('asks once. a failure is the caller’s to try again, because it is the caller’s money', async () => {
    answer = json(500, { error: { message: 'boom' } });
    await failure(transcribe(KEY, sound()));
    expect(sent).toHaveLength(1);
  });

  const refusals: [string, number, unknown, OpenAIErrorKind][] = [
    ['a key it does not accept', 401, { error: { code: 'invalid_api_key' } }, 'auth'],
    ['a key that may not do this', 403, { error: { code: 'forbidden' } }, 'auth'],
    ['an account with nothing left', 429, { error: { code: 'insufficient_quota', type: 'insufficient_quota' } }, 'credit'],
    ['an account with nothing left, named only by type', 429, { error: { type: 'insufficient_quota' } }, 'credit'],
    ['too many requests', 429, { error: { code: 'rate_limit_exceeded' } }, 'ratelimit'],
    ['too many requests, with nothing to read', 429, 'not json at all', 'ratelimit'],
    ['a file it will not take as sound', 400, { error: { param: 'file', code: 'invalid_request_error' } }, 'format'],
    ['a media type it does not take', 415, {}, 'format'],
    ['a file over its ceiling', 413, {}, 'toolarge'],
    ['its own trouble', 500, {}, 'http'],
    ['a model this key cannot see', 404, { error: { code: 'model_not_found' } }, 'model'],
  ];
  for (const [what, status, body, kind] of refusals) {
    it(`${status} for ${what} is "${kind}"`, async () => {
      answer = async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
      const error = await failure(transcribe(KEY, sound()));
      expect(error.kind).toBe(kind);
      expect(error.status).toBe(status);
    });
  }

  it('a request that never got an answer is "network"', async () => {
    answer = async () => {
      throw new TypeError('Failed to fetch');
    };
    const error = await failure(transcribe(KEY, sound()));
    expect(error.kind).toBe('network');
    expect(error.status).toBe(0);
  });

  it('an answer with no words in it is not made into words', async () => {
    answer = json(200, { languages: [] });
    expect((await failure(transcribe(KEY, sound()))).kind).toBe('http');
    answer = json(200, { text: 42 });
    expect((await failure(transcribe(KEY, sound()))).kind).toBe('http');
    answer = async () => new Response('<html>a proxy page</html>', { status: 200 });
    expect((await failure(transcribe(KEY, sound()))).kind).toBe('http');
  });

  it('refuses, without asking, a container the service is not known to read and a file over its ceiling', async () => {
    expect((await failure(transcribe(KEY, sound('video/quicktime')))).kind).toBe('format');
    const huge = { blob: { size: MAX_UPLOAD_BYTES + 1 } as Blob, mime: 'audio/mp4' };
    expect((await failure(transcribe(KEY, huge))).kind).toBe('toolarge');
    expect(sent).toHaveLength(0);
  });

  it('gives up after its limit, and says that is what happened', async () => {
    vi.useFakeTimers();
    answer = ({ init }) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const waiting = failure(transcribe(KEY, sound()));
    await vi.advanceTimersByTimeAsync(TRANSCRIBE_TIMEOUT_MS);
    expect((await waiting).kind).toBe('timeout');
  });

  it('can be called back by whoever sent it', async () => {
    answer = ({ init }) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const control = new AbortController();
    const waiting = failure(transcribe(KEY, sound(), control.signal));
    control.abort();
    expect((await waiting).kind).toBe('aborted');

    // Given up before it began: nothing is sent at all.
    sent = [];
    expect((await failure(transcribe(KEY, sound(), control.signal))).kind).toBe('aborted');
    expect(sent).toHaveLength(0);
  });

  it('never lets the key, or anything the service said, into an error', async () => {
    const said = `Incorrect API key provided: ${KEY}. You can find your API key at the dashboard.`;
    const answers: (() => Promise<Response>)[] = [
      json(401, { error: { message: said, code: 'invalid_api_key' } }),
      json(429, { error: { message: said, code: 'insufficient_quota' } }),
      json(400, { error: { message: said } }),
      json(500, { error: { message: said } }),
      async () => {
        throw new TypeError(`request to https://api.openai.com failed with ${KEY}`);
      },
    ];
    for (const next of answers) {
      answer = next;
      const error = await failure(transcribe(KEY, sound()));
      const told = [error.message, String(error), JSON.stringify(error), error.stack ?? ''].join('\n');
      expect(told).not.toContain(KEY);
      expect(told).not.toContain('Incorrect API key');
      expect(told).not.toContain('dashboard');
    }
  });
});

describe('checkKey', () => {
  it('asks about the model, which is not charged for, and sends no recording', async () => {
    answer = json(200, { id: TRANSCRIPTION_MODEL, object: 'model' });
    expect(await checkKey(KEY)).toBe('ok');
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(`https://api.openai.com/v1/models/${TRANSCRIPTION_MODEL}`);
    expect(sent[0].init.method).toBe('GET');
    expect(sent[0].init.headers).toEqual({ Authorization: `Bearer ${KEY}` });
    expect(sent[0].init.body).toBeUndefined();
  });

  it('tells a refused key from one that cannot use the model, and both from no answer', async () => {
    answer = json(401, { error: { code: 'invalid_api_key' } });
    expect(await checkKey(KEY)).toBe('refused');
    answer = json(404, { error: { code: 'model_not_found' } });
    expect(await checkKey(KEY)).toBe('no-model');
    answer = json(403, {});
    expect(await checkKey(KEY)).toBe('no-model');
    answer = json(500, {});
    expect(await checkKey(KEY)).toBe('unconfirmed');
    answer = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect(await checkKey(KEY)).toBe('unconfirmed');
  });

  it('does not wait for ever', async () => {
    vi.useFakeTimers();
    answer = ({ init }) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const waiting = checkKey(KEY);
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
    expect(await waiting).toBe('unconfirmed');
  });
});

describe('progressive dictation', () => {
  const stream = (body: ReadableStream<Uint8Array>) =>
    new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
  const encode = (text: string) => new TextEncoder().encode(text);

  it('handles split Unicode, SSE comments and corrections, trusting only the final transcript', async () => {
    const events = [
      ': keep-alive',
      'data: {"type":"transcript.text.delta","delta":"I said 15"}',
      'data: {"type":"transcript.text.delta","delta":" फिर 50"}',
      'data: {"type":"transcript.text.done","text":"I said 15 फिर 50. I didn’t swim."}',
    ].join('\r\n\r\n');
    answer = async () => stream(new ReadableStream({
      start(controller) {
        for (const byte of encode(events)) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }));
    const preview = vi.fn();
    expect(await transcribe(KEY, sound(), undefined, { preview })).toBe('I said 15 फिर 50. I didn’t swim.');
    expect(preview.mock.calls.flat()).toEqual(['I said 15', 'I said 15 फिर 50']);
    expect(sent).toHaveLength(1);
    expect((sent[0].init.body as FormData).get('stream')).toBe('true');
  });

  it('never turns a disconnected stream into a finished note', async () => {
    answer = async () => stream(new ReadableStream({
      start(controller) {
        controller.enqueue(encode('data: {"type":"transcript.text.delta","delta":"I did"}\n\n'));
        controller.close();
      },
    }));
    const preview = vi.fn();
    expect((await failure(transcribe(KEY, sound(), undefined, { preview }))).kind).toBe('http');
    expect(preview).toHaveBeenCalledWith('I did');
    expect(sent).toHaveLength(1);
  });

  it('bounds the wait for the body after the headers arrive', async () => {
    vi.useFakeTimers();
    answer = async () => stream(new ReadableStream({ start() { /* open but stalled */ } }));
    const result = failure(transcribe(KEY, sound(), undefined, { preview: vi.fn() }));
    await vi.advanceTimersByTimeAsync(TRANSCRIBE_TIMEOUT_MS);
    expect((await result).kind).toBe('timeout');
    expect(sent).toHaveLength(1);
  });

  it('does not mistake a request parameter error for an audio rejection', async () => {
    answer = json(400, { error: { param: 'languages', code: 'invalid_request_error' } });
    expect((await failure(transcribe(KEY, sound()))).kind).toBe('http');
    expect(sent).toHaveLength(1);
  });

  it('leaves language detection and punctuation to the service on an explicit alternate pass', async () => {
    await transcribe(KEY, sound(), undefined, { retry: true });
    const body = sent[0].init.body as FormData;
    expect(Array.from(body.keys()).sort()).toEqual(['file', 'model', 'response_format']);
  });
});
