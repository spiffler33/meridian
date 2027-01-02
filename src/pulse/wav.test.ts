/** The plain form a recording is rewritten in when a service will not take it as it was made. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { encodeWav, mixDown, toWav, speechFile, voiceSamples, WAV_RATE } from './wav';

const ascii = (view: DataView, offset: number, length: number) =>
  Array.from({ length }, (_, index) => String.fromCharCode(view.getUint8(offset + index))).join('');

describe('encodeWav', () => {
  it('writes a header a reader can trust, then the samples, little-endian', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const buffer = encodeWav(samples, WAV_RATE);
    const view = new DataView(buffer);

    expect(buffer.byteLength).toBe(44 + samples.length * 2);
    expect(ascii(view, 0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(buffer.byteLength - 8);
    expect(ascii(view, 8, 4)).toBe('WAVE');
    expect(ascii(view, 12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // one channel
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(28, true)).toBe(32_000); // bytes a second
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(view, 36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(samples.length * 2);

    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(16384);
    expect(view.getInt16(48, true)).toBe(-16383);
    expect(view.getInt16(50, true)).toBe(32767);
    expect(view.getInt16(52, true)).toBe(-32767);
  });

  it('clips what is louder than full scale instead of wrapping it into noise', () => {
    const view = new DataView(encodeWav(new Float32Array([4, -4, Number.NaN]), WAV_RATE));
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(-32767);
    // Not a number is silence, not a crash and not a click.
    expect(view.getInt16(48, true)).toBe(0);
  });

  it('writes an empty recording as an empty, valid file', () => {
    const buffer = encodeWav(new Float32Array(0), WAV_RATE);
    expect(buffer.byteLength).toBe(44);
    expect(new DataView(buffer).getUint32(40, true)).toBe(0);
  });
});

describe('mixDown', () => {
  it('leaves one channel as it is and averages several', () => {
    const one = new Float32Array([0.25, -0.25]);
    expect(mixDown([one])).toBe(one);
    expect(Array.from(mixDown([new Float32Array([1, 0, -1]), new Float32Array([0, 0, 1])]))).toEqual([0.5, 0, 0]);
    expect(mixDown([])).toHaveLength(0);
  });

  it('goes only as far as the shortest channel', () => {
    expect(mixDown([new Float32Array([1, 1, 1]), new Float32Array([1])])).toHaveLength(1);
  });
});

describe('toWav', () => {
  it('decodes, mixes to one channel and writes the rate it was decoded at', async () => {
    const left = new Float32Array([1, 1]);
    const right = new Float32Array([0, 0]);
    const given: ArrayBuffer[] = [];
    const wav = await toWav(new Uint8Array([9, 9, 9]).buffer, async (sound) => {
      given.push(sound);
      return { sampleRate: 22_050, numberOfChannels: 2, getChannelData: (channel) => (channel === 0 ? left : right) };
    });

    expect(given).toHaveLength(1);
    expect(wav.type).toBe('audio/wav');
    const view = new DataView(await wav.arrayBuffer());
    expect(view.getUint32(24, true)).toBe(22_050);
    expect(view.getUint32(40, true)).toBe(4);
    expect(view.getInt16(44, true)).toBe(16384);
  });

  it('rejects when the recording cannot be decoded, rather than sending silence', async () => {
    await expect(
      toWav(new ArrayBuffer(4), async () => {
        throw new Error('not sound');
      })
    ).rejects.toThrow();
  });
});

describe('decoding with the browser', () => {
  /** A context that decodes to its own rate, as a real one does, and can refuse to be made slow. */
  function install(slowest: number, decodes = true) {
    const made: number[] = [];
    const given: ArrayBuffer[] = [];
    class FakeOfflineContext {
      readonly rate: number;
      constructor(_channels: number, _length: number, rate: number) {
        if (rate < slowest) throw new DOMException('the sample rate is not supported', 'NotSupportedError');
        this.rate = rate;
        made.push(rate);
      }
      async decodeAudioData(sound: ArrayBuffer) {
        given.push(sound);
        if (!decodes) throw new DOMException('unable to decode', 'EncodingError');
        return { sampleRate: this.rate, numberOfChannels: 1, getChannelData: () => new Float32Array([0.25, 0.25]) };
      }
    }
    vi.stubGlobal('OfflineAudioContext', FakeOfflineContext);
    return { made, given };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('decodes at the rate speech needs, from a copy of the bytes', async () => {
    const { made, given } = install(3_000);
    const sound = new Uint8Array([1, 2, 3]).buffer;
    const wav = await toWav(sound);
    expect(made).toEqual([WAV_RATE]);
    expect(given[0]).not.toBe(sound);
    expect(new DataView(await wav.arrayBuffer()).getUint32(24, true)).toBe(WAV_RATE);
  });

  it('falls back to a rate an older browser will make a context at, and writes that rate', async () => {
    const { made } = install(44_100);
    const wav = await toWav(new Uint8Array([1, 2, 3]).buffer);
    expect(made).toEqual([44_100]);
    expect(new DataView(await wav.arrayBuffer()).getUint32(24, true)).toBe(44_100);
  });

  it('rejects when the browser cannot decode the recording at any rate', async () => {
    install(3_000, false);
    await expect(toWav(new Uint8Array([1, 2, 3]).buffer)).rejects.toThrow();
  });

  it('rejects where the browser has nothing to decode with', async () => {
    vi.stubGlobal('OfflineAudioContext', undefined);
    await expect(toWav(new Uint8Array([1, 2, 3]).buffer)).rejects.toThrow('this browser cannot decode sound');
  });
});

