/**
 * Words from a finished recording, by way of OpenAI and the owner's own key.
 *
 * The first thing in this app that sends a recording off the device, so the
 * rules it runs under are written where it is:
 *
 *   - It runs only while OpenAI is selected and a local key is present.
 *   - It runs on Stop and explicit transcription requests. Never send a
 *     recording on launch, sync, timeout or an interruption.
 *   - Only a specific file rejection allows one alternate encoding. A retry
 *     requested by the owner starts with the original and no language hints.
 *   - What comes back is put in front of the owner to correct. Nothing is a
 *     note until they save it, and a recording is never removed for having been
 *     sent.
 *   - No answer is ever made up. A failure says which kind it was, and the
 *     recording is still there to type out.
 */

import { MAX_UPLOAD_BYTES, OpenAIError, transcribe } from '../lib/openai';
import type { OpenAIErrorKind } from '../lib/openai';
import type { RecordedSound, Transcribed, TranscriptionProvider, Unheard } from './transcription';
import { pulseSetup } from './provider';
import { loadVoiceKey } from './voiceKey';
import { speechFile, toWav } from './wav';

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
    case 'model':
    case 'timeout':
      return kind;
    case 'format':
    case 'toolarge':
    case 'http':
      return 'failed';
  }
}

function kindOf(error: unknown): OpenAIErrorKind {
  return error instanceof OpenAIError ? error.kind : 'http';
}

async function makeWav(sound: RecordedSound, plain = false): Promise<Blob | null> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const prepared = await Promise.race([
      plain
        ? sound.blob.arrayBuffer().then(buffer => toWav(buffer, undefined, sound.durationMs))
        : speechFile(sound.blob, sound.durationMs),
      new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), 3000); }),
    ]);
    return prepared && prepared.size <= MAX_UPLOAD_BYTES ? prepared : null;
  } catch {
    // A device can sometimes play a container but cannot decode it in Web Audio.
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function read(sound: RecordedSound, signal: AbortSignal,
  options: { preview?: (text: string) => void; retry?: boolean } = {}): Promise<Transcribed> {
  let key: string;
  try {
    key = (await pulseSetup()).active === 'openai' ? await loadVoiceKey() : '';
  } catch {
    return { text: null, why: 'failed' };
  }
  if (key.length === 0) return { text: null, why: 'key' };
  // Known to be offline: nothing is sent, so nothing can be half-sent.
  if (navigator.onLine === false) return { text: null, why: 'offline' };

  const original = { blob: sound.blob, mime: sound.mime };
  let file = original;
  // Only the upload copy changes. An explicit second opinion uses the
  // unmodified file and automatic language detection, with no previous text.
  if (!options.retry && sound.mime !== WAV && !signal.aborted) {
    const prepared = await makeWav(sound);
    if (prepared) file = { blob: prepared, mime: WAV };
  }
  let failure: OpenAIErrorKind;
  try {
    if (signal.aborted) return { text: null, why: 'abandoned' };
    return { text: await transcribe(key, file, signal, options) };
  } catch (error) {
    failure = kindOf(error);
  }

  // Only a file refusal permits another encoding. Never retry a lost response.
  if (failure !== 'format' || sound.mime === WAV) return { text: null, why: unheardFor(failure) };
  if (signal.aborted) return { text: null, why: 'abandoned' };
  try {
    const alternate = file === original ? await makeWav(sound, true) : original.blob;
    if (signal.aborted) return { text: null, why: 'abandoned' };
    if (!alternate) return { text: null, why: 'failed' };
    return { text: await transcribe(key, { blob: alternate, mime: file === original ? WAV : original.mime }, signal, options) };
  } catch (error) {
    return { text: null, why: unheardFor(kindOf(error)) };
  }
}

export const openaiSpeech: TranscriptionProvider = {
  id: 'openai',
  label: 'OpenAI',
  privacy:
    'sends each recording to OpenAI when you stop it, using your own API key, and OpenAI sends back the words. ' +
    'it is charged to your OpenAI account by the minute of sound. The first pass includes fixed English and Hindi ' +
    'dictation guidance. No names, notes or labels are added from the journal.',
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
