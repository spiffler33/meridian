/**
 * Playing a recording back.
 *
 * Through Web Audio, not an `<audio>` element. This page's Content-Security-
 * Policy names no `media-src`, so media falls to `default-src 'self'` and a
 * `blob:` address — the only kind a recording held on the device can have — is
 * refused: the element shows its controls and plays nothing. That is the policy
 * doing its job, and a recovery list is not a reason to widen it. Decoding the
 * bytes here asks for no address at all, so there is nothing to refuse, and no
 * object URL left behind to revoke.
 *
 * Measured in Chromium against the production policy: `blob:` in an `<audio>`
 * is blocked, and `decodeAudioData` plays the same recording, including one cut
 * off part-way.
 */

export interface Playback {
  pause: () => void;
  resume: () => void;
  /** Stop and let go of the audio hardware. Safe to call twice. */
  stop: () => void;
  /** Milliseconds played so far. Stands still while paused. */
  position: () => number;
}

/** Safari's way to say what a page's sound is for. Not in the DOM library yet. */
interface AudioSessionHolder {
  audioSession?: { type: string };
}

/**
 * On an iPhone, Web Audio follows the ring switch and is silent when it is off,
 * where a voice memo is not. Asking for `playback` makes this one a voice memo.
 */
function speakAloud(aloud: boolean): void {
  const session = (navigator as AudioSessionHolder).audioSession;
  if (session === undefined) return;
  try {
    session.type = aloud ? 'playback' : 'auto';
  } catch {
    // Not a type this version knows. The ring switch decides, as before.
  }
}

/**
 * Play one recording. Call it from the owner's tap: a phone gives sound only to
 * a page that has just been touched, which is why the context is opened before
 * anything is waited for.
 *
 * Rejects when the sound cannot be read or decoded.
 */
export async function play(
  load: () => Promise<ArrayBuffer>,
  onEnd: () => void,
  signal: AbortSignal
): Promise<Playback | null> {
  const context = new AudioContext();
  speakAloud(true);
  void context.resume().catch(() => undefined);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    speakAloud(false);
    void context.close().catch(() => undefined);
  };

  let sound: AudioBuffer;
  try {
    sound = await context.decodeAudioData(await load());
  } catch (error) {
    close();
    throw error;
  }
  if (signal.aborted) {
    close();
    return null;
  }

  const source = context.createBufferSource();
  source.buffer = sound;
  source.connect(context.destination);
  source.onended = () => {
    if (closed) return;
    close();
    onEnd();
  };
  const startedAt = context.currentTime;
  source.start();

  return {
    pause: () => void context.suspend().catch(() => undefined),
    resume: () => void context.resume().catch(() => undefined),
    stop: () => {
      if (closed) return;
      source.onended = null;
      source.stop();
      close();
    },
    position: () => Math.max(0, (context.currentTime - startedAt) * 1000),
  };
}
