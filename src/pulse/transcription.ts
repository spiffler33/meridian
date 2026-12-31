/**
 * The boundary between a recording and words.
 *
 * Everything that could turn speech into text goes through `TranscriptionProvider`,
 * and three are shipped: one that does nothing, which is the default; one that
 * asks the browser's own recogniser to listen while the owner records; and one
 * that sends the finished recording to a service (`openaiSpeech.ts`). The last
 * two are off until the owner switches one on, and only one is on at a time.
 *
 * The rule on this side of the boundary is that words only ever come from a
 * provider that actually returned them. Not switched on, not available, an
 * error, silence, an answer that never arrives — all of those are "no
 * transcript", said plainly, with the recording still there to type out.
 *
 * ── Two ways of being a provider ───────────────────────────────────────────
 *
 * `start` is for one that listens to the microphone itself, beside the
 * recorder. `transcribe` is for one that is handed the recording once it is
 * over. A provider has one or the other.
 *
 * A provider with `transcribe` sends a recording off the device, and may be
 * charged for doing it. So what may call it is not left to whoever finds the
 * method: capture's own stop and the "turn into words" control are the only
 * two callers, and each is the owner's tap. What adding another such provider
 * takes:
 *
 *   - its host in `connect-src` in index.html, which names GitHub, Anthropic
 *     and OpenAI and nothing else;
 *   - its key in the `meta` store beside `claudeApiKey`, and nowhere in source;
 *   - `privacy` saying where the sound goes, shown by `CaptureSettings` before
 *     the owner can switch it on;
 *   - off until they do.
 */

import { openaiSpeech } from './openaiSpeech';

/** Whether a provider can be used at this moment. Asked at use time, never at startup. */
export type Availability = { available: true } | { available: false; why: string };

/** What came of listening. `complete` is false when it stopped hearing before the owner stopped talking. */
export type Heard = { text: string; complete: boolean } | null;

export interface TranscriptionSession {
  /** Stop listening and answer with what was heard, or null. Never rejects, and never waits forever. */
  finish: () => Promise<Heard>;
  /** Throw it away. */
  abandon: () => void;
}

/** A finished recording, as this device holds it. */
export interface RecordedSound {
  blob: Blob;
  /** The media type the recorder gave it. */
  mime: string;
  durationMs: number;
}

/**
 * Why a recording came back without words. Each is something the owner can be
 * told plainly, and most are something they can act on.
 *
 * - `offline`   it could not be sent
 * - `key`       there is no key, or the service refused it
 * - `credit`    the account behind the key has nothing left to spend
 * - `busy`      the service is turning requests away for now
 * - `failed`    it was sent and no words came back
 * - `silent`    the service answered, and found nothing said
 * - `abandoned` the owner threw the recording away while it was out
 */
export type Unheard = 'offline' | 'key' | 'credit' | 'busy' | 'failed' | 'silent' | 'abandoned';

/** What came of sending a recording: its words exactly as returned, or the reason there are none. */
export type Transcribed = { text: string } | { text: null; why: Unheard };

export interface TranscriptionProvider {
  id: string;
  /** Names the source of a transcript on screen: "Heard by <label>". */
  label: string;
  /** Where what is said goes, in words the owner can act on. Shown in Settings, and in its register. */
  privacy: string;
  availability: () => Promise<Availability>;
  /** Begin listening to the owner. Null when it could not, or when this provider works from the recording instead. */
  start: () => TranscriptionSession | null;
  /**
   * Turn a finished recording into words. Never rejects.
   *
   * Every call sends the recording off this device and may be charged for. It
   * is for the owner's own stop or tap and nothing else; see the note above.
   */
  transcribe?: (sound: RecordedSound, signal: AbortSignal) => Promise<Transcribed>;
}

/** A provider that works from the finished recording. */
export type RecordingReader = TranscriptionProvider & {
  transcribe: NonNullable<TranscriptionProvider['transcribe']>;
};

export function readsRecordings(provider: TranscriptionProvider): provider is RecordingReader {
  return provider.transcribe !== undefined;
}

/** The default. A recording stays a recording until the owner types it out. */
export const none: TranscriptionProvider = {
  id: 'none',
  label: 'nothing',
  privacy: 'recordings are not turned into words, and nothing you say leaves this device.',
  availability: async () => ({ available: true }),
  start: () => null,
};

// ============================================================================
// The browser's own recogniser
// ============================================================================

