/**
 * A recording, rewritten as the plainest sound file there is.
 *
 * A browser records into whatever container it likes — Safari into fragmented
 * MP4, Chromium into WebM — and hands it over in pieces. This device plays those
 * back without trouble, but a service that reads files is entitled to be
 * stricter about them. When one refuses a recording as it was made, this is the
 * second and last form it is offered in: uncompressed, one channel, 16 kHz,
 * which is all that speech needs and is read by everything.
 *
 * Decoding goes through Web Audio, as playback does (see playback.ts), so
 * nothing here needs an address the page's policy would have to allow.
 */

/** Speech is intelligible well below this; recognisers are trained at it. */
export const WAV_RATE = 16_000;

const HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

/** One channel out of several, by averaging. A phone's microphone is usually one already. */
export function mixDown(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const length = Math.min(...channels.map((channel) => channel.length));
  const mixed = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    let sum = 0;
    for (const channel of channels) sum += channel[index];
    mixed[index] = sum / channels.length;
  }
  return mixed;
}

/** 16-bit PCM in a RIFF/WAVE file: a 44-byte header, then the samples, little-endian. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataBytes = samples.length * BYTES_PER_SAMPLE;
  const buffer = new ArrayBuffer(HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };

  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // the size of this chunk
  view.setUint16(20, 1, true); // PCM, uncompressed
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true); // bytes a second
  view.setUint16(32, BYTES_PER_SAMPLE, true); // bytes a frame
  view.setUint16(34, 8 * BYTES_PER_SAMPLE, true); // bits a sample
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let index = 0; index < samples.length; index += 1) {
    // Louder than full scale is clipped, not wrapped round into noise.
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(HEADER_BYTES + index * BYTES_PER_SAMPLE, Math.round(sample * 0x7fff), true);
  }
  return buffer;
}

/** What decoding gives back: the part of an `AudioBuffer` used here. */
export interface DecodedSound {
  sampleRate: number;
  numberOfChannels: number;
  getChannelData: (channel: number) => Float32Array;
}

export type Decoder = (sound: ArrayBuffer) => Promise<DecodedSound>;

/** Safari's older name for it. Not in the DOM library. */
interface PrefixedAudio {
  webkitOfflineAudioContext?: typeof OfflineAudioContext;
}

/**
 * The rates to decode at, in order. The second is for a browser that will not
 * make a context as slow as the first: older WebKit refused anything under
 * 44.1 kHz. Three minutes at that rate is still well inside what a service takes.
 */
const DECODE_RATES: readonly number[] = [WAV_RATE, 44_100];

/**
 * Decode with the browser, at the rate wanted: a context decodes to its own
 * sample rate, so nothing needs to be played or rendered to resample it.
 */
const decodeInBrowser: Decoder = async (sound) => {
  const Context = window.OfflineAudioContext ?? (window as PrefixedAudio).webkitOfflineAudioContext;
  if (typeof Context !== 'function') throw new Error('this browser cannot decode sound');
  let failure: unknown = new Error('this browser cannot decode sound');
  for (const rate of DECODE_RATES) {
    try {
      // Decoding takes the bytes it is given, so each attempt is given a copy.
      return await new Context(1, 1, rate).decodeAudioData(sound.slice(0));
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
};

/** Rewrite a recording as a WAV file. Rejects when the browser cannot decode it. */
export async function toWav(sound: ArrayBuffer, decode: Decoder = decodeInBrowser): Promise<Blob> {
  const decoded = await decode(sound);
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
    channels.push(decoded.getChannelData(channel));
  }
  // The rate it was actually decoded at, in case a browser kept its own.
  return new Blob([encodeWav(mixDown(channels), decoded.sampleRate)], { type: 'audio/wav' });
}
