/**
 * The recorder against a fake microphone.
 *
 * One claim runs through the whole file: however a recording ends, its track is
 * no longer live by the time anything else is told about it. The rest is which
 * plain reason the owner gets, and that sound already recorded is handed over
 * rather than dropped with the microphone.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeMediaRecorder, installMicrophone, setVisible } from './fakes';
import type { Microphone, MicrophoneOptions } from './fakes';
import { MAX_RECORDING_BYTES, MAX_RECORDING_MS, MUTE_GRACE_MS, PIECE_MS } from './limits';
import { recordingSupport, startRecorder } from './recorder';
import type { Recorder } from './recorder';

let microphone: Microphone;

function install(options?: MicrophoneOptions) {
  microphone?.uninstall();
  microphone = installMicrophone(options);
}

beforeEach(() => {
  // Everything with a clock in it, so three minutes take no time.
  vi.useFakeTimers({
    toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  });
  install();
});

afterEach(() => {
  setVisible(true);
  microphone.uninstall();
  vi.useRealTimers();
});

async function sizes(pieces: readonly Blob[]): Promise<number[][]> {
  return Promise.all(pieces.map(async (piece) => Array.from(new Uint8Array(await piece.arrayBuffer()))));
}

async function begin(signal = new AbortController().signal) {
  const pieces: Blob[] = [];
  const durations: number[] = [];
  const onEnd = vi.fn();
  const start = await startRecorder(
    {
      onPiece: (piece, durationMs) => {
        pieces.push(piece);
        durations.push(durationMs);
      },
      onEnd,
    },
    signal
  );
  return { start, pieces, durations, onEnd };
}

/** A recording that is under way, or a failed test. */
async function recording() {
  const { start, ...rest } = await begin();
  if (!start.ok) throw new Error(`it did not start: ${start.reason}`);
  return { recorder: start.recorder as Recorder, ...rest };
}