/** The parts of the Web Speech API used here. The DOM library does not carry its types. */
interface BrowserRecogniser {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean } & ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type RecogniserConstructor = new () => BrowserRecogniser;

function recogniserConstructor(): RecogniserConstructor | null {
  const scope = window as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  const found = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  return typeof found === 'function' ? (found as RecogniserConstructor) : null;
}

/** How long it gets to answer after being asked to stop. Past this the recording speaks for itself. */
export const LAST_WORDS_MS = 6_000;

/**
 * Recognisers stop on their own at a pause. This many times it is asked to
 * carry on, which covers three minutes of halting speech and still ends if it
 * gives up the moment it is started.
 */
const MAX_RESUMES = 40;

/**
 * The one error that is not the end of it: a pause was too long. The browser
 * stops, and it can be asked to go on. Every other error means it will not.
 */
const PAUSE = 'no-speech';

function listenInBrowser(Recogniser: RecogniserConstructor): TranscriptionSession | null {
  /** Finished stretches, one per run between pauses. */
  const stretches: string[] = [];
  let current = '';
  let wanted = true;
  let failed = false;
  let resumes = 0;
  let running: BrowserRecogniser | null = null;
  let settle: ((heard: Heard) => void) | null = null;

  const answer = (): Heard => {
    const text = [...stretches, current].filter((part) => part.length > 0).join(' ');
    return text.length === 0 ? null : { text, complete: !failed };
  };

  const detach = (recogniser: BrowserRecogniser) => {
    recogniser.onresult = null;
    recogniser.onerror = null;
    recogniser.onend = null;
  };

  const listen = (): boolean => {
    const recogniser = new Recogniser();
    recogniser.lang = navigator.language;
    recogniser.continuous = true;
    // Only what it has settled on. A guess that is still changing is not
    // something to put in front of the owner as what they said.
    recogniser.interimResults = false;
    recogniser.onresult = (event) => {
      const parts: string[] = [];
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal && result.length > 0) parts.push(result[0].transcript.trim());
      }
      current = parts.filter((part) => part.length > 0).join(' ');
    };
    recogniser.onerror = (event) => {
      if (event.error !== PAUSE) failed = true;
    };
    recogniser.onend = () => {
      detach(recogniser);
      running = null;
      stretches.push(current);
      current = '';
      if (!wanted) {
        settle?.(answer());
        return;
      }
      // It stopped and the owner has not.
      resumes += 1;
      if (failed || resumes > MAX_RESUMES || !listen()) failed = true;
    };
    try {
      recogniser.start();
    } catch {
      detach(recogniser);
      return false;
    }
    running = recogniser;
    return true;
  };

  if (!listen()) return null;

  return {
    finish: () => {
      wanted = false;
      const recogniser = running;
      // Already ended by itself, or already asked: what there is, is all there is.
      if (recogniser === null) return Promise.resolve(answer());
      return new Promise<Heard>((resolve) => {
        const timer = window.setTimeout(() => {
          failed = true;
          detach(recogniser);
          recogniser.abort();
          resolve(answer());
        }, LAST_WORDS_MS);
        settle = (heard) => {
          window.clearTimeout(timer);
          resolve(heard);
        };
        try {
          recogniser.stop();
        } catch {
          // It would not even be asked. What it has said so far is what there is.
          settle(answer());
        }
      });
    },
    abandon: () => {
      wanted = false;
      if (running === null) return;
      detach(running);
      running.abort();
      running = null;
    },
  };
}

/**
 * The recogniser built into the browser.
 *
 * It listens to the microphone itself, beside the recorder. Where a device lets
 * only one of the two have it, the recording is what tells the owner so: it
 * ends as interrupted, and is kept.
 */
export const browserSpeech: TranscriptionProvider = {
  id: 'browser-speech',
  label: 'this browser’s recogniser',
  privacy:
    'uses the speech recogniser built into this browser. while you record, the browser may send what you say ' +
    'to the company that makes it, to be turned into words there. meridian cannot see or limit what that company ' +
    'does with it.',
  availability: async () =>
    recogniserConstructor() === null
      ? { available: false, why: 'this browser has no speech recogniser.' }
      : { available: true },
  start: () => {
    const Recogniser = recogniserConstructor();
    return Recogniser === null ? null : listenInBrowser(Recogniser);
  },
};

export { openaiSpeech };

/** Everything that can be chosen, the default first. */
export const PROVIDERS: readonly TranscriptionProvider[] = [none, browserSpeech, openaiSpeech];
