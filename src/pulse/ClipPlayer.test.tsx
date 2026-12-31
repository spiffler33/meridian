/**
 * Playing a recording, against a fake AudioContext.
 *
 * Whether a real browser can decode a real recording is not something this can
 * show. What it shows is that sound starts from the tap, stops with the thing
 * it came from, and is never represented as playing when it is not.
 */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClipPlayer } from './ClipPlayer';

class FakeSource {
  buffer: unknown = null;
  onended: (() => void) | null = null;
  started = 0;
  stopped = 0;
  connect = () => undefined;
  start() {
    this.started += 1;
  }
  stop() {
    this.stopped += 1;
  }
}

class FakeAudioContext {
  static made: FakeAudioContext[] = [];
  static undecodable = false;
  state = 'running';
  currentTime = 0;
  destination = {};
  source = new FakeSource();
  constructor() {
    FakeAudioContext.made.push(this);
  }
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  decodeAudioData = async () => {
    if (FakeAudioContext.undecodable) throw new DOMException('not a sound', 'EncodingError');
    return { duration: 12 };
  };
  createBufferSource = () => this.source;
}

const context = () => {
  const made = FakeAudioContext.made.at(-1);
  if (made === undefined) throw new Error('nothing is playing');
  return made;
};

beforeEach(() => {
  FakeAudioContext.made = [];
  FakeAudioContext.undecodable = false;
  vi.stubGlobal('AudioContext', FakeAudioContext);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'audioSession');
});

function show(load = async () => new Uint8Array([1]).buffer) {
  return render(<ClipPlayer load={load} durationMs={12_400} name="the recording" />);
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('playing a recording', () => {
  it('opens nothing until it is asked to', () => {
    show();
    expect(FakeAudioContext.made).toHaveLength(0);
    expect(screen.getByText('0:12')).toBeInTheDocument();
  });

  it('plays, holds its place, goes on, and lets go at the end', async () => {
    show();
    press('Play the recording');
    // In the tap itself, before anything has been read: a phone only gives
    // sound to a page that has just been touched.
    expect(FakeAudioContext.made).toHaveLength(1);
    expect(context().resume).toHaveBeenCalledTimes(1);

    await screen.findByRole('button', { name: 'Pause the recording' });
    expect(context().source.started).toBe(1);
    context().currentTime = 5;
    expect(await screen.findByText('0:05 of 0:12')).toBeInTheDocument();

    press('Pause the recording');
    expect(context().suspend).toHaveBeenCalledTimes(1);
    press('Play the recording');
    expect(context().resume).toHaveBeenCalledTimes(2);
    expect(FakeAudioContext.made).toHaveLength(1);

    act(() => context().source.onended?.());
    expect(await screen.findByText('0:12')).toBeInTheDocument();
    expect(context().close).toHaveBeenCalledTimes(1);
  });

  it('says so when it cannot, and that the recording is still there', async () => {
    FakeAudioContext.undecodable = true;
    show();
    press('Play the recording');
    expect(await screen.findByRole('alert')).toHaveTextContent('This browser cannot play it. It is still here.');
    expect(context().close).toHaveBeenCalledTimes(1);

    // And it can be tried again.
    FakeAudioContext.undecodable = false;
    press('Play the recording');
    await screen.findByRole('button', { name: 'Pause the recording' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when the recording cannot be read', async () => {
    show(async () => {
      throw new Error('the store is gone');
    });
    press('Play the recording');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('stops with whatever it was on', async () => {
    const view = show();
    press('Play the recording');
    await screen.findByRole('button', { name: 'Pause the recording' });
    view.unmount();
    expect(context().source.stopped).toBe(1);
    expect(context().close).toHaveBeenCalledTimes(1);
  });

  it('never starts if it is gone before the sound was ready', async () => {
    let ready: (sound: ArrayBuffer) => void = () => undefined;
    const view = show(
      () =>
        new Promise((resolve) => {
          ready = resolve;
        })
    );
    press('Play the recording');
    view.unmount();
    ready(new Uint8Array([1]).buffer);
    await waitFor(() => expect(context().close).toHaveBeenCalledTimes(1));
    expect(context().source.started).toBe(0);
  });

  it('asks an iPhone to play it as a recording, and gives that back afterwards', async () => {
    const session = { type: 'auto' };
    Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true });
    show();
    press('Play the recording');
    await screen.findByRole('button', { name: 'Pause the recording' });
    expect(session.type).toBe('playback');
    act(() => context().source.onended?.());
    expect(session.type).toBe('auto');
  });
});
