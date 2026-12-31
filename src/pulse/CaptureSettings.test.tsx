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
import { browserSpeech, openaiSpeech } from './transcription';
import { loadVoiceKey, saveVoiceKey } from './voiceKey';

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

const box = () => screen.getByRole('checkbox', { name: /this browser’s recogniser/ }) as HTMLInputElement;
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

describe('openai, with the owner’s own key', () => {
  const KEY = 'sk-not-a-real-key-0123456789';
  const send = () => screen.getByRole('checkbox', { name: /with openai, using my own api key/ }) as HTMLInputElement;
  const keyField = () => screen.getByLabelText('openai api key') as HTMLInputElement;
  const act = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

  let asked: { url: string; headers: unknown }[] = [];
  let answer: () => Promise<Response>;

  beforeEach(() => {
    asked = [];
    answer = async () => new Response(JSON.stringify({ id: 'gpt-transcribe' }), { status: 200 });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        asked.push({ url: String(input), headers: init?.headers });
        return answer();
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is off, cannot be switched on without a key, and says where a recording goes before it can be', async () => {
    render(<CaptureSettings />);
    await ready();
    expect(send()).not.toBeChecked();
    expect(send()).toBeDisabled();
    expect(screen.getByText(openaiSpeech.privacy)).toBeInTheDocument();
    expect(screen.getByText(/a recording is sent once, when you stop it/)).toBeInTheDocument();
    expect(screen.getByText(/a chatgpt subscription does not by itself pay for it/)).toBeInTheDocument();
    expect(keyField()).toHaveAttribute('type', 'password');
    expect(asked).toEqual([]);
  });

  it('keeps the key on this device only, and then lets it be switched on', async () => {
    render(<CaptureSettings />);
    await ready();
    fireEvent.change(keyField(), { target: { value: `  ${KEY} ` } });
    fireEvent.click(act('save key for openai'));
    expect(await screen.findByText(/^saved on this device\./)).toBeInTheDocument();
    expect(await loadVoiceKey()).toBe(KEY);
    // Saved, not sent: nothing is asked of anybody, and nothing is journalled.
    expect(asked).toEqual([]);
    expect(await outboxSize()).toBe(0);

    await waitFor(() => expect(send()).toBeEnabled());
    fireEvent.click(send());
    await waitFor(() => expect(send()).toBeChecked());
    expect(await getMeta('pulse:transcription')).toBe('openai');
    // Switching it on is a choice, not a request, and never opens a microphone.
    expect(asked).toEqual([]);
    expect(microphone.asked()).toBe(0);
  });

  it('is one choice with the browser’s recogniser, never both', async () => {
    await saveVoiceKey(KEY);
    render(<CaptureSettings />);
    await ready();
    fireEvent.click(box());
    await waitFor(() => expect(box()).toBeChecked());

    fireEvent.click(send());
    await waitFor(() => expect(send()).toBeChecked());
    expect(box()).not.toBeChecked();
    expect(await getMeta('pulse:transcription')).toBe('openai');

    fireEvent.click(box());
    await waitFor(() => expect(box()).toBeChecked());
    expect(send()).not.toBeChecked();
    expect(await getMeta('pulse:transcription')).toBe('browser-speech');
  });

  it('shows a saved key hidden, and what was chosen, when it is opened again', async () => {
    await saveVoiceKey(KEY);
    await chooseProvider(openaiSpeech);
    render(<CaptureSettings />);
    await waitFor(() => expect(send()).toBeChecked());
    expect(keyField().value).toBe(KEY);
    expect(keyField()).toHaveAttribute('type', 'password');
    fireEvent.click(act('show the openai key'));
    expect(keyField()).toHaveAttribute('type', 'text');
  });

  it('switches off when its key is cleared: on with no key is a recording that cannot be sent', async () => {
    await saveVoiceKey(KEY);
    await chooseProvider(openaiSpeech);
    render(<CaptureSettings />);
    await waitFor(() => expect(send()).toBeChecked());

    fireEvent.click(act('clear the openai key'));
    expect(await screen.findByText('removed from this device.')).toBeInTheDocument();
    expect(send()).not.toBeChecked();
    expect(send()).toBeDisabled();
    expect(await loadVoiceKey()).toBe('');
    expect(await getMeta('pulse:transcription')).toBe('none');
    expect(keyField().value).toBe('');
  });

  it.each<[string, () => Promise<Response>, RegExp]>([
    ['accepted', async () => new Response('{}', { status: 200 }), /^openai accepts this key, and it can use the model/],
    ['refused', async () => new Response('{}', { status: 401 }), /^openai does not accept this key\./],
    ['without the model', async () => new Response('{}', { status: 404 }), /^openai accepts this key, but it cannot use the model/],
    [
      'unreachable',
      async () => {
        throw new TypeError('Failed to fetch');
      },
      /^could not check right now\. this says nothing about the key\./,
    ],
  ])('can ask openai about a key without spending anything: %s', async (_case, reply, line) => {
    answer = reply;
    render(<CaptureSettings />);
    await ready();
    fireEvent.change(keyField(), { target: { value: KEY } });
    fireEvent.click(act('check key with openai'));
    expect(await screen.findByText(line)).toBeInTheDocument();

    // One question, about the model, carrying no recording.
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toBe('https://api.openai.com/v1/models/gpt-transcribe');
    expect(asked[0].headers).toEqual({ Authorization: `Bearer ${KEY}` });
    // Asking is not saving.
    expect(await loadVoiceKey()).toBe('');
  });

  it('does not say a key was saved that this device refused', async () => {
    render(<CaptureSettings />);
    await ready();
    device.refuses = true;
    fireEvent.change(keyField(), { target: { value: KEY } });
    fireEvent.click(act('save key for openai'));
    expect(await screen.findByRole('alert')).toHaveTextContent('not changed');
    expect(screen.queryByText(/^saved on this device\./)).toBeNull();
    expect(send()).toBeDisabled();
  });

  it('stops saying recordings stay on this device once one can be sent', async () => {
    await saveVoiceKey(KEY);
    render(<CaptureSettings />);
    await ready();
    expect(screen.getByText(/^recordings stay on this device\./)).toBeInTheDocument();

    fireEvent.click(send());
    await waitFor(() => expect(send()).toBeChecked());
    expect(screen.queryByText(/^recordings stay on this device\./)).toBeNull();
    expect(
      screen.getByText(/^recordings are stored on this device, and one leaves it only to be sent to openai for its words/)
    ).toBeInTheDocument();
    // What is true either way is still said.
    expect(screen.getByText(/never in the journal, the backup or a cache/)).toBeInTheDocument();
  });

  it('never puts the key in the page’s text', async () => {
    await saveVoiceKey(KEY);
    const { container } = render(<CaptureSettings />);
    await waitFor(() => expect(keyField().value).toBe(KEY));
    expect(container.textContent ?? '').not.toContain(KEY);
  });
});

describe('what is kept', () => {
  it('states the limits the recorder actually has', async () => {
    render(<CaptureSettings />);
    await ready();
    expect(screen.getByText(/up to 3 minutes each, 10 at a\s+time/)).toBeInTheDocument();
    expect(screen.getByText(/^recordings stay on this device\./)).toBeInTheDocument();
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
