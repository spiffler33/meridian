/**
 * What capture costs: the real coder, the real data layer, and a counted fetch.
 *
 * Everywhere else in these tests the coder is a mock and the claim is how often
 * it was asked. Here nothing stands between a note and the network but `fetch`
 * itself, so what is counted is requests — which is what is paid for — and any
 * request to anywhere but the coder would be seen too.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getMeta, setMeta } from '../lib/db';
import { resetSession } from '../lib/entities';
import { clearApiKey, saveApiKey } from '../services/claude';
import { CODER_REV } from '../services/coder';
import { codeUncodedPulses, correctPulse, createPulse, enrichPulse, getPulses } from '../services/data';
import { appendPendingAudio, putPendingCapture } from '../lib/db';
import { KeptRecordings } from './KeptRecordings';
import { PulseSheet } from './PulseSheet';
import { chooseProvider } from './settings';
import { none, openaiSpeech } from './transcription';
import { usePending } from './usePending';
import { clearVoiceKey, saveVoiceKey } from './voiceKey';

const CODER = 'https://api.anthropic.com/v1/messages';

const requests: string[] = [];
let answer: () => Promise<Response>;

/** What the API sends back when the model has said `text`. */
const says = (text: string) => async () =>
  new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text }] }), { status: 200 });

const CODING = JSON.stringify({
  signal: 'note',
  domain: 'garden',
  activity: null,
  people: [],
  span: { start: '2027-01-12T06:15:00.000Z', end: null, approx: false },
  links: { eventId: null },
  nutrition: null,
  corrections: [],
  effects: [],
  vocabProposal: null,
});

beforeEach(async () => {
  resetSession();
  requests.length = 0;
  answer = says(CODING);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      requests.push(String(input));
      return answer();
    })
  );
  await saveApiKey('not-a-real-key');
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await clearApiKey();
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

/** Long enough for anything already on its way to have arrived. */
const quiet = () => new Promise((resolve) => setTimeout(resolve, 60));

