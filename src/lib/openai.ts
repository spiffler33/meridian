import { transcriptStream } from './transcriptStream';

/**
 * OpenAI audio transcription. Saved note reading uses interpretationOpenAI.ts.
 *
 * Like github.ts, this takes the key as a parameter and keeps nothing — no
 * cache, no log, and no error that could carry the key or anything the service
 * said back. A failure is a `kind`, and the words for each kind are written
 * here rather than taken from a response.
 *
 * Nothing in this file decides WHEN to call. Every call sends a recording off
 * the device and is charged by the minute of sound, so that decision belongs to
 * whoever can see the owner's own stop or tap: `src/pulse/openaiSpeech.ts` is
 * the only caller, and `src/pulse/capture.ts` and `KeptRecordings.tsx` are the
 * only two places that reach it.
 */

/** The one host. It is named in `connect-src` in index.html, and nowhere else may be. */
export const OPENAI_ORIGIN = 'https://api.openai.com';

const TRANSCRIPTIONS_URL = `${OPENAI_ORIGIN}/v1/audio/transcriptions`;
const MODELS_URL = `${OPENAI_ORIGIN}/v1/models`;

/**
 * The model for a completed recording in the language it was spoken in.
 *
 * `whisper-1` and the `gpt-4o-*-transcribe` family stop answering on
 * 26 February 2027; this is the one their documentation says to start with.
 */
export const TRANSCRIPTION_MODEL = 'gpt-transcribe';

/** One deadline for the upload and the complete transcript together. */
export const TRANSCRIBE_TIMEOUT_MS = 60_000;

/** A question about a key is small. It does not get to hang a Settings screen. */
export const CHECK_TIMEOUT_MS = 15_000;

/** The service's own ceiling for one file. Capture stops far below it. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/**
 * Why a request did not come back with words.
 *
 * - `auth`      the key was refused (401, 403)
 * - `credit`    the account behind it has nothing left to spend
 * - `ratelimit` asked to slow down
 * - `format`    the file was not accepted as sound (also: a container this file cannot name)
 * - `toolarge`  over the service's size ceiling
 * - `network`   the request never got an answer
 * - `timeout`   it took longer than this app waits
 * - `aborted`   the caller gave up on it
 * - `http`      anything else, including an answer with no words in it
 */
export type OpenAIErrorKind =
  | 'auth'
  | 'credit'
  | 'ratelimit'
  | 'model'
  | 'format'
  | 'toolarge'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'http';

const MESSAGES: Readonly<Record<OpenAIErrorKind, string>> = {
  auth: 'the API key was refused',
  credit: 'the account has no credit',
  ratelimit: 'the service asked to slow down',
  model: 'this key cannot use the transcription model',
  format: 'the recording was not accepted as sound',
  toolarge: 'the recording is larger than the service takes',
  network: 'the service could not be reached',
  timeout: 'the service took too long to answer',
  aborted: 'the request was given up',
  http: 'the service answered with something unexpected',
};

export class OpenAIError extends Error {
  readonly kind: OpenAIErrorKind;
  /** The status the service sent, or 0 when it sent none. Branch on `kind`, never on this. */
  readonly status: number;

  constructor(kind: OpenAIErrorKind, status: number) {
    // Fixed words, by kind. Nothing from the response and nothing from the request.
    super(MESSAGES[kind]);
    this.name = 'OpenAIError';
    this.kind = kind;
    this.status = status;
  }
}

/** A recording as it was made: its bytes, and the media type the recorder gave it. */
export interface Recording {
  blob: Blob;
  mime: string;
}

/**
 * The service reads a file's format from the ending of its name, so each
 * container this app can produce is given the ending the service lists for it.
 */
const ENDINGS: Readonly<Record<string, string>> = {
  'audio/mp4': 'mp4',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/mpeg': 'mp3',
  'audio/flac': 'flac',
};

/** `audio/webm;codecs=opus` is the container `audio/webm`. A media type is a machine-defined string. */
function container(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

/** The name to send a recording under, or null for a container the service is not known to read. */
export function fileNameFor(mime: string): string | null {
  const ending = ENDINGS[container(mime)];
  return ending === undefined ? null : `recording.${ending}`;
}

/**
 * One request, with a limit on how long it may take and a way for the caller
 * to give up on it. Rejects with an `OpenAIError` and nothing else.
 */
async function send<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  consume: (response: Response) => Promise<T>
): Promise<T> {
  if (signal?.aborted) throw new OpenAIError('aborted', 0);
  const control = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    control.abort();
  }, timeoutMs);
  const giveUp = () => control.abort();
  signal?.addEventListener('abort', giveUp, { once: true });
  try {
    // Headers can arrive long before the transcript. Cover the body too,
    // even in clients whose response reader fails to observe abort.
    const cancelled = new Promise<never>((_, reject) => {
      control.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    });
    return await Promise.race([fetch(url, { ...init, signal: control.signal }).then(consume), cancelled]);
  } catch (error) {
    // Whatever was thrown is not looked at: a failed request can describe itself
    // with the address it was sent to, and this app describes it by kind.
    if (timedOut) throw new OpenAIError('timeout', 0);
    if (signal?.aborted) throw new OpenAIError('aborted', 0);
    if (error instanceof OpenAIError) throw error;
    throw new OpenAIError('network', 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', giveUp);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The service's own machine code for a refusal, when it sent one. Never its message. */
async function refusalCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (!isRecord(body) || !isRecord(body.error)) return null;
    const { code, type } = body.error;
    if (typeof code === 'string') return code;
    return typeof type === 'string' ? type : null;
  } catch {
    return null;
  }
}

