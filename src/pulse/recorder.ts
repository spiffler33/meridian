/**
 * The microphone, from the owner's tap to its release.
 *
 * Nothing here runs until `startRecorder` is called, and that is only ever
 * called because the owner tapped something: no permission is asked for at
 * startup, no stream is held open between recordings, and there is no path on
 * which a recording ends and its track does not.
 *
 * That last part is one function, `release`. Every ending goes through it — a
 * stop, a cancel, an error, a call coming in, the app leaving the screen, the
 * limits — and it runs in the same turn that decides to end, before anything is
 * waited for. A phone may suspend this page a moment later, and a track still
 * live at that point is a microphone left on.
 *
 * What it hands over is sound and how long it lasted. Whether there were words
 * in it is not something this file could know.
 */

import { MAX_RECORDING_BYTES, MAX_RECORDING_MS, MUTE_GRACE_MS, PIECE_MS } from './limits';
import type { RefusalReason, StopReason } from './machine';

/** Leave room for the consonants that distinguish numbers and names. */
const BITS_PER_SECOND = 96_000;

/** How long a recorder gets to hand over its last piece before the recording ends without it. */
const LAST_PIECE_MS = 4_500;

/** Tried in this order. The first is what an iPhone records; the rest are everyone else. */
const MIME_CANDIDATES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

export type RecordingSupport = { ok: true; mime: string } | { ok: false; reason: 'insecure' | 'unsupported' };

/** What this browser can record into, or why it cannot. A property of the moment: asked on the tap, never cached. */
export function recordingSupport(): RecordingSupport {
  // An insecure origin has no `mediaDevices` at all, so this has to be asked
  // first or it would be reported as an old browser.
  if (!window.isSecureContext) return { ok: false, reason: 'insecure' };
  const devices: MediaDevices | undefined = navigator.mediaDevices;
  if (typeof devices?.getUserMedia !== 'function' || typeof window.MediaRecorder !== 'function') {
    return { ok: false, reason: 'unsupported' };
  }
  const mime = MIME_CANDIDATES.find((candidate) => window.MediaRecorder.isTypeSupported(candidate));
  return mime === undefined ? { ok: false, reason: 'unsupported' } : { ok: true, mime };
}

export interface RecorderEvents {
  /** The next piece of sound, in order, and how long the recording is at that point. */
  onPiece: (piece: Blob, durationMs: number) => void;
  /** It is over and every track is released. Called exactly once, unless the recording was abandoned. */
  onEnd: (end: { why: StopReason; durationMs: number }) => void;
}

export interface Recorder {
  mime: string;
  /** Finish: the last piece is handed over, then `onEnd`. Safe to call twice. */
  stop: () => void;
  /** Drop it. The microphone is released and nothing further is handed over. */
  abandon: () => void;
}

export type RecorderStart =
  | { ok: true; recorder: Recorder }
  /** `abandoned` when the owner moved on before the browser answered. */
  | { ok: false; reason: RefusalReason | 'abandoned' };

/**
 * Ask for the microphone and record.
 *
 * `signal` covers the wait for the browser's own prompt, which can last as long
 * as the owner likes. If they type instead, or close the sheet, and only then
 * is the permission granted, the stream is released the moment it arrives.
 */
export async function startRecorder(events: RecorderEvents, signal: AbortSignal): Promise<RecorderStart> {
  const support = recordingSupport();
  if (!support.ok) return support;

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: { ideal: 1 }, noiseSuppression: { ideal: true }, autoGainControl: { ideal: true } },
    });
  } catch (error) {
    return { ok: false, reason: signal.aborted ? 'abandoned' : await refusalFor(error) };
  }

  if (signal.aborted) {
    stopTracks(stream);
    return { ok: false, reason: 'abandoned' };
  }
  // Granted while the app was off the screen. Recording what nobody is looking
  // at is not what the tap asked for.
  if (document.visibilityState === 'hidden') {
    stopTracks(stream);
    return { ok: false, reason: 'mic-failed' };
  }

  try {
    return { ok: true, recorder: run(stream, support.mime, events) };
  } catch (error) {
    stopTracks(stream);
    return { ok: false, reason: errorName(error) === 'NotSupportedError' ? 'unsupported' : 'mic-failed' };
  }
}