describe('a speech upload', () => {
  it('keeps both ends of a quiet signal and the entire long pause between them', () => {
    const rate = 16000;
    const input = new Float32Array(rate * 6);
    input[0] = 0.1;
    input[input.length - 1] = -0.05;
    const pcm = voiceSamples(input, rate);
    expect(pcm.length).toBe(input.length + 8000);
    expect(pcm[2400]).toBeCloseTo(0.3);
    expect(pcm[2400 + input.length - 1]).toBeCloseTo(-0.15);
    expect(pcm.filter(sample => sample !== 0)).toHaveLength(2);
    expect(input[0]).toBeCloseTo(0.1);
  });

  it('does not amplify a noise floor or clip a loud voice', () => {
    const quiet = voiceSamples(Float32Array.of(0.002), 16000);
    expect(quiet[2400]).toBeCloseTo(0.002, 5);
    const loud = voiceSamples(Float32Array.of(-0.9, 0.98), 16000);
    expect(loud[2400]).toBeCloseTo(-0.9);
    expect(loud[2401]).toBeCloseTo(0.98);
  });

  it('checks the final MP4 fragment when the wall clock runs ahead of the audio clock', async () => {
    const box = (type: string) => Uint8Array.of(0, 0, 0, 9, ...Array.from(type, c => c.charCodeAt(0)), 1);
    const blob = new Blob(['ftyp', 'moov', 'moof', 'mdat', 'moof', 'mdat'].map(box));
    const signal = (length: number) => ({
      sampleRate: 16000, numberOfChannels: 1, getChannelData: () => new Float32Array(length),
    });
    const complete = async (data: ArrayBuffer) => signal(data.byteLength === blob.size ? 44800 : 32000);
    const wav = await speechFile(blob, 3060, complete);
    expect(wav?.size).toBe(44 + (44800 + 8000) * 2);
    // A decoder that ignores the remaining fragment returns the same length twice.
    expect(await speechFile(blob, 3060, async () => signal(44800))).toBeNull();
    expect(await speechFile(blob.slice(0, -1), 3060, async () => signal(44800))).toBeNull();
    expect(await speechFile(blob, 11800, complete)).toBeNull();
  });

  it('rejects a partial MP4 decode and accepts all the samples from a complete one', async () => {
    const decode = async () => ({ sampleRate: 16000, numberOfChannels: 1, getChannelData: () => new Float32Array(32000) });
    const blob = new Blob([Uint8Array.of(1)], { type: 'audio/mp4' });
    expect(await speechFile(blob, 11500, decode)).toBeNull();
    await expect(toWav(await blob.arrayBuffer(), decode, 11500)).rejects.toThrow('Incomplete audio');
    const complete = await speechFile(blob, 2000, decode);
    expect(complete?.type).toBe('audio/wav');
    expect(complete?.size).toBe(44 + 40000 * 2);
  });
});
