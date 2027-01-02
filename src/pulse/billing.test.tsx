/** Network accounting across voice, note analysis, corrections and reloads. */
import { reading } from '../interpret/fixtures';
import { choosePulseAI } from './provider';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDb, getMeta, setMeta } from '../lib/db';
import { resetSession } from '../lib/entities';
import { clearApiKey, saveApiKey } from '../services/claude';
import { CODER_REV } from '../services/coder';
import { correctPulse, createPulse, enrichPulse, getPulses } from '../services/data';
import { createNoteReader } from '../services/interpretation';
import type { LiveNoteReader } from '../services/interpretation';
import { memoryHabits, READER_ADDRESS, READER_KEY, READER_URL, standInReader } from '../services/interpretation.fakes';
import type { StandInReader } from '../services/interpretation.fakes';
import { chooseInterpreter, none as readsNothing, relay, saveRelay } from '../services/interpretationProviders';
import { appendPendingAudio, putPendingCapture } from '../lib/db';
import type { NoteReader } from './contract';
import { KeptRecordings } from './KeptRecordings';
import { PulseSheet } from './PulseSheet';

import { usePending } from './usePending';
import { clearVoiceKey, saveVoiceKey } from './voiceKey';

const CODER = 'https://api.anthropic.com/v1/messages';

const requests: string[] = [];
let answer: () => Promise<Response>;

/** What the API sends back when the model has said `text`. */
const says = (text: string) => async () =>
  new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text }] }), { status: 200 });

const LEDGER = {
  signal: 'note',
  domain: 'garden',
  activity: null,
  people: [],
  span: { start: '2027-01-12T06:15:00.000Z', end: null, approx: false },

  nutrition: null,
  corrections: [],
};
const CODING = JSON.stringify({...reading(), ledger: LEDGER});
const OPENAI = 'https://api.openai.com/v1/responses';
const openAIResponse = () => Response.json({
  status: 'completed', output: [{type:'message',content:[{type:'output_text',text:CODING}]}]
});
let selected: LiveNoteReader;