/** The code the service gives a request it will not serve because the account cannot pay for it. */
const NO_CREDIT = 'insufficient_quota';

async function refusal(response: Response): Promise<OpenAIError> {
  const { status } = response;
  if (status === 401 || status === 403) return new OpenAIError('auth', status);
  if (status === 413) return new OpenAIError('toolarge', status);
  if (status === 429) {
    // Two different things arrive as 429, and the owner can act on only one of
    // them: out of credit is theirs to fix, "slow down" passes by itself.
    return new OpenAIError((await refusalCode(response)) === NO_CREDIT ? 'credit' : 'ratelimit', status);
  }
  if (status === 404) return new OpenAIError('model', status);
  if (status === 415) return new OpenAIError('format', status);
  if (status === 400 || status === 422) {
    // Only a file rejection warrants a second representation of the audio.
    // A bad request option, model or account cannot be repaired by re-uploading.
    const reason = await response.json().catch(() => null);
    const code = reason?.error?.code;
    const param = reason?.error?.param;
    if (code === 'model_not_found' || param === 'model') return new OpenAIError('model', status);
    if (param === 'file' || ['invalid_audio', 'invalid_file_format', 'audio_decode_error', 'unsupported_audio_format'].includes(code)) {
      return new OpenAIError('format', status);
    }
  }
  return new OpenAIError('http', status);
}

/**
 * Turn one finished recording into words.
 *
 * Resolves with exactly what the service returned as the text, trimmed, which
 * may be empty when nothing was said. Rejects with an `OpenAIError`. Makes one
 * request and never a second: trying again is the caller's decision, because
 * it is the caller's money.
 */
export async function transcribe(apiKey: string, recording: Recording, signal?: AbortSignal,
  options: { preview?: (text: string) => void; retry?: boolean } = {}): Promise<string> {
  const name = fileNameFor(recording.mime);
  if (name === null) throw new OpenAIError('format', 0);
  if (recording.blob.size > MAX_UPLOAD_BYTES) throw new OpenAIError('toolarge', 0);

  const form = new FormData();
  form.append('file', new File([recording.blob], name, { type: container(recording.mime) }));
  form.append('model', TRANSCRIPTION_MODEL);
  form.append('response_format', 'json');
  // Fixed context only. Never interpolate a personal glossary, prior draft,
  // habit, contact, calendar or any other content from the device.
  if (!options.retry) {
    form.append('prompt', 'A conversational voice note in Indian English, sometimes switching into Hindi. Preserve the spoken language, natural pauses, self-corrections, numbers, units, times and negations. Use natural punctuation. Do not summarize, translate or add words.');
    form.append('languages[]', 'en');
    form.append('languages[]', 'hi');
  }
  if (options.preview) form.append('stream', 'true');

  return send(
    TRANSCRIPTIONS_URL,
    // No content type of this app's choosing: the browser writes the multipart
    // boundary into it, and a hand-written one would not match the body.
    { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form },
    TRANSCRIBE_TIMEOUT_MS,
    signal,
    async response => {
      if (!response.ok) throw await refusal(response);
      try {
        if (response.headers.get('content-type')?.includes('text/event-stream') && response.body) {
          return await transcriptStream(response.body, text => {
            if (!signal?.aborted) options.preview?.(text);
          });
        }
        const body: unknown = await response.json();
        if (isRecord(body) && typeof body.text === 'string') return body.text.trim();
      } catch {
        // A broken stream or malformed reply is never an acceptable draft.
      }
      throw new OpenAIError('http', response.status);
    }
  );
}

/**
 * What a look at the key found.
 *
 * - `ok`          the service knows the key and the key can see the model
 * - `refused`     the service does not accept the key
 * - `no-model`    the key is accepted and cannot use the transcription model
 * - `unconfirmed` no answer either way: offline, slow, or something else
 */
export type KeyCheck = 'ok' | 'refused' | 'no-model' | 'unconfirmed';

/**
 * Ask the service about a key without spending anything: reading a model's
 * description is not charged. It cannot say whether the account has credit —
 * only a real recording finds that out, and says so when it does.
 */
export async function checkKey(apiKey: string, signal?: AbortSignal): Promise<KeyCheck> {
  let response: Response;
  try {
    response = await send(
      `${MODELS_URL}/${TRANSCRIPTION_MODEL}`,
      { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } },
      CHECK_TIMEOUT_MS,
      signal,
      async response => response
    );
  } catch {
    return 'unconfirmed';
  }
  if (response.ok) return 'ok';
  if (response.status === 401) return 'refused';
  if (response.status === 403 || response.status === 404) return 'no-model';
  return 'unconfirmed';
}
