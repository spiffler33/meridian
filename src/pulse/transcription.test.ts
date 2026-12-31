/**
 * The boundary between sound and words, against a fake recogniser.
 *
 * What is being protected is one sentence on the screen: "Heard by this
 * browser's recogniser". Everything here is about when that may be said, and
 * every other case is a null — no words, no guess, no stand-in.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getMeta, setMeta } from '../lib/db';
import { FakeRecogniser, installRecogniser } from './fakes';
import { chooseProvider, chosenProvider } from './settings';
import { browserSpeech, LAST_WORDS_MS, none, openaiSpeech, PROVIDERS, readsRecordings } from './transcription';
import type { TranscriptionSession } from './transcription';

let remove: () => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  remove = installRecogniser();
});

afterEach(() => {
  remove();
  vi.useRealTimers();
});

const recogniser = () => {
  const made = FakeRecogniser.made.at(-1);
  if (made === undefined) throw new Error('nothing is listening');
  return made;
};

function listen(): TranscriptionSession {
  const session = browserSpeech.start();
  if (session === null) throw new Error('it did not start');
  return session;
}

/** Ask for the answer and let the recogniser give its last results first, as it does. */
async function finish(session: TranscriptionSession, lastWords?: readonly string[]) {
  const answer = session.finish();
  if (lastWords !== undefined) recogniser().settle(lastWords);
  if (recogniser().running) recogniser().end();
  return answer;
}

describe('what ships', () => {
  it('is three providers, and the first and default one does nothing at all', async () => {
    // Pinned on purpose. A fourth would be another place a voice can go, and
    // that is the owner's decision, not something a list quietly grows.
    expect(PROVIDERS.map((provider) => provider.id)).toEqual(['none', 'browser-speech', 'openai']);
    expect(none.start()).toBeNull();
    expect(FakeRecogniser.made).toHaveLength(0);
  });

  it('has one way of being a provider each: listening beside the recorder, or reading the recording after', () => {
    expect(readsRecordings(none)).toBe(false);
    expect(readsRecordings(browserSpeech)).toBe(false);
    expect(readsRecordings(openaiSpeech)).toBe(true);
    // The one that is sent the recording never touches the microphone.
    expect(openaiSpeech.start()).toBeNull();
    expect(FakeRecogniser.made).toHaveLength(0);
  });

  it('never describes sending a recording to a service as local or private either', () => {
    expect(openaiSpeech.privacy).toContain('sends each recording to OpenAI');
    for (const claim of ['on-device', 'on this device', 'private', 'locally', 'never leaves']) {
      expect(openaiSpeech.privacy.toLowerCase()).not.toContain(claim);
    }
  });

  it('never describes the browser\'s recogniser as local or private', () => {
    // The sentence is the whole of the consent, so what it must say is pinned,
    // and so is what it must not.
    expect(browserSpeech.privacy).toContain('may send what you say to the company that makes it');
    for (const claim of ['on-device', 'on this device', 'private', 'locally', 'never leaves']) {
      expect(browserSpeech.privacy.toLowerCase()).not.toContain(claim);
    }
  });
});

describe('whether it can be used', () => {
  it('is asked when it is needed, and answered from what the browser has right now', async () => {
    expect(await browserSpeech.availability()).toEqual({ available: true });
    remove();
    remove = () => undefined;
    expect((await browserSpeech.availability()).available).toBe(false);
    expect(browserSpeech.start()).toBeNull();
  });

  it('asking does not start anything', async () => {
    await browserSpeech.availability();
    expect(FakeRecogniser.made).toHaveLength(0);
  });
});

