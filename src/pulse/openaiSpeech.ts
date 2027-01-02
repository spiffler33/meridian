/**
 * Words from a finished recording, by way of OpenAI and the owner's own key.
 *
 * The first thing in this app that sends a recording off the device, so the
 * rules it runs under are written where it is:
 *
 *   - It runs only while OpenAI is selected and a local key is present.
 *   - It is called from exactly two places, and both are the owner's own hand:
 *     stopping a recording they started with the sheet still open, and tapping
 *     "turn into words" on a recording that is waiting. Not on a timer, not on
 *     opening the app, not on a sync, not for a recording that ended by itself
 *     while they were away.
 *   - A recording is sent once per tap. The single exception costs nothing: a
 *     file the service REFUSED as sound was not charged for, so it is offered
 *     once more as plain WAV (see wav.ts). Nothing else is ever tried again by
 *     itself — not a timeout, not a busy service, not a lost connection.
 *   - What comes back is put in front of the owner to correct. Nothing is a
 *     note until they save it, and a recording is never removed for having been
 *     sent.
 *   - No answer is ever made up. A failure says which kind it was, and the
 *     recording is still there to type out.
 */

import { OpenAIError, transcribe } from '../lib/openai';
import type { OpenAIErrorKind } from '../lib/openai';
import type { RecordedSound, Transcribed, TranscriptionProvider, Unheard } from './transcription';
import { pulseSetup } from './provider';
import { loadVoiceKey } from './voiceKey';
import { toWav } from './wav';

const WAV = 'audio/wav';

function unheardFor(kind: OpenAIErrorKind): Unheard {
  switch (kind) {
    case 'auth':
      return 'key';
    case 'credit':
      return 'credit';
    case 'ratelimit':
      return 'busy';
    case 'network':
      return 'offline';
    case 'aborted':
      return 'abandoned';
    case 'timeout':
    case 'format':
    case 'toolarge':
    case 'http':
      return 'failed';
  }
}

function kindOf(error: unknown): OpenAIErrorKind {
  return error instanceof OpenAIError ? error.kind : 'http';
}

async function read(sound: RecordedSound, signal: AbortSignal): Promise<Transcribed> {
  let key: string;
  try {
    key = (await pulseSetup()).active === 'openai' ? await loadVoiceKey() : '';
  } catch {
    return { text: null, why: 'failed' };
  }
  if (key.length === 0) return { text: null, why: 'key' };
  // Known to be offline: nothing is sent, so nothing can be half-sent.
  if (navigator.onLine === false) return { text: null, why: 'offline' };

  let failure: OpenAIErrorKind;
  try {
    return { text: await transcribe(key, { blob: sound.blob, mime: sound.mime }, signal) };
  } catch (error) {
    failure = kindOf(error);
  }

  // Refused as sound, and so not charged for. Offered once more in the plainest
  // form there is; if that is refused too, that is the answer.
  if (failure !== 'format' || sound.mime === WAV) return { text: null, why: unheardFor(failure) };
  let plain: Blob;
  try {
    plain = await toWav(await sound.blob.arrayBuffer());
  } catch {
    return { text: null, why: 'failed' };
  }
  try {
    return { text: await transcribe(key, { blob: plain, mime: WAV }, signal) };
  } catch (error) {
    return { text: null, why: unheardFor(kindOf(error)) };
  }
}

export const openaiSpeech: TranscriptionProvider = {
  id: 'openai',
  label: 'OpenAI',
  privacy:
    'sends each recording to OpenAI when you stop it, using your own API key, and OpenAI sends back the words. ' +
    'it is charged to your OpenAI account by the minute of sound. meridian sends the recording and nothing ' +
    'else with it: no note, no name, nothing from the journal.',
  availability: async () => {
    try {
      if ((await loadVoiceKey()).length > 0) return { available: true };
    } catch {
      return { available: false, why: 'this device cannot read its saved key right now.' };
    }
    return { available: false, why: 'add an OpenAI API key first.' };
  },
  // It works from the finished recording, so there is nothing to listen with.
  start: () => null,
  transcribe: read,
};