async function saveFromSheet(text: string) {
  const view = render(
    <PulseSheet open suggestions={[]} onClose={() => undefined} onOpenHistory={() => undefined} />
  );
  fireEvent.change(screen.getByLabelText('The note'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Saved' });
  return view;
}

describe('a note from the sheet', () => {
  it('is one request, to the coder and nowhere else', async () => {
    await saveFromSheet('planted the second row');
    await waitFor(async () => expect((await getPulses())[0].signal).toBe('note'));
    await quiet();
    expect(requests).toEqual([CODER]);
  });

  it('is none at all without a key, and is saved just the same', async () => {
    await clearApiKey();
    await saveFromSheet('planted the second row');
    await quiet();
    expect(requests).toEqual([]);
    expect(await getPulses()).toEqual([expect.objectContaining({ text: 'planted the second row' })]);
  });

  it.each<[string, () => Promise<Response>]>([
    ['an answer that is not the shape it was asked for', says('I had a lovely time reading that!')],
    ['a signal nobody defined', says(JSON.stringify({ signal: 'vibes' }))],
    ['a refusal', async () => new Response('no', { status: 401 })],
    [
      'a dead network',
      async () => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])('costs one request for %s, keeps the words, and invents nothing', async (_case, reply) => {
    answer = reply;
    await saveFromSheet('planted the second row');
    await waitFor(() => expect(requests).toHaveLength(1));
    await quiet();

    expect(requests).toEqual([CODER]);
    const [row] = await getPulses();
    expect(row).toEqual({ id: row.id, text: 'planted the second row', at: row.at });
  });
});

describe('coming back', () => {
  it('costs nothing, however often the sheet is opened', async () => {
    answer = says('not JSON');
    (await saveFromSheet('planted the second row')).unmount();
    await waitFor(() => expect(requests).toHaveLength(1));

    for (let time = 0; time < 4; time += 1) {
      // A cold open each time: nothing is remembered but what is on the device.
      resetSession();
      const view = render(
        <PulseSheet open suggestions={[]} onClose={() => undefined} onOpenHistory={() => undefined} />
      );
      await screen.findByRole('heading', { name: 'A quick note' });
      await quiet();
      view.unmount();
    }
    expect(requests).toHaveLength(1);
  });

  it('does not touch what an older revision coded, or the mark that says so', async () => {
    const { id } = await createPulse('coded long ago');
    await enrichPulse(id, { ...JSON.parse(CODING), coderRev: CODER_REV - 1 });
    await setMeta('codedAtRev', CODER_REV - 1);

    await saveFromSheet('planted the second row');
    await waitFor(() => expect(requests).toHaveLength(1));
    await quiet();

    expect(requests).toHaveLength(1);
    expect((await getPulses()).find((row) => row.id === id)?.coderRev).toBe(CODER_REV - 1);
    expect(await getMeta('codedAtRev')).toBe(CODER_REV - 1);
  });
});

describe('a correction', () => {
  it('is one request for the new words, and a late answer about the old ones is dropped', async () => {
    let answerOld: (response: Response) => void = () => undefined;
    answer = () =>
      new Promise<Response>((resolve) => {
        answerOld = resolve;
      });
    await saveFromSheet('planted the second crow');
    await waitFor(() => expect(requests).toHaveLength(1));

    answer = says('nothing usable');
    const [old] = await getPulses();
    const corrected = await correctPulse(old.id, 'planted the second row');
    await codeUncodedPulses();
    expect(requests).toHaveLength(2);

    answerOld(await says(CODING)());
    await quiet();
    expect(await getPulses()).toEqual([{ id: corrected.id, text: 'planted the second row', at: old.at }]);
    expect(requests).toEqual([CODER, CODER]);
  });
});

describe('with a service switched on to read recordings', () => {
  /**
   * The other thing here that is paid for by use. It is for a recording the
   * owner stopped or tapped, so everything else — typing, saving, opening,
   * looking — has to leave it exactly as silent as it was before it existed.
   */
  const READER = 'https://api.openai.com/v1/audio/transcriptions';

  function Waiting() {
    const pending = usePending();
    return <KeptRecordings waiting={pending.waiting} unread={pending.unread} timeZone="UTC" />;
  }

  beforeEach(async () => {
    await saveVoiceKey('not-a-real-key');
    await chooseProvider(openaiSpeech);
  });

  afterEach(async () => {
    await chooseProvider(none);
    await clearVoiceKey();
  });

  it('a typed note is still one request, to the coder and nowhere else', async () => {
    await saveFromSheet('planted the second row');
    await waitFor(async () => expect((await getPulses())[0].signal).toBe('note'));
    await quiet();
    expect(requests).toEqual([CODER]);
  });

  it('recordings that are waiting cost nothing to open a sheet beside, or to look at', async () => {
    await clearApiKey();
    for (const id of ['one', 'two']) {
      await putPendingCapture({
        id,
        startedAt: '2027-01-11T06:10:00.000Z',
        state: 'waiting',
        mime: 'audio/mp4',
        bytes: 0,
        durationMs: 0,
        text: '',
        heardBy: null,
        saved: false,
        updatedAt: 1,
      });
      await appendPendingAudio(id, 0, new Uint8Array([1, 2]).buffer, { bytes: 2, durationMs: 5_000 });
    }

    for (let time = 0; time < 3; time += 1) {
      resetSession();
      const sheet = render(
        <PulseSheet open suggestions={[]} onClose={() => undefined} onOpenHistory={() => undefined} />
      );
      await screen.findByRole('button', { name: 'Pulse history · 2 waiting' });
      await quiet();
      sheet.unmount();

      const page = render(<Waiting />);
      await waitFor(() => expect(screen.getAllByRole('button', { name: /into words$/ })).toHaveLength(2));
      await quiet();
      page.unmount();
    }
    expect(requests).toEqual([]);
    expect(requests).not.toContain(READER);
  });
});