beforeEach(async () => {
  resetSession();
  requests.length = 0;
  const kept = memoryHabits();
  selected = createNoteReader({ facts: kept.facts, habits: kept.habits });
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
  selected.dispose();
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

async function saveFromSheet(text: string, reader: NoteReader = selected) {
  const view = render(
    <PulseSheet open suggestions={[]} onClose={() => undefined} onOpenHistory={() => undefined} reader={reader} />
  );
  fireEvent.change(screen.getByLabelText('The note'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Saved' });
  return view;
}

describe('a note from the sheet', () => {
  it('is one combined request to the sole Claude key', async () => {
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
    await enrichPulse(id, { ...LEDGER, signal: 'note', links:{ eventId:null }, effects:[], vocabProposal:null, coderRev: CODER_REV - 1 });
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
    await selected.read(corrected);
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
    answer = async () => openAIResponse();
  });

  afterEach(async () => {

    await clearVoiceKey();
  });

  it('defaults split installations to one OpenAI request and enriches the same note', async () => {
    await setMeta('pulse:interpreter', 'claude');
    await setMeta('pulse:transcription','browser-speech');
    await saveFromSheet('planted the second row');
    await waitFor(async () => expect((await getPulses())[0].domain).toBe('garden'));
    await quiet();
    expect(requests).toEqual([OPENAI]);
  });

  it('a deliberate Claude choice sends only one text request', async () => {
    await choosePulseAI('claude');
    answer = says(CODING);
    await saveFromSheet('planted the second row');
    await waitFor(async () => expect((await getPulses())[0].signal).toBe('note'));
    expect(requests).toEqual([CODER]);
  });
  it('never switches to Claude after OpenAI refuses or retries the same note on focus', async () => {
    answer = async () => new Response('', { status:401 });
    await saveFromSheet('an unavailable model');
    await waitFor(() => expect(requests).toEqual([OPENAI]));
    window.dispatchEvent(new Event('focus'));
    await quiet();
    expect(requests).toEqual([OPENAI]);
    expect((await getPulses())[0].text).toBe('an unavailable model');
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

describe('with something switched on to read notes', () => {
  let service: StandInReader;
  let reader: LiveNoteReader;

  beforeEach(async () => {
    vi.stubEnv('VITE_INTERPRETER_ORIGIN', READER_ADDRESS);
    service = standInReader();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push(String(input));
        return String(input) === READER_URL ? service.handle(READER_URL, init) : answer();
      })
    );
    const kept = memoryHabits();
    reader = createNoteReader({ facts: kept.facts, habits: kept.habits });
    await saveRelay({ address: READER_ADDRESS, key: READER_KEY });
    await clearApiKey();
    await chooseInterpreter(relay);
  });

  afterEach(async () => {
    reader.dispose();
    await chooseInterpreter(readsNothing);
    vi.unstubAllEnvs();
  });

  const asked = (url: string) => requests.filter((one) => one === url).length;

  it('preserves an explicitly configured legacy relay on devices without direct keys', async () => {
    await saveFromSheet('planted the second row', reader);
    await screen.findByText(/Nothing in it to check off/);
    await quiet();
    expect(requests).toEqual([READER_URL]);
    expect((await getPulses())[0].text).toBe('planted the second row');
  });

  it('is one request without the coder’s key, and none when it is switched off again', async () => {
    await clearApiKey();
    (await saveFromSheet('planted the second row', reader)).unmount();
    await waitFor(() => expect(requests).toEqual([READER_URL]));
    await chooseInterpreter(readsNothing);
    await saveFromSheet('planted the third row', reader);
    await quiet();
    expect(requests).toEqual([READER_URL]);
  });

  it('neither one failing has the other asked again, and nothing tries twice', async () => {
    answer = says('not JSON');
    service.understands(() => 'no_reading');
    await saveFromSheet('planted the second row', reader);
    await screen.findByText(/did not come back/);
    await quiet();
    expect([asked(CODER), asked(READER_URL)]).toEqual([0, 1]);
    const [row] = await getPulses();
    expect(row).toEqual({ id: row.id, text: 'planted the second row', at: row.at });
  });

  it('a history full of notes stays local across reopening and focus', async () => {
    for (const text of ['one', 'two', 'three']) await createPulse(text);
    const { id } = await createPulse('coded long ago');
    await enrichPulse(id, { ...LEDGER, signal: 'note', links:{ eventId:null }, effects:[], vocabProposal:null, coderRev: CODER_REV - 1 });

    await reader.isOn();
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    resetSession();
    window.dispatchEvent(new Event("focus"));
    await quiet();
    expect([asked(CODER), asked(READER_URL)]).toEqual([0, 0]);
  });

  it('opening the sheet, and words still waiting to be checked in it, cost nothing', async () => {
    await clearApiKey();
    await putPendingCapture({
      id: 'heard',
      startedAt: '2027-01-11T06:10:00.000Z',
      state: 'waiting',
      mime: null,
      bytes: 0,
      durationMs: 0,
      text: 'planted the second crow',
      heardBy: 'OpenAI',
      saved: false,
      updatedAt: 1,
    });
    for (let time = 0; time < 3; time += 1) {
      resetSession();
      const view = render(
        <PulseSheet open suggestions={[]} onClose={() => undefined} onOpenHistory={() => undefined} reader={reader} />
      );
      await screen.findByText(/^Transcribed by OpenAI/);
      await quiet();
      view.unmount();
    }
    expect(requests).toEqual([]);

    // What the owner saved is what is read: their correction, and once.
    render(<PulseSheet open suggestions={[]} onClose={() => undefined} onOpenHistory={() => undefined} reader={reader} />);
    fireEvent.change(await screen.findByLabelText('The note'), { target: { value: 'planted the second row' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/Nothing in it to check off/);
    await quiet();
    expect(requests).toEqual([READER_URL]);
    expect(service.requests.map((one) => [one.noteId, one.text])).toEqual([['heard', 'planted the second row']]);
  });
});