describe('what it heard', () => {
  it('is the words it settled on, whole and in order', async () => {
    const session = listen();
    expect(recogniser()).toMatchObject({ continuous: true, interimResults: false });
    recogniser().settle(['the gate is open']);
    recogniser().settle(['the gate is open', ' and the dog is out']);
    expect(await finish(session)).toEqual({ text: 'the gate is open and the dog is out', complete: true });
  });

  it('includes what it only settles on after being asked to stop', async () => {
    const session = listen();
    recogniser().settle(['the gate']);
    expect(await finish(session, ['the gate is open'])).toEqual({ text: 'the gate is open', complete: true });
  });

  it('leaves out a guess it never settled on', async () => {
    const session = listen();
    recogniser().settle(['the gate is open'], 'and the fog is doubt');
    expect(await finish(session)).toEqual({ text: 'the gate is open', complete: true });
  });

  it('carries on across a pause without repeating or losing what came before it', async () => {
    const session = listen();
    recogniser().settle(['the gate is open']);
    recogniser().fail('no-speech');
    recogniser().end();
    expect(FakeRecogniser.made).toHaveLength(2);
    recogniser().settle(['the dog is out']);
    expect(await finish(session)).toEqual({ text: 'the gate is open the dog is out', complete: true });
  });
});

describe('when there are no words', () => {
  it('says so, rather than anything else', async () => {
    expect(await finish(listen())).toBeNull();

    const quiet = listen();
    recogniser().settle(['', '  ']);
    expect(await finish(quiet)).toBeNull();
  });

  it.each(['not-allowed', 'service-not-allowed', 'network', 'audio-capture', 'language-not-supported'])(
    'treats %s as the end of it and does not try again',
    async (error) => {
      const session = listen();
      recogniser().fail(error);
      recogniser().end();
      expect(FakeRecogniser.made).toHaveLength(1);
      expect(await session.finish()).toBeNull();
    }
  );

  it('keeps what it heard before it broke, and says the end is missing', async () => {
    const session = listen();
    recogniser().settle(['the gate is open']);
    recogniser().fail('network');
    recogniser().end();
    expect(await session.finish()).toEqual({ text: 'the gate is open', complete: false });
  });

  it('does not wait forever for one that never answers', async () => {
    const session = listen();
    recogniser().settle(['the gate is open']);
    const answer = session.finish();
    await vi.advanceTimersByTimeAsync(LAST_WORDS_MS);
    expect(await answer).toEqual({ text: 'the gate is open', complete: false });
    expect(recogniser().aborted).toBe(1);
  });

  it('gives up on one that stops the moment it is started', async () => {
    const session = listen();
    for (let turn = 0; turn < 200 && recogniser().running; turn += 1) recogniser().end();
    expect(FakeRecogniser.made.length).toBeLessThan(60);
    expect(await session.finish()).toBeNull();
  });

  it('is null when it will not start', () => {
    FakeRecogniser.failToStart = new DOMException('already started', 'InvalidStateError');
    expect(browserSpeech.start()).toBeNull();
  });
});

describe('throwing it away', () => {
  it('stops listening at once and does not begin again', () => {
    const session = listen();
    const first = recogniser();
    session.abandon();
    session.abandon();
    expect(first.aborted).toBe(1);
    expect(first.running).toBe(false);
    first.end();
    expect(FakeRecogniser.made).toHaveLength(1);
  });
});

describe('the owner\'s choice', () => {
  beforeEach(() => vi.useRealTimers());

  afterEach(async () => {
    await closeDb();
    for (const name of ['meridian', 'meridian-capture']) {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
        request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
      });
    }
  });

  it('is off until it is made, and stays made', async () => {
    expect(await chosenProvider()).toBe(none);
    await chooseProvider(browserSpeech);
    expect(await chosenProvider()).toBe(browserSpeech);
    expect(await getMeta('pulse:transcription')).toBe('browser-speech');
    await chooseProvider(none);
    expect(await chosenProvider()).toBe(none);
  });

  it('is off for a value this build does not know', async () => {
    await setMeta('pulse:transcription', 'a-service-from-the-future');
    expect(await chosenProvider()).toBe(none);
    await setMeta('pulse:transcription', { on: true });
    expect(await chosenProvider()).toBe(none);
  });
});