describe('what this browser can do', () => {
  it('takes the first format it supports, in the order they are preferred', () => {
    install({ supported: ['audio/webm', 'audio/mp4'] });
    expect(recordingSupport()).toEqual({ ok: true, mime: 'audio/mp4' });
    install({ supported: ['audio/webm', 'audio/webm;codecs=opus'] });
    expect(recordingSupport()).toEqual({ ok: true, mime: 'audio/webm;codecs=opus' });
    install({ supported: ['audio/ogg;codecs=opus'] });
    expect(recordingSupport()).toEqual({ ok: true, mime: 'audio/ogg;codecs=opus' });
  });

  it('says an insecure page is insecure, not that the browser is old', () => {
    install({ secure: false });
    Reflect.deleteProperty(navigator, 'mediaDevices');
    expect(recordingSupport()).toEqual({ ok: false, reason: 'insecure' });
  });

  it('is unsupported without a way to ask, a way to record, or a format to record in', () => {
    install({ supported: [] });
    expect(recordingSupport()).toEqual({ ok: false, reason: 'unsupported' });

    install();
    Object.defineProperty(window, 'MediaRecorder', { value: undefined, configurable: true });
    expect(recordingSupport()).toEqual({ ok: false, reason: 'unsupported' });

    install();
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
    expect(recordingSupport()).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('does not ask for a microphone it could do nothing with', async () => {
    install({ supported: [] });
    const { start } = await begin();
    expect(start).toEqual({ ok: false, reason: 'unsupported' });
    expect(microphone.asked()).toBe(0);
  });
});

describe('when the microphone does not start', () => {
  it.each([
    ['blocked in settings', 'NotAllowedError', 'denied', 'blocked'],
    ['a prompt closed without an answer', 'NotAllowedError', 'prompt', 'dismissed'],
    ['refused below the browser', 'NotAllowedError', 'granted', 'not-allowed'],
    ['refused by policy', 'SecurityError', 'denied', 'blocked'],
  ] as const)('tells %s apart', async (_case, name, permission, reason) => {
    install({ permission });
    microphone.refuse(name);
    const { start, onEnd } = await begin();
    expect(start).toEqual({ ok: false, reason });
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('does not guess which it was where the browser will not say', async () => {
    microphone.refuse('NotAllowedError');
    expect((await begin()).start).toEqual({ ok: false, reason: 'not-allowed' });
  });

  it.each([
    ['NotFoundError', 'no-device'],
    ['NotReadableError', 'busy'],
    ['AbortError', 'busy'],
    ['SomethingNew', 'mic-failed'],
  ] as const)('gives %s its own reason', async (name, reason) => {
    microphone.refuse(name);
    expect((await begin()).start).toEqual({ ok: false, reason });
  });

  it('releases a stream it was given and could not record', async () => {
    FakeMediaRecorder.failToMake = new DOMException('no such codec', 'NotSupportedError');
    expect((await begin()).start).toEqual({ ok: false, reason: 'unsupported' });
    expect(microphone.streams).toHaveLength(1);
    expect(microphone.released()).toBe(true);

    install();
    FakeMediaRecorder.failToStart = new DOMException('busy', 'UnknownError');
    expect((await begin()).start).toEqual({ ok: false, reason: 'mic-failed' });
    expect(microphone.released()).toBe(true);
  });

  it('releases a stream that is granted after the owner has moved on', async () => {
    const prompt = microphone.holdPrompt();
    const moved = new AbortController();
    const waiting = begin(moved.signal);
    moved.abort();
    prompt.allow();

    expect((await waiting).start).toEqual({ ok: false, reason: 'abandoned' });
    expect(microphone.streams).toHaveLength(1);
    expect(microphone.released()).toBe(true);
    expect(FakeMediaRecorder.made).toHaveLength(0);
  });

  it('does not begin recording a page that is off the screen', async () => {
    const prompt = microphone.holdPrompt();
    const waiting = begin();
    setVisible(false);
    prompt.allow();

    expect((await waiting).start).toEqual({ ok: false, reason: 'mic-failed' });
    expect(microphone.released()).toBe(true);
  });
});

describe('recording', () => {
  it('hands over its pieces in order, the last one after it is stopped', async () => {
    const { recorder, pieces, durations, onEnd } = await recording();
    const media = microphone.recorder();
    expect(media.timeslice).toBe(PIECE_MS);

    await vi.advanceTimersByTimeAsync(2_000);
    media.hear(1, 2);
    await vi.advanceTimersByTimeAsync(2_000);
    media.hear(3);
    await vi.advanceTimersByTimeAsync(500);
    media.lastPiece = [4, 5];
    recorder.stop();
    expect(onEnd).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(await sizes(pieces)).toEqual([[1, 2], [3], [4, 5]]);
    expect(durations).toEqual([2_000, 4_000, 4_500]);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith({ why: 'stopped', durationMs: 4_500 });
  });

  it('does not hand over a piece with nothing in it', async () => {
    const { recorder, pieces, onEnd } = await recording();
    recorder.stop();
    await vi.advanceTimersByTimeAsync(1);
    expect(pieces).toEqual([]);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('ends once, whatever ends it a second time', async () => {
    const { recorder, onEnd } = await recording();
    recorder.stop();
    recorder.stop();
    microphone.streams[0].track.end();
    setVisible(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({ why: 'stopped' }));
  });

  it.each([1999, 2001, 2500])('keeps a final piece arriving %ims after Stop', async (delay) => {
    FakeMediaRecorder.neverStops = true;
    const { recorder, pieces, onEnd } = await recording();
    const media = microphone.recorder();
    media.hear(1);
    recorder.stop();
    expect(microphone.released()).toBe(true);
    await vi.advanceTimersByTimeAsync(delay);
    expect(onEnd).not.toHaveBeenCalled();
    media.hear(2);
    media.onstop?.();
    expect(await sizes(pieces)).toEqual([[1],[2]]);
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({why:'stopped'}));
  });

  it('ends without a recorder that never says it has stopped', async () => {
    FakeMediaRecorder.neverStops = true;
    const { recorder, pieces, onEnd } = await recording();
    microphone.recorder().hear(1);
    recorder.stop();
    expect(microphone.released()).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({why:"incomplete"}));
    expect(pieces).toHaveLength(1);
  });
});

describe('every way a recording can end releases the microphone in the same turn', () => {
  type Ending = [string, string, (recorder: Recorder) => void];
  const endings: Ending[] = [
    ['the owner stops it', 'stopped', (recorder) => recorder.stop()],
    ['the device goes away', 'interrupted', () => microphone.streams[0].track.end()],
    ['the app leaves the screen', 'hidden', () => setVisible(false)],
    ['the page is put away', 'hidden', () => void window.dispatchEvent(new Event('pagehide'))],
    ['the recorder breaks', 'recorder-failed', () => microphone.recorder().fail()],
  ];

  it.each(endings)('when %s', async (_case, why, end) => {
    const { recorder, pieces, onEnd } = await recording();
    microphone.recorder().hear(1);
    microphone.recorder().lastPiece = [2];
    expect(microphone.released()).toBe(false);

    end(recorder);

    // Now, and not after the recorder has finished: a phone may suspend the
    // page before that, with the microphone still on.
    expect(microphone.released()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    // What had been said is handed over, not dropped with the track.
    expect(pieces).toHaveLength(2);
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({ why }));
  });

  it('when a call takes the microphone and keeps it', async () => {
    const { pieces, onEnd } = await recording();
    microphone.recorder().hear(1);
    microphone.streams[0].track.mute();
    await vi.advanceTimersByTimeAsync(MUTE_GRACE_MS - 1);
    expect(microphone.released()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(microphone.released()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(pieces).toHaveLength(1);
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({ why: 'interrupted' }));
  });

  it('but not when the microphone only goes quiet for a moment', async () => {
    const { recorder, onEnd } = await recording();
    const [{ track }] = microphone.streams;
    for (let blink = 0; blink < 3; blink += 1) {
      track.mute();
      await vi.advanceTimersByTimeAsync(MUTE_GRACE_MS - 1);
      track.unmute();
      await vi.advanceTimersByTimeAsync(MUTE_GRACE_MS * 2);
    }
    expect(microphone.released()).toBe(false);
    expect(onEnd).not.toHaveBeenCalled();
    recorder.stop();
    await vi.advanceTimersByTimeAsync(MUTE_GRACE_MS * 2);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('when three minutes are up, and not before', async () => {
    const { onEnd } = await recording();
    await vi.advanceTimersByTimeAsync(MAX_RECORDING_MS - 1);
    expect(microphone.released()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(microphone.released()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(onEnd).toHaveBeenCalledWith({ why: 'too-long', durationMs: MAX_RECORDING_MS });
  });

  it('when three minutes are up on a machine whose timers slept through them', async () => {
    const { onEnd } = await recording();
    const now = performance.now();
    vi.spyOn(performance, 'now').mockReturnValue(now + MAX_RECORDING_MS + 5_000);
    microphone.recorder().hear(1);
    expect(microphone.released()).toBe(true);
    vi.restoreAllMocks();
    await vi.advanceTimersByTimeAsync(1);
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({ why: 'too-long' }));
  });

  it('when it reaches the largest size a device keeps', async () => {
    const { pieces, onEnd } = await recording();
    const media = microphone.recorder();
    const most = new Blob([new Uint8Array(MAX_RECORDING_BYTES - 1)]);
    media.ondataavailable?.({ data: most });
    expect(microphone.released()).toBe(false);
    media.hear(1);
    expect(microphone.released()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(pieces).toHaveLength(2);
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({ why: 'too-big' }));
  });

  it('when the browser ends the recording by itself', async () => {
    const { onEnd } = await recording();
    microphone.recorder().endByItself();
    await vi.advanceTimersByTimeAsync(1);
    expect(microphone.released()).toBe(true);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({ why: 'interrupted' }));
  });

  it('when it is abandoned, and then nothing more is handed over', async () => {
    const { recorder, pieces, onEnd } = await recording();
    microphone.recorder().lastPiece = [1];
    recorder.abandon();
    expect(microphone.released()).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(pieces).toEqual([]);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('when it is abandoned while it is still stopping', async () => {
    const { recorder, onEnd } = await recording();
    recorder.stop();
    recorder.abandon();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(microphone.released()).toBe(true);
    expect(onEnd).not.toHaveBeenCalled();
  });
});

describe('the screen', () => {
  function installWakeLock() {
    const sentinel = { release: vi.fn(async () => undefined) };
    const request = vi.fn(async () => sentinel);
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    return { sentinel, request };
  }

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('is kept on while something is being said, and let go with the microphone', async () => {
    const { sentinel, request } = installWakeLock();
    const { recorder } = await recording();
    expect(request).toHaveBeenCalledWith('screen');
    await vi.advanceTimersByTimeAsync(1);
    expect(sentinel.release).not.toHaveBeenCalled();
    recorder.stop();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it('is let go even when the lock arrives after the recording is over', async () => {
    const { sentinel, request } = installWakeLock();
    let arrive: (value: typeof sentinel) => void = () => undefined;
    request.mockReturnValue(
      new Promise((resolve) => {
        arrive = resolve;
      })
    );
    const { recorder } = await recording();
    recorder.stop();
    arrive(sentinel);
    await vi.advanceTimersByTimeAsync(1);
    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });
});
