/**
 * Recordings waiting on the Pulse page, with a service switched on to read
 * them: one control more, which does nothing until it is tapped.
 *
 * The pending store, the provider and the client are real. `fetch` is a counted
 * stand-in, because a request is what is charged for.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import { appendPendingAudio, closeDb, listPendingCaptures, putPendingCapture } from '../lib/db';
import { resetSession } from '../lib/entities';
import { getPulses } from '../services/data';
import { KeptRecordings } from './KeptRecordings';
import { choosePulseAI } from './provider';
import { usePending } from './usePending';
import { clearVoiceKey, saveVoiceKey } from './voiceKey';

interface Sent {
  url: string;
  file: File;
  signal: AbortSignal | null;
}

let sent: Sent[] = [];
let answers: (() => Promise<Response>)[] = [];

const says = (text: string) => async () => new Response(JSON.stringify({ text, languages: [] }), { status: 200 });
const refuses = (status: number, code?: string) => async () =>
  new Response(JSON.stringify({ error: { code } }), { status });

/** The page's side of it: whatever is waiting, kept current. */
function Waiting() {
  const pending = usePending();
  return <KeptRecordings waiting={pending.waiting} unread={pending.unread} timeZone="UTC" />;
}

async function leaveRecording(id: string, text = '') {
  await putPendingCapture({
    id,
    startedAt: '2027-01-11T06:10:00.000Z',
    state: 'waiting',
    mime: 'audio/mp4',
    bytes: 0,
    durationMs: 0,
    text,
    heardBy: null,
    saved: false,
    updatedAt: 1,
  });
  await appendPendingAudio(id, 0, new Uint8Array([7, 8, 9]).buffer, { bytes: 3, durationMs: 5_000 });
}

async function leaveWords(id: string) {
  await putPendingCapture({
    id,
    startedAt: '2027-01-11T06:20:00.000Z',
    state: 'waiting',
    mime: null,
    bytes: 0,
    durationMs: 0,
    text: 'half a thought',
    heardBy: null,
    saved: false,
    updatedAt: 1,
  });
}

const reads = () => screen.queryAllByRole('button', { name: /^turn the recording from .* into words$/ });

beforeEach(async () => {
  resetSession();
  sent = [];
  answers = [says('the gate was left open')];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({
        url: String(input),
        file: (init?.body as FormData).get('file') as File,
        signal: init?.signal ?? null,
      });
      const next = answers.shift();
      if (next === undefined) throw new Error('asked more often than this test allows');
      return next();
    })
  );
  await saveVoiceKey('sk-not-a-real-key');

});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await clearVoiceKey();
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

