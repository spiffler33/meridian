/** The one choice capture asks for, and the facts that go with it. */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

const device = vi.hoisted(() => ({ refuses: false }));
vi.mock('../lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/db')>();
  return {
    ...actual,
    setMeta: async (...args: Parameters<typeof actual.setMeta>) => {
      if (device.refuses) throw new Error('the device is full');
      return actual.setMeta(...args);
    },
  };
});

import { closeDb, getMeta, outboxSize, putPendingCapture } from '../lib/db';
import { resetSession } from '../lib/entities';
import { CaptureSettings } from './CaptureSettings';
import { FakeRecogniser, installMicrophone, installRecogniser } from './fakes';
import type { Microphone } from './fakes';
import { chooseProvider } from './settings';
import { browserSpeech } from './transcription';

let remove: () => void = () => undefined;
let microphone: Microphone;

beforeEach(() => {
  device.refuses = false;
  resetSession();
  remove = installRecogniser();
  microphone = installMicrophone();
});

afterEach(async () => {
  cleanup();
  remove();
  microphone.uninstall();
  resetSession();
  await closeDb();
  for (const name of ['meridian', 'meridian-capture']) {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
      request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
    });
  }
});

const box = () => screen.getByRole('checkbox') as HTMLInputElement;
const ready = () => waitFor(() => expect(box()).toBeEnabled());

describe('the browser’s recogniser', () => {
  it('is off until it is switched on here, and says where a voice goes before it is', async () => {
    render(<CaptureSettings />);
    await ready();
    expect(box()).not.toBeChecked();
    expect(screen.getByText(browserSpeech.privacy)).toBeInTheDocument();

    fireEvent.click(box());
    await waitFor(() => expect(box()).toBeChecked());
    expect(await getMeta('pulse:transcription')).toBe('browser-speech');

    fireEvent.click(box());
    await waitFor(() => expect(box()).not.toBeChecked());
    expect(await getMeta('pulse:transcription')).toBe('none');
  });

  it('is only described here: nothing listens, nothing is asked for, nothing is journalled', async () => {
    render(<CaptureSettings />);
    await ready();
    fireEvent.click(box());
    await waitFor(() => expect(box()).toBeChecked());
    expect(FakeRecogniser.made).toHaveLength(0);
    expect(microphone.asked()).toBe(0);
    expect(await outboxSize()).toBe(0);
  });

  it('cannot be switched on where there is none, and can still be switched off', async () => {
    remove();
    render(<CaptureSettings />);
    expect(await screen.findByText('this browser has no speech recogniser.')).toBeInTheDocument();
    expect(box()).toBeDisabled();
    cleanup();

    await chooseProvider(browserSpeech);
    render(<CaptureSettings />);
    await waitFor(() => expect(box()).toBeChecked());
    expect(box()).toBeEnabled();
    fireEvent.click(box());
    await waitFor(() => expect(box()).not.toBeChecked());
  });

  it('does not show a choice this device failed to save', async () => {
    render(<CaptureSettings />);
    await ready();
    device.refuses = true;
    fireEvent.click(box());
    expect(await screen.findByRole('alert')).toHaveTextContent('not changed');
    expect(box()).not.toBeChecked();
  });
});

describe('what is kept', () => {
  it('states the limits the recorder actually has', async () => {
    render(<CaptureSettings />);
    await ready();
    expect(screen.getByText(/up to 3 minutes\s+each, 10 at a time/)).toBeInTheDocument();
    expect(screen.getByText(/never in the journal, the backup or a cache/)).toBeInTheDocument();
    expect(screen.getByText('nothing is waiting to be typed out.')).toBeInTheDocument();
  });

  it('counts what is waiting and links to where it can be finished', async () => {
    for (const id of ['one', 'two']) {
      await putPendingCapture({
        id,
        startedAt: '2027-01-12T06:15:00.000Z',
        state: 'waiting',
        mime: 'audio/mp4',
        bytes: 3,
        durationMs: 5_000,
        text: '',
        heardBy: null,
        saved: false,
        updatedAt: 1,
      });
    }
    render(<CaptureSettings />);
    expect(await screen.findByText(/^2 waiting to be finished\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'open them in pulse' })).toHaveAttribute('href', '#view=pulse');
  });

  it('does not call a device it could not read an empty one', async () => {
    const open = indexedDB.open.bind(indexedDB);
    const spy = vi.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
      if (name === 'meridian-capture') throw new DOMException('not allowed here', 'SecurityError');
      return open(name, version);
    });
    try {
      render(<CaptureSettings />);
      expect(await screen.findByText('what is waiting on this device cannot be read right now.')).toBeInTheDocument();
      expect(screen.queryByText('nothing is waiting to be typed out.')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});