function run(stream: MediaStream, mime: string, events: RecorderEvents): Recorder {
  const tracks = stream.getAudioTracks();
  const media = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: BITS_PER_SECOND });

  let why: StopReason | null = null;
  let durationMs = 0;
  let bytes = 0;
  let over = false;
  let lastPieceTimer = 0;
  let muteTimer = 0;

  const elapsed = () => performance.now() - startedAt;

  /** Let go of everything that listens. Runs once, at the first decision to end. */
  const release = () => {
    window.clearTimeout(limit);
    window.clearTimeout(muteTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
    for (const track of tracks) {
      track.onended = null;
      track.onmute = null;
      track.onunmute = null;
    }
    stopTracks(stream);
    awake.release();
  };

  /** Decide to end. The microphone goes now; the last piece follows when the recorder has it. */
  const finish = (reason: StopReason) => {
    if (why !== null) return;
    why = reason;
    durationMs = elapsed();
    if (media.state !== 'inactive') {
      try {
        media.stop();
      } catch {
        // It stopped itself in between. Its last piece is on the way, or is not.
      }
    }
    release();
    // A watchdog is not a final data event. Keep the chunks available for
    // replay, but never send them as if the browser confirmed the ending.
    lastPieceTimer = window.setTimeout(() => {
      if (why === 'stopped' || why === 'too-long') why = 'incomplete';
      end();
    }, LAST_PIECE_MS);
  };

  const end = () => {
    if (over) return;
    over = true;
    window.clearTimeout(lastPieceTimer);
    media.ondataavailable = null;
    media.onstop = null;
    media.onerror = null;
    events.onEnd({ why: why ?? 'interrupted', durationMs });
  };

  const abandon = () => {
    if (over) return;
    over = true;
    window.clearTimeout(lastPieceTimer);
    media.ondataavailable = null;
    media.onstop = null;
    media.onerror = null;
    if (why === null) {
      why = 'stopped';
      if (media.state !== 'inactive') {
        try {
          media.stop();
        } catch {
          // Already stopped.
        }
      }
      release();
    }
  };

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') finish('hidden');
  };
  const onPageHide = () => finish('hidden');

  media.ondataavailable = (event) => {
    if (event.data.size === 0) return;
    bytes += event.data.size;
    events.onPiece(event.data, why === null ? elapsed() : durationMs);
    if (bytes >= MAX_RECORDING_BYTES) finish('too-big');
    // The timer below is the rule; this is for a machine that slept through it.
    else if (elapsed() >= MAX_RECORDING_MS) finish('too-long');
  };
  media.onstop = () => {
    // Without a decision of ours the browser ended it: every track went away.
    if (why === null) finish('interrupted');
    end();
  };
  media.onerror = () => {
    if (why === 'stopped' || why === 'too-long') why = 'incomplete';
    else finish('recorder-failed');
  };
  for (const track of tracks) {
    // The device is gone: a headset unplugged, permission withdrawn.
    track.onended = () => finish('interrupted');
    // Something else has the microphone. A call keeps it, and what would be
    // recorded from there on is silence with a clock on it. A moment's quiet
    // while a phone rearranges its sound is not that, so it gets that moment.
    track.onmute = () => {
      window.clearTimeout(muteTimer);
      muteTimer = window.setTimeout(() => finish('interrupted'), MUTE_GRACE_MS);
    };
    track.onunmute = () => window.clearTimeout(muteTimer);
  }

  const startedAt = performance.now();
  media.start(PIECE_MS);

  const limit = window.setTimeout(() => finish('too-long'), MAX_RECORDING_MS);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);
  const awake = stayAwake();

  return { mime: media.mimeType || mime, stop: () => finish('stopped'), abandon };
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/**
 * Keep the screen on while something is being said. A phone left alone locks
 * itself in half a minute, which takes the app off the screen and the
 * microphone with it. Best effort: without it the recording ends early and says
 * so.
 */
function stayAwake(): { release: () => void } {
  const wakeLock: WakeLock | undefined = navigator.wakeLock;
  let wanted = true;
  let held: WakeLockSentinel | null = null;
  wakeLock?.request('screen').then(
    (sentinel) => {
      if (wanted) held = sentinel;
      else void sentinel.release().catch(() => undefined);
    },
    () => undefined
  );
  return {
    release: () => {
      wanted = false;
      void held?.release().catch(() => undefined);
      held = null;
    },
  };
}

function errorName(error: unknown): string {
  const name = (error as { name?: unknown } | null)?.name;
  return typeof name === 'string' ? name : '';
}

/**
 * Why the browser said no, from the names the specification gives. Never from
 * the message, which is written for people and differs between browsers.
 */
async function refusalFor(error: unknown): Promise<RefusalReason> {
  switch (errorName(error)) {
    case 'NotAllowedError':
    case 'SecurityError':
      return refusedPermission();
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'no-device';
    case 'NotReadableError':
    case 'AbortError':
      return 'busy';
    default:
      return 'mic-failed';
  }
}

/**
 * Turned down for good, or only closed? The error is the same for both. Where
 * the browser will say how the permission stands, "blocked" is something to
 * change in its settings and "dismissed" is something to be asked again.
 */
async function refusedPermission(): Promise<RefusalReason> {
  try {
    const { state } = await navigator.permissions.query({ name: 'microphone' });
    if (state === 'denied') return 'blocked';
    if (state === 'prompt') return 'dismissed';
  } catch {
    // Not every browser answers for the microphone.
  }
  return 'not-allowed';
}