describe('a recording that is waiting', () => {
  it('is not sent for being there, however long it is looked at', async () => {
    await leaveRecording('one');
    await leaveRecording('two');
    render(<Waiting />);
    await waitFor(() => expect(reads()).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(sent).toHaveLength(0);
  });

  it('goes once on the owner’s tap, and its words wait beside it to be read and saved', async () => {
    await leaveRecording('one');
    render(<Waiting />);
    const [read] = await waitFor(() => {
      expect(reads()).toHaveLength(1);
      return reads();
    });

    fireEvent.click(read);
    // A second tap while it is out is not a second request.
    fireEvent.click(read);
    expect(await screen.findByText('the gate was left open')).toBeInTheDocument();

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(sent[0].file.name).toBe('recording.mp4');
    expect(Array.from(new Uint8Array(await sent[0].file.arrayBuffer()))).toEqual([7, 8, 9]);

    expect(screen.getByText('heard by OpenAI. it can be wrong: read it before you save.')).toBeInTheDocument();
    // A draft under the recording's own id. Not a note, and the sound is still there.
    expect(await getPulses()).toEqual([]);
    const [kept] = await listPendingCaptures();
    expect(kept).toMatchObject({ id: 'one', text: 'the gate was left open', heardBy: 'OpenAI', bytes: 3 });
    // With a draft, asking again moves behind More.
    expect(reads()).toHaveLength(0);
    expect(screen.getByRole('button', { name: /^finish the recording from/ })).toBeInTheDocument();
  });

  const failures: [string, () => Promise<Response>, RegExp][] = [
    ['the key is refused', refuses(401, 'invalid_api_key'), /^The API key was refused\./],
    ['the account has no credit', refuses(429, 'insufficient_quota'), /^The account behind the API key has no credit left\./],
    ['the service fails', refuses(500), /^The words did not come back\./],
    ['it heard nothing', says(''), /^The recogniser returned nothing\./],
  ];
  for (const [what, answer, line] of failures) {
    it(`says so when ${what}, keeps the recording, and does not try again by itself`, async () => {
      answers = [answer];
      await leaveRecording('one');
      render(<Waiting />);
      fireEvent.click((await waitFor(() => {
        expect(reads()).toHaveLength(1);
        return reads();
      }))[0]);

      expect(await screen.findByText(line)).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(sent).toHaveLength(1);
      expect(await listPendingCaptures()).toEqual([expect.objectContaining({ id: 'one', text: '', bytes: 3 })]);
      // And it can be asked again, by hand.
      expect(reads()[0]).toBeEnabled();
    });
  }

  it('cancels a pending reading when the owner starts to type, even if the service sends a late answer', async () => {
    let reply!: (response: Response) => void;
    answers = [() => new Promise<Response>(resolve => { reply = resolve; })];
    await leaveRecording('one');
    render(<Waiting />);
    await waitFor(() => expect(reads()).toHaveLength(1));
    fireEvent.click(reads()[0]);
    await waitFor(() => expect(sent).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: /^type out the recording/ }));
    expect(sent[0].signal?.aborted).toBe(true);
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: 'my own words' } });
    reply(await says('late replacement')());
    await waitFor(async () => expect((await listPendingCaptures())[0].text).toBe('my own words'));
    expect(field).toHaveValue('my own words');
    expect(await getPulses()).toEqual([]);
  });

  it('retries a kept recording on demand and never replaces edits without an explicit choice', async () => {
    await leaveRecording('one', 'my draft');
    answers = [says('first try'), says('another try')];
    render(<Waiting />);
    for (const [wording, choice] of [['first try', 'Keep my edits'], ['another try', 'Use new transcript']]) {
      fireEvent.click(await screen.findByText('More'));
      const retry = screen.getByRole('button', { name: 'Retry transcription' });
      fireEvent.click(retry);
      fireEvent.click(retry);
      expect(await screen.findByText(wording)).toBeVisible();
      expect((await listPendingCaptures())[0].text).toBe('my draft');
      fireEvent.click(screen.getByRole('button', { name: choice }));
      await waitFor(() => expect(screen.queryByText('New transcript')).toBeNull());
    }
    expect(await listPendingCaptures()).toMatchObject([{ id: 'one', text: 'another try', bytes: 3 }]);
    expect(await getPulses()).toEqual([]);
    expect(sent).toHaveLength(2);
  });

  it('is called back when the owner leaves the page while it is out', async () => {
    answers = [() => new Promise<Response>(() => undefined)];
    await leaveRecording('one');
    const view = render(<Waiting />);
    fireEvent.click((await waitFor(() => {
      expect(reads()).toHaveLength(1);
      return reads();
    }))[0]);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].signal?.aborted).toBe(false);
    view.unmount();
    expect(sent[0].signal?.aborted).toBe(true);
  });
});

describe('where there is nothing to send, or nothing to send it with', () => {
  it('offers nothing for words that were only ever typed', async () => {
    await leaveWords('typed');
    render(<Waiting />);
    expect(await screen.findByText('half a thought')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(reads()).toHaveLength(0);
  });

  it('offers nothing without a key', async () => {
    await clearVoiceKey();
    await leaveRecording('one');
    render(<Waiting />);
    expect(await screen.findByRole('button', { name: /^type out the recording from/ })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(reads()).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it('offers nothing when it is not what the owner switched on', async () => {
    await choosePulseAI('off');
    await leaveRecording('one');
    render(<Waiting />);
    expect(await screen.findByRole('button', { name: /^type out the recording from/ })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(reads()).toHaveLength(0);
  });
});
