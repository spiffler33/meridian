/**
 * The sheet with a microphone in it: ACCEPTANCE's "Pulse" row, exercised from
 * the owner's side.
 *
 * The microphone, recorder and recogniser are the fakes in `fakes.ts`. Behind
 * them everything is real: the pending store, the journal, the fold, the
 * outbox. So "kept" here means a row in IndexedDB that a fresh open finds, and
 * "saved" means a pulse in the fold — and where a test says the microphone was
 * let go, it asks the track.
 *
 * It is opened the way the shell opens it, too: a click on a control, the layer
 * store, and the browser's own history. What a sheet does on opening depends on
 * what opened it, so a test that only switched it on would be about nothing.
 */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { flushSync } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const scheduleFlushMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/sync', () => ({ scheduleFlush: scheduleFlushMock }));

const codePulseMock = vi.hoisted(() => vi.fn());
vi.mock('../services/coder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/coder')>();
  return { ...actual, codePulse: codePulseMock };
});

const device = vi.hoisted(() => ({ full: false, unreadable: false, refusesNotes: false, refusesDrafts: false }));
vi.mock('../lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/db')>();
  return {
    ...actual,
    enqueue: async (events: Parameters<typeof actual.enqueue>[0]) => {
      if (device.refusesNotes) throw new Error('the outbox is unavailable');
      return actual.enqueue(events);
    },
    appendPendingAudio: async (...args: Parameters<typeof actual.appendPendingAudio>) => {
      if (device.full) throw new actual.DbError('transaction', 'QuotaExceededError: the device is full');
      return actual.appendPendingAudio(...args);
    },
    upsertPendingCapture: async (...args: Parameters<typeof actual.upsertPendingCapture>) => {
      if (device.refusesDrafts) throw new actual.DbError('transaction', 'QuotaExceededError: the device is full');
      return actual.upsertPendingCapture(...args);
    },
    listPendingCaptures: async () => {
      if (device.unreadable) throw new actual.DbError('open', 'another tab is in the way');
      return actual.listPendingCaptures();
    },
  };
});

import {
  appendPendingAudio,
  closeDb,
  getPendingAudio,
  listPendingCaptures,
  openDb,
  peekOutbox,
  putPendingCapture,
} from '../lib/db';
import { newId, resetSession } from '../lib/entities';
import { closeLayer, openLayer, openLayers, resetLayersForTest } from '../lib/layers';
import { useLayer } from '../hooks/useLayer';
import { createPulse, getPulses } from '../services/data';
import type { PulseSheetProps } from './contract';
import { FakeMediaRecorder, FakeRecogniser, installMicrophone, installRecogniser, setVisible } from './fakes';
import type { Microphone, MicrophoneOptions } from './fakes';
import { useIsHistoryPage } from './historyPage';
import { MAX_KEPT_RECORDINGS } from './limits';
import { PulseSheet } from './PulseSheet';
import { chooseProvider } from './settings';
import { browserSpeech, openaiSpeech } from './transcription';
import { clearVoiceKey, saveVoiceKey } from './voiceKey';

const NOW = new Date('2027-01-12T06:15:00.000Z');

let microphone: Microphone;
/** The recorder measures itself with this, so a recording can last without anybody waiting for it. */
let clockMs = 0;

function install(options?: MicrophoneOptions) {
  microphone?.uninstall();
  microphone = installMicrophone(options);
}

function elapse(ms: number) {
  clockMs += ms;
  vi.setSystemTime(new Date(NOW.getTime() + clockMs));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  clockMs = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clockMs);
  resetSession();
  scheduleFlushMock.mockReset();
  codePulseMock.mockReset();
  codePulseMock.mockResolvedValue(null);
  device.full = false;
  device.unreadable = false;
  device.refusesNotes = false;
  device.refusesDrafts = false;
  install();
  hearMovesAsBefore = hearMovesAsChromiumDoes();
});

afterEach(async () => {
  cleanup();
  hearMovesAsBefore();
  window.history.replaceState(null, '');
  resetLayersForTest();
  // Whatever happened, the microphone is not still on.
  expect(microphone.released()).toBe(true);
  microphone.uninstall();
  setVisible(true);
  vi.restoreAllMocks();
  vi.useRealTimers();
  // A recording cut off by the end of a test is still being written down.
  await new Promise((resolve) => setTimeout(resolve, 10));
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

/** The shell's side of it: a microphone in the view behind, and the layer that opens. */
function Shell(props: Omit<PulseSheetProps, 'open'>) {
  const pulse = useLayer('pulse');
  return (
    <>
      <button type="button" onClick={() => openLayer('pulse')}>
        a microphone
      </button>
      <PulseSheet {...props} open={pulse.open} />
    </>
  );
}

/** jsdom tells the page where it has gone in a task of its own, as a browser does. */
const arrival = () =>
  new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));

/** The browser moving through its history. */
const travel = (go: () => void) =>
  act(async () => {
    const arrived = arrival();
    go();
    await arrived;
  });

/**
 * What a move through the history is like in Chromium, measured in the built
 * app: the window's listeners hear of it in the order they were added, whether
 * or not they asked to capture, and React renders between one and the next. So
 * the sheet is up, and has made up its mind, before any listener of its own has
 * been told. jsdom asks the capturing ones first and runs nothing until all of
 * them have answered, and Forward opening a microphone passed every test here.
 */
function hearMovesAsChromiumDoes(): () => void {
  const { addEventListener, removeEventListener } = window;
  const inOrder = (type: string, options?: boolean | AddEventListenerOptions) =>
    type !== 'popstate' ? options : typeof options === 'object' ? { ...options, capture: false } : false;
  window.addEventListener = ((type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) =>
    addEventListener.call(window, type, listener, inOrder(type, options))) as typeof addEventListener;
  window.removeEventListener = ((type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) =>
    removeEventListener.call(window, type, listener, inOrder(type, options))) as typeof removeEventListener;

  // First the layer store, then React, then whatever the sheet adds.
  openLayers();
  const catchUp = () => flushSync(() => undefined);
  window.addEventListener('popstate', catchUp);
  return () => {
    window.removeEventListener('popstate', catchUp);
    window.addEventListener = addEventListener;
    window.removeEventListener = removeEventListener;
  };
}

let hearMovesAsBefore: () => void = () => undefined;

/** The page as it loads: nothing open, or the sheet already up, as a reload finds it. */
function mount({ open = false, ...props }: Partial<PulseSheetProps> = {}) {
  window.history.replaceState(null, '');
  if (open) window.history.pushState({ layers: ['pulse'] }, '');
  resetLayersForTest();
  const onClose = vi.fn();
  const onOpenHistory = vi.fn();
  const onSaved = vi.fn();
  const view = render(
    <Shell suggestions={[]} onClose={onClose} onOpenHistory={onOpenHistory} onSaved={onSaved} {...props} />
  );
  return {
    onClose,
    onOpenHistory,
    onSaved,
    unmount: view.unmount,
    /** The owner's tap on the microphone. */
    tap: () => fireEvent.click(view.getByText('a microphone')),
    back: () => travel(() => window.history.back()),
    forward: () => travel(() => window.history.forward()),
    /** What every way of closing it from the interface comes to: at once, and the history a moment later. */
    hide: async () => {
      const arrived = arrival();
      act(() => closeLayer('pulse'));
      await act(() => arrived);
    },
  };
}

/** Stands in for the Pulse page, as far as the sheet can tell. */
function HistoryPage() {
  useIsHistoryPage();
  return null;
}

const title = (name: string) => screen.findByRole('heading', { name });
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const field = () => screen.getByLabelText('The note') as HTMLTextAreaElement;
const typeNote = (text: string) => fireEvent.change(field(), { target: { value: text } });

/** Tap, allow, and talk for a while. */
async function record(seconds = 12) {
  const view = mount();
  view.tap();
  await title('Recording');
  elapse(seconds * 1000);
  microphone.recorder().hear(1, 2, 3);
  return view;
}

async function recorded(seconds = 12) {
  const view = await record(seconds);
  microphone.recorder().lastPiece = [4, 5];
  fireEvent.click(button('Stop recording'));
  await title('Recorded');
  return view;
}

async function keptSound(id: string): Promise<number[]> {
  return (await getPendingAudio(id)).flatMap((piece) => Array.from(new Uint8Array(piece)));
}

describe('one tap starts and one tap stops', () => {
  it('records on the tap that opened it, and lets go of the microphone on the next', async () => {
    const { tap } = mount();
    expect(microphone.asked()).toBe(0);

    tap();
    await title('Recording');
    expect(microphone.asked()).toBe(1);
    expect(microphone.released()).toBe(false);
    expect(button('Stop recording')).toHaveFocus();

    elapse(12_000);
    microphone.recorder().hear(1, 2, 3);
    fireEvent.click(button('Stop recording'));
    expect(microphone.released()).toBe(true);
    await title('Recorded');
  });

  it('comes up however long it has been sitting closed', async () => {
    const { tap } = mount();
    // Longer than the shared sheet's leave transition. A timer left over from
    // being mounted closed used to take the sheet away again as it opened.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 260));
    });
    tap();
    await title('Recording');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 260));
    });
    expect(screen.getByRole('heading', { name: 'Recording' })).toBeInTheDocument();
    expect(microphone.asked()).toBe(1);
  });

  it('calls a recording a recording: no transcript, nothing to save, and what can be done', async () => {
    await recorded();

    expect(screen.getByText('Kept on this device.')).toBeInTheDocument();
    expect(screen.getByText('There is no transcript. Type it to make it a note.')).toBeInTheDocument();
    expect(screen.getByText('The dictation key on your keyboard works here.')).toBeInTheDocument();
    expect(field().value).toBe('');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByText('0:12')).toBeInTheDocument();
    expect(await getPulses()).toEqual([]);

    // The three ways on.
    fireEvent.click(button('Type it'));
    expect(field()).toHaveFocus();
    expect(button('Keep for later')).toBeEnabled();
    expect(button('Discard the recording')).toBeEnabled();
  });

  it('becomes one note, at the moment the owner began, when it is typed out', async () => {
    const { onSaved } = await recorded();
    const [{ id }] = await listPendingCaptures();

    elapse(5 * 60_000);
    typeNote('the bell rang twice');
    fireEvent.click(button('Save'));
    await title('Saved');

    // The pending id is the pulse's id, and the instant is the tap's.
    expect(await getPulses()).toEqual([{ id, text: 'the bell rang twice', at: NOW.toISOString() }]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    // The sound goes only now that its words are safe.
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
    expect(await getPendingAudio(id)).toEqual([]);
    // One line, one call. Counted by its words: a call from an earlier test can
    // still be on its way here.
    const calls = () => codePulseMock.mock.calls.filter(([text]) => text === 'the bell rang twice').length;
    await waitFor(() => expect(calls()).toBe(1));
  });

  it('puts no sound, and no trace of one, in what will be pushed', async () => {
    await recorded();
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await title('Saved');

    const queued = await peekOutbox();
    const pulses = queued.filter((event) => (event as { entity?: string }).entity === 'pulse');
    expect(pulses).toHaveLength(1);
    expect((pulses[0] as { fields?: unknown }).fields).toEqual({
      text: 'the ferry left early',
      at: NOW.toISOString(),
    });
  });

  it('leaves no sound anywhere on the device but the one store it belongs in', async () => {
    await recorded();
    // Two databases, and one of them is the store it belongs in.
    expect((await indexedDB.databases()).map(({ name }) => name).sort()).toEqual(['meridian', 'meridian-capture']);
    const everywhereElse = async () => {
      const db = await openDb();
      const names = Array.from(db.objectStoreNames);
      const tx = db.transaction(names, 'readonly');
      const found = await Promise.all(
        names.map(
          (name) =>
            new Promise<[string, unknown[]]>((resolve, reject) => {
              const request = tx.objectStore(name).getAll();
              request.onsuccess = () => resolve([name, request.result as unknown[]]);
              request.onerror = () => reject(request.error);
            })
        )
      );
      return found;
    };
    const holdsBytes = (value: unknown): boolean => {
      if (value instanceof ArrayBuffer || ArrayBuffer.isView(value) || value instanceof Blob) return true;
      return typeof value === 'object' && value !== null && Object.values(value).some(holdsBytes);
    };

    // While it is waiting, and again once it has become a note.
    for (const [name, rows] of await everywhereElse()) expect([name, rows.some(holdsBytes)]).toEqual([name, false]);
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await title('Saved');
    const after = await everywhereElse();
    expect(after.map(([name]) => name).sort()).toEqual(['contentCache', 'journalCache', 'meta', 'outbox', 'state']);
    for (const [name, rows] of after) expect([name, rows.some(holdsBytes)]).toEqual([name, false]);
  });

  it('keeps the sound when the save fails, and the same note when it is tried again', async () => {
    await recorded();
    const [{ id }] = await listPendingCaptures();
    typeNote('the ferry left early');

    device.refusesNotes = true;
    fireEvent.click(button('Save'));
    expect(await screen.findByText(/^Not saved\./)).toBeInTheDocument();
    expect(field().value).toBe('the ferry left early');
    expect(await keptSound(id)).toEqual([1, 2, 3, 4, 5]);
    expect(await getPulses()).toEqual([]);

    device.refusesNotes = false;
    elapse(60_000);
    fireEvent.click(button('Save'));
    await title('Saved');
    expect(await getPulses()).toEqual([{ id, text: 'the ferry left early', at: NOW.toISOString() }]);
    await waitFor(async () => expect(await getPendingAudio(id)).toEqual([]));
  });
});

describe('nobody asked for a microphone', () => {
  /** Up, at the field, with the microphone one tap away and nobody having asked for it. */
  async function waitsAtTheField(asked = 0) {
    await title('A quick note');
    // Long enough for a microphone that was going to be asked for to have been.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(microphone.asked()).toBe(asked);
    expect(microphone.released()).toBe(true);
    expect(field()).toBeEnabled();
    expect(button('Record')).toBeEnabled();
  }

  async function startsOnRecord(asked: number) {
    fireEvent.click(button('Record'));
    await title('Recording');
    expect(microphone.asked()).toBe(asked);
  }

  it('when Forward brings the sheet back, straight after a tap and a Back', async () => {
    const view = mount();
    view.tap();
    await title('Recording');
    await view.back();
    expect(microphone.released()).toBe(true);

    await view.forward();
    await waitsAtTheField(1);
    // As often as they go back and forth.
    await view.back();
    await view.forward();
    await waitsAtTheField(1);
    await startsOnRecord(2);
  });

  it('when something else is tapped while Forward is still bringing it up', async () => {
    const view = mount();
    view.tap();
    await title('Recording');
    await view.back();

    await travel(() => {
      window.addEventListener('popstate', () => fireEvent.click(document.body), { once: true });
      window.history.forward();
    });
    await waitsAtTheField(1);
  });

  it('when the page was reloaded with the sheet up', async () => {
    const before = mount();
    before.tap();
    await title('Recording');
    // Everything of the page goes but the browser's history, which still says
    // that the sheet was open.
    before.unmount();
    expect(microphone.released()).toBe(true);
    expect(window.history.state).toEqual({ layers: ['pulse'] });
    install();

    mount({ open: true });
    await waitsAtTheField();
    await startsOnRecord(1);
  });

  it('when Back returns to a view that had its sheet up', async () => {
    // The sheet that was tapped open went with its view. This one arrives open.
    const view = mount({ open: true });
    await waitsAtTheField();

    // And a tap after that is a tap.
    await view.back();
    view.tap();
    await title('Recording');
    expect(microphone.asked()).toBe(1);
  });

  it('when it is opened by its key, which puts the keyboard in the field and not on Record', async () => {
    mount();
    window.addEventListener('keydown', () => openLayer('pulse'), { once: true });
    fireEvent.keyDown(document.body, { key: 'p' });
    await waitsAtTheField();
    expect(field()).toHaveFocus();
  });

  it('when it is opened by anything that is not a tap', async () => {
    mount();
    act(() => openLayer('pulse'));
    await waitsAtTheField();
  });

  it('when the tap came before the last closing had landed, so that it opened in the browser\'s time', async () => {
    const view = mount({ open: true });
    await title('A quick note');
    await travel(() => {
      act(() => closeLayer('pulse'));
      view.tap();
    });
    await waitsAtTheField();
  });

  it('and one tap is one recording, however it is closed', async () => {
    const view = mount();
    view.tap();
    await title('Recording');
    await view.hide();
    await view.forward();
    await waitsAtTheField(1);
  });
});

describe('a microphone that will not start is one plain line and an open field', () => {
  async function typeAndSave() {
    await waitFor(() => expect(field()).toHaveFocus());
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await title('Saved');
    expect((await getPulses()).map((pulse) => pulse.text)).toEqual(['the ferry left early']);
  }

  it.each([
    ['blocked', 'NotAllowedError', 'denied', /^The microphone is blocked for Meridian/],
    ['dismissed', 'NotAllowedError', 'prompt', /^The microphone was not allowed this time/],
    ['missing', 'NotFoundError', undefined, /^No microphone was found/],
    ['busy', 'NotReadableError', undefined, /^The microphone is in use elsewhere/],
    ['broken', 'UnknownError', undefined, /^The microphone could not be started/],
  ] as const)('%s', async (_case, name, permission, line) => {
    install({ permission });
    microphone.refuse(name);
    mount().tap();
    expect(await screen.findByText(line)).toBeInTheDocument();
    await typeAndSave();
  });

  it('on an insecure page', async () => {
    install({ secure: false });
    mount().tap();
    expect(await screen.findByText(/^The microphone only works on a secure address/)).toBeInTheDocument();
    expect(microphone.asked()).toBe(0);
    await typeAndSave();
  });

  it('in a browser that cannot record', async () => {
    install({ supported: [] });
    mount().tap();
    expect(await screen.findByText(/^This browser cannot record/)).toBeInTheDocument();
    expect(microphone.asked()).toBe(0);
    // And it is not offered again a line below having said so.
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
    await typeAndSave();
  });

  it('when this device cannot say what it is already holding', async () => {
    device.unreadable = true;
    mount().tap();
    expect(await screen.findByText(/^This device cannot store a recording right now/)).toBeInTheDocument();
    expect(microphone.asked()).toBe(0);
  });

  it('and can be asked again', async () => {
    microphone.refuse('NotReadableError');
    mount().tap();
    await screen.findByText(/^The microphone is in use elsewhere/);
    install();
    fireEvent.click(button('Record'));
    await title('Recording');
  });
});

describe('when capture\'s own database will not open', () => {
  it.each<[string, () => IDBOpenDBRequest]>([
    [
      'and says so',
      () => {
        throw new DOMException('not allowed here', 'SecurityError');
      },
    ],
    // It never answers. Nothing may wait for it but the microphone.
    ['and never says', () => ({}) as IDBOpenDBRequest],
  ])('%s, a typed note is saved all the same', async (_case, answer) => {
    const open = indexedDB.open.bind(indexedDB);
    vi.spyOn(indexedDB, 'open').mockImplementation((name, version) =>
      name === 'meridian-capture' ? answer() : open(name, version)
    );
    const view = mount({ open: true });
    await title('A quick note');
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await title('Saved');
    expect((await getPulses()).map((pulse) => pulse.text)).toEqual(['the ferry left early']);

    // And asked for a microphone, it says why there is none.
    await view.back();
    view.tap();
    expect(
      await screen.findByText(/^This device cannot store a recording right now/, undefined, { timeout: 4_000 })
    ).toBeInTheDocument();
    expect(microphone.asked()).toBe(0);
    expect(field()).toHaveFocus();
  }, 10_000);
});

describe('typing is as good as talking', () => {
  it('is one tap away while the browser is still asking, and a late yes records nothing', async () => {
    const prompt = microphone.holdPrompt();
    mount().tap();
    await title('Opening the microphone');
    // Give the request time to have been made: that is the case being tested.
    await waitFor(() => expect(microphone.asked()).toBe(1));

    fireEvent.click(button('Type instead'));
    expect(field()).toHaveFocus();
    typeNote('the ferry left early');

    prompt.allow();
    await waitFor(() => expect(microphone.streams).toHaveLength(1));
    await waitFor(() => expect(microphone.released()).toBe(true));
    expect(FakeMediaRecorder.made).toHaveLength(0);
    expect(field().value).toBe('the ferry left early');

    fireEvent.click(button('Save'));
    await title('Saved');
    expect(await getPulses()).toHaveLength(1);
  });

  it('is one tap away while recording, and keeps what was said beside the field', async () => {
    await record();
    fireEvent.click(button('Type instead'));

    expect(microphone.released()).toBe(true);
    // Inside the tap, which is the only moment a phone opens its keyboard.
    expect(field()).toHaveFocus();
    // Before the recorder has even finished.
    typeNote('the ferry');
    await title('Recorded');
    expect(field().value).toBe('the ferry');
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));

    await title('Saved');
    expect(await getPulses()).toEqual([
      { id: expect.any(String), text: 'the ferry left early', at: NOW.toISOString() },
    ]);
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
  });
});

describe('a recording that is cut off is kept, and says why', () => {
  it.each([
    ['the device went away', () => microphone.streams[0].track.end(), /^The recording was interrupted/],
    ['a call came in', () => microphone.streams[0].track.mute(), /^The recording was interrupted/],
    ['the app left the screen', () => setVisible(false), /^The recording stopped when Meridian left the screen/],
    ['the recorder broke', () => microphone.recorder().fail(), /^The recorder stopped by itself/],
  ])('%s', async (_case, cut, line) => {
    await record();
    act(cut);

    // A call is given a moment to be only a blink; everything else is at once.
    expect(await screen.findByText(line, undefined, { timeout: 3_000 })).toBeInTheDocument();
    expect(microphone.released()).toBe(true);
    expect(screen.getByText('There is no transcript. Type it to make it a note.')).toBeInTheDocument();
    const [kept] = await listPendingCaptures();
    expect(kept).toMatchObject({ state: 'waiting', durationMs: 12_000, text: '' });
    expect(await keptSound(kept.id)).toEqual([1, 2, 3]);
  });

  it('reports a recording with nothing in it as nothing, and keeps nothing', async () => {
    const { tap } = mount();
    tap();
    await title('Recording');
    elapse(3_000);
    fireEvent.click(button('Stop recording'));

    expect(await screen.findByText('Nothing was recorded, so nothing was kept.')).toBeInTheDocument();
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
    expect(button('Record')).toBeEnabled();
  });

  it('treats a double tap on the microphone the same way', async () => {
    mount().tap();
    await title('Recording');
    elapse(120);
    microphone.recorder().lastPiece = [9];
    fireEvent.click(button('Stop recording'));
    expect(await screen.findByText('Nothing was recorded, so nothing was kept.')).toBeInTheDocument();
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
  });

  it('says when this device would not store it, and offers the words while the sound is still here', async () => {
    device.full = true;
    await record();
    expect(await screen.findByText(/^This device could not store the whole recording/)).toBeInTheDocument();
    expect(microphone.released()).toBe(true);
    expect(screen.queryByRole('button', { name: 'Keep for later' })).toBeNull();
    expect(button('Play the recording')).toBeEnabled();

    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await title('Saved');
    expect(await getPulses()).toHaveLength(1);
  });
});

describe('the page behind it', () => {
  it('does not hear a key pressed over the sheet, except the one that closes it', async () => {
    // Where the shell listens for its single-letter shortcuts.
    const shell = vi.fn();
    window.addEventListener('keydown', shell);
    try {
      const view = await record();
      fireEvent.keyDown(button('Stop recording'), { key: 'p' });
      fireEvent.keyDown(document.body, { key: '0' });
      expect(shell).not.toHaveBeenCalled();
      expect(microphone.released()).toBe(false);

      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(shell).toHaveBeenCalledTimes(1);

      await view.hide();
      expect(microphone.released()).toBe(true);
      fireEvent.keyDown(document.body, { key: 'p' });
      expect(shell).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener('keydown', shell);
    }
  });
});

describe('throwing it away takes a decision', () => {
  it('Cancel drops the recording and closes, and nothing is kept', async () => {
    const { onClose } = await record();
    fireEvent.click(button('Cancel'));

    expect(microphone.released()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
  });

  it('Cancel while the browser is asking leaves nothing waiting for the answer', async () => {
    const prompt = microphone.holdPrompt();
    const { onClose, tap } = mount();
    tap();
    await title('Opening the microphone');
    await waitFor(() => expect(microphone.asked()).toBe(1));
    fireEvent.click(button('Cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);

    prompt.allow();
    await waitFor(() => expect(microphone.streams).toHaveLength(1));
    await waitFor(() => expect(microphone.released()).toBe(true));
    expect(await listPendingCaptures()).toEqual([]);
  });

  it('Discard asks once, in its own place', async () => {
    await recorded();
    fireEvent.click(button('Discard the recording'));
    expect(await listPendingCaptures()).toHaveLength(1);

    fireEvent.click(button('Discard for good: the recording'));
    await title('A quick note');
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
  });
});

describe('closing never destroys anything', () => {
  type View = Awaited<ReturnType<typeof record>>;
  const ways: [string, (view: View) => Promise<void> | void][] = [
    [
      'its own control',
      (view) => {
        const [mask, cross] = screen.getAllByRole('button', { name: 'Close' });
        expect(mask).toHaveClass('lk-away');
        fireEvent.click(cross);
        expect(view.onClose).toHaveBeenCalledTimes(1);
        return view.hide();
      },
    ],
    [
      'Escape',
      (view) => {
        fireEvent.keyDown(button('Stop recording'), { key: 'Escape' });
        expect(view.onClose).toHaveBeenCalledTimes(1);
        return view.hide();
      },
    ],
    ['Back', (view) => view.back()],
    ['the page going away underneath it', (view) => view.unmount()],
  ];

  it.each(ways)('a recording is stopped and kept by %s', async (_case, close) => {
    const view = await record();
    microphone.recorder().lastPiece = [4];
    await close(view);

    expect(microphone.released()).toBe(true);
    await waitFor(async () => {
      expect(await listPendingCaptures()).toEqual([expect.objectContaining({ state: 'waiting', durationMs: 12_000 })]);
    });
    const [kept] = await listPendingCaptures();
    expect(await keptSound(kept.id)).toEqual([1, 2, 3, 4]);
  });

  it('a sheet closed while the browser is asking never opens the microphone', async () => {
    const prompt = microphone.holdPrompt();
    const view = mount();
    view.tap();
    await title('Opening the microphone');
    await waitFor(() => expect(microphone.asked()).toBe(1));
    await view.back();
    prompt.allow();
    await waitFor(() => expect(microphone.streams).toHaveLength(1));
    await waitFor(() => expect(microphone.released()).toBe(true));
    expect(FakeMediaRecorder.made).toHaveLength(0);
  });

  it('a sheet closed before it had even asked never asks', async () => {
    const view = mount();
    view.tap();
    await view.hide();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(microphone.asked()).toBe(0);
  });

  it('typed words are there the next time, under the same id and the same moment', async () => {
    const view = mount({ open: true });
    await title('A quick note');
    typeNote('the ferry left');
    await view.back();
    await waitFor(async () => expect(await listPendingCaptures()).toHaveLength(1));
    const [{ id }] = await listPendingCaptures();

    elapse(60 * 60_000);
    view.tap();
    expect(await screen.findByText('Not saved last time. It is still here.')).toBeInTheDocument();
    expect(field().value).toBe('the ferry left');
    // The words come first. No microphone was opened over them.
    expect(microphone.asked()).toBe(0);

    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await title('Saved');
    expect(await getPulses()).toEqual([{ id, text: 'the ferry left early', at: NOW.toISOString() }]);
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
  });

  it('typed words are written down while they are being typed, not only once the typing stops', async () => {
    mount({ open: true });
    await title('A quick note');
    const said = 'the ferry left early and nobody was on the quay';
    let written = '';
    // Steadily, with never a pause long enough to look like the end.
    for (let end = 1; end <= said.length && written === ''; end += 1) {
      typeNote(said.slice(0, end));
      await new Promise((resolve) => setTimeout(resolve, 25));
      written = (await listPendingCaptures())[0]?.text ?? '';
    }
    expect(written.length).toBeGreaterThan(0);
    expect(written.length).toBeLessThan(said.length);
    expect(said.startsWith(written)).toBe(true);
  });

  it('typed words survive a page that goes without closing anything', async () => {
    const first = mount({ open: true });
    await title('A quick note');
    typeNote('the ferry left');
    act(() => setVisible(false));
    await waitFor(async () => expect(await listPendingCaptures()).toHaveLength(1));
    // Gone, with nothing of the first sheet left to hand over.
    first.unmount();
    setVisible(true);
    resetSession();

    mount({ open: true });
    await waitFor(() => expect(field().value).toBe('the ferry left'));
  });

  it('words this device will not store at all are still there when the sheet comes back', async () => {
    device.refusesDrafts = true;
    device.refusesNotes = true;
    const view = mount({ open: true });
    await title('A quick note');
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    // Closed before the answer. Neither the draft nor the note is going to land.
    await view.hide();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    expect(await listPendingCaptures()).toEqual([]);

    view.tap();
    await waitFor(() => expect(field().value).toBe('the ferry left early'));
    expect(screen.getByText('Not saved last time. It is still here.')).toBeInTheDocument();
    expect(microphone.asked()).toBe(0);

    device.refusesDrafts = false;
    device.refusesNotes = false;
    fireEvent.click(button('Save'));
    await title('Saved');
    expect(await getPulses()).toEqual([
      { id: expect.any(String), text: 'the ferry left early', at: NOW.toISOString() },
    ]);
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
  });

  it('are not offered back if the note itself landed after all', async () => {
    // Only the draft is refused. The save is slower than the owner closing.
    device.refusesDrafts = true;
    const view = mount({ open: true });
    await title('A quick note');
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await view.hide();
    await waitFor(() => expect(view.onSaved).toHaveBeenCalledTimes(1));

    view.tap();
    await title('Recording');
    expect(screen.queryByText('Not saved last time. It is still here.')).toBeNull();
    expect(await getPulses()).toHaveLength(1);
    fireEvent.click(button('Cancel'));
  });

  it('and when it comes back as another view\'s sheet', async () => {
    device.refusesDrafts = true;
    device.refusesNotes = true;
    const lake = mount({ open: true });
    await title('A quick note');
    typeNote('the ferry left early');
    // Going to another view takes this sheet away for good, not just off screen.
    lake.unmount();
    await new Promise((resolve) => setTimeout(resolve, 40));

    const page = mount();
    page.tap();
    await waitFor(() => expect(field().value).toBe('the ferry left early'));
    device.refusesDrafts = false;
    device.refusesNotes = false;
    fireEvent.click(button('Save'));
    await title('Saved');
    expect(await getPulses()).toHaveLength(1);

    // Once. It is not offered to the next one as well.
    await page.back();
    page.tap();
    await title('Recording');
    fireEvent.click(button('Cancel'));
  });

  it('a save that lands after the sheet has closed is a save, and is not offered back', async () => {
    const view = mount({ open: true });
    await title('A quick note');
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await view.hide();
    await waitFor(() => expect(view.onSaved).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));

    view.tap();
    await title('Recording');
    expect(await getPulses()).toHaveLength(1);
    fireEvent.click(button('Cancel'));
  });

  it('words taken back again leave nothing to be offered', async () => {
    const view = mount({ open: true });
    await title('A quick note');
    typeNote('the ferry');
    act(() => setVisible(false));
    await waitFor(async () => expect(await listPendingCaptures()).toHaveLength(1));
    act(() => setVisible(true));
    typeNote('');
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
    await view.back();
  });

  it('restored words can be thrown away, in two taps', async () => {
    await putPendingCapture({
      id: newId(),
      startedAt: '2027-01-11T06:15:00.000Z',
      state: 'waiting',
      mime: null,
      bytes: 0,
      durationMs: 0,
      text: 'an old thought',
      heardBy: null,
      saved: false,
      updatedAt: 1,
    });
    mount().tap();
    await screen.findByText('Not saved last time. It is still here.');
    fireEvent.click(button('Discard these words'));
    fireEvent.click(button('Discard for good: these words'));
    expect(field().value).toBe('');
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
    expect(button('Record')).toBeEnabled();
  });
});

describe('what is waiting', () => {
  async function leave(count: number) {
    for (let index = 0; index < count; index += 1) {
      const id = newId();
      await putPendingCapture({
        id,
        startedAt: `2027-01-11T06:${String(10 + index)}:00.000Z`,
        state: 'waiting',
        mime: 'audio/mp4',
        bytes: 0,
        durationMs: 0,
        text: '',
        heardBy: null,
        saved: false,
        updatedAt: 1,
      });
      await appendPendingAudio(id, 0, new Uint8Array([1]).buffer, { bytes: 1, durationMs: 5_000 });
    }
  }

  it('is counted, one tap from where it can be finished', async () => {
    await leave(2);
    const { onOpenHistory } = mount({ open: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Pulse history · 2 waiting' }));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);
  });

  it('steps aside when the place to finish it is already underneath', async () => {
    await leave(1);
    const { onClose, onOpenHistory } = mount({ open: true });
    const page = render(<HistoryPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Pulse history · 1 waiting' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenHistory).not.toHaveBeenCalled();

    page.unmount();
    fireEvent.click(button('Pulse history · 1 waiting'));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);
  });

  it('counts a recording kept for later the next time', async () => {
    const view = await recorded();
    fireEvent.click(button('Keep for later'));
    expect(view.onClose).toHaveBeenCalledTimes(1);
    await view.hide();
    // The second recording does not touch the first.
    view.tap();
    await title('Recording');
    fireEvent.click(button('Type instead'));
    expect(await screen.findByRole('button', { name: 'Pulse history · 1 waiting' })).toBeInTheDocument();
  });

  it('refuses a new recording at the limit, says why, and drops none of the old ones', async () => {
    await leave(MAX_KEPT_RECORDINGS);
    const { onOpenHistory, tap } = mount();
    tap();
    expect(await screen.findByText(/^This device is holding as many recordings as it keeps/)).toBeInTheDocument();
    expect(microphone.asked()).toBe(0);
    expect(await listPendingCaptures()).toHaveLength(MAX_KEPT_RECORDINGS);

    fireEvent.click(button('See what is waiting'));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);

    // Typing has no such limit.
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await title('Saved');
  });

  it('does not offer back a note that was saved before a crash', async () => {
    const id = newId();
    await putPendingCapture({
      id,
      startedAt: NOW.toISOString(),
      state: 'waiting',
      mime: null,
      bytes: 0,
      durationMs: 0,
      text: 'the ferry left early',
      heardBy: null,
      saved: false,
      updatedAt: 1,
    });
    await createPulse('the ferry left early', { id, at: NOW.toISOString() });
    resetSession();

    mount().tap();
    await title('Recording');
    expect(screen.queryByText('Not saved last time. It is still here.')).toBeNull();
    expect(await getPulses()).toHaveLength(1);
    fireEvent.click(button('Cancel'));
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
  });

  it('finishes a recording that has words beside it, sound and all', async () => {
    const view = await recorded();
    typeNote('the ferry');
    await view.back();
    await waitFor(async () => expect((await listPendingCaptures())[0].text).toBe('the ferry'));

    view.tap();
    await screen.findByText('Not saved last time. It is still here.');
    await title('Recorded');
    expect(field().value).toBe('the ferry');
    expect(button('Play the recording')).toBeEnabled();
    expect(screen.getByText('0:12')).toBeInTheDocument();
  });
});

describe('a recogniser the owner switched on', () => {
  let remove: () => void = () => undefined;
  beforeEach(() => {
    remove = installRecogniser();
  });
  afterEach(() => remove());

  const listening = async () => {
    await waitFor(() => expect(FakeRecogniser.made).toHaveLength(1));
    return FakeRecogniser.made[0];
  };

  it('is not used, or even made, until they have', async () => {
    await recorded();
    expect(FakeRecogniser.made).toHaveLength(0);
  });

  it('fills the field with what it heard, says who heard it, and leaves the saving to the owner', async () => {
    await chooseProvider(browserSpeech);
    await record();
    const recogniser = await listening();
    fireEvent.click(button('Stop recording'));
    expect(await screen.findByText('Waiting for the recogniser.')).toBeInTheDocument();
    expect(field().value).toBe('');

    act(() => {
      recogniser.settle(['the fairy left early']);
      recogniser.end();
    });
    await waitFor(() => expect(field().value).toBe('the fairy left early'));
    expect(
      screen.getByText('Heard by this browser’s recogniser. It can be wrong: read it before you save.')
    ).toBeInTheDocument();
    expect(await getPulses()).toEqual([]);

    // Corrected before it is saved, and it is the correction that is saved.
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await title('Saved');
    expect((await getPulses()).map((pulse) => pulse.text)).toEqual(['the ferry left early']);
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
  });

  it.each([
    ['heard nothing', (recogniser: FakeRecogniser) => recogniser.end()],
    ['failed', (recogniser: FakeRecogniser) => (recogniser.fail('network'), recogniser.end())],
  ])('that %s leaves a recording and no words', async (_case, answer) => {
    await chooseProvider(browserSpeech);
    await record();
    const recogniser = await listening();
    fireEvent.click(button('Stop recording'));
    await screen.findByText('Waiting for the recogniser.');
    act(() => answer(recogniser));

    expect(await screen.findByText(/^The recogniser returned nothing/)).toBeInTheDocument();
    expect(screen.getByText('There is no transcript. Type it to make it a note.')).toBeInTheDocument();
    expect(field().value).toBe('');
    expect(button('Type it')).toBeEnabled();
  });

  it('does not write over words the owner typed while it was thinking', async () => {
    await chooseProvider(browserSpeech);
    await record();
    const recogniser = await listening();
    fireEvent.click(button('Stop recording'));
    await screen.findByText('Waiting for the recogniser.');
    typeNote('my own words');
    act(() => {
      recogniser.settle(['somebody else’s']);
      recogniser.end();
    });
    await act(async () => undefined);
    expect(field().value).toBe('my own words');
    expect(screen.queryByText(/^Heard by/)).toBeNull();
  });

  it('is stopped when the recording is cancelled, and when the sheet is closed', async () => {
    await chooseProvider(browserSpeech);
    await record();
    const recogniser = await listening();
    fireEvent.click(button('Cancel'));
    expect(recogniser.aborted).toBe(1);
    cleanup();

    FakeRecogniser.made = [];
    const second = await record();
    const next = await listening();
    await second.hide();
    await waitFor(() => expect(next.stopped).toBe(1));
    // What it says after that is kept with the recording, for next time.
    next.settle(['the ferry left early']);
    next.end();
    await waitFor(async () => {
      expect(await listPendingCaptures()).toEqual([
        expect.objectContaining({ text: 'the ferry left early', heardBy: 'this browser’s recogniser' }),
      ]);
    });
    expect(await getPulses()).toEqual([]);
  });
});

describe('a recording sent for its words', () => {
  /**
   * The provider and the client are real. `fetch` is the stand-in, and it is
   * counted: a request is what is charged for, so "sent once" is one request.
   */
  const URL = 'https://api.openai.com/v1/audio/transcriptions';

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
  /** An answer that waits to be given. */
  function held(): { answer: () => Promise<Response>; give: (response: Response) => void } {
    let give: (response: Response) => void = () => undefined;
    const waiting = new Promise<Response>((resolve) => {
      give = resolve;
    });
    return { answer: () => waiting, give };
  }

  const online = (value: boolean) =>
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => value });

  beforeEach(async () => {
    sent = [];
    answers = [says('the gate was left open')];
    online(true);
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
    await chooseProvider(openaiSpeech);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    online(true);
    await clearVoiceKey();
  });

  const HEARD = 'Heard by OpenAI. It can be wrong: read it before you save.';

  it('goes once when the owner stops it, and its words are put in the field to be checked', async () => {
    const waiting = held();
    answers = [waiting.answer];
    const { onSaved } = await recorded();
    const [{ id }] = await listPendingCaptures();

    // Out, and said to be. The recording is kept whatever comes back.
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(screen.getByText('Waiting for the recogniser.')).toBeInTheDocument();
    expect(screen.getByText('Kept on this device.')).toBeInTheDocument();
    expect(field().value).toBe('');
    expect(sent[0].url).toBe(URL);
    expect(sent[0].file.name).toBe('recording.webm');
    // Exactly what was recorded: every piece, in order.
    expect(Array.from(new Uint8Array(await sent[0].file.arrayBuffer()))).toEqual([1, 2, 3, 4, 5]);

    await act(async () => waiting.give(await says('the gate was left open')()));
    await waitFor(() => expect(field().value).toBe('the gate was left open'));
    expect(screen.getByText(HEARD)).toBeInTheDocument();
    // A draft, not a note: nothing is saved until the owner saves it.
    expect(await getPulses()).toEqual([]);
    await waitFor(async () => expect((await listPendingCaptures())[0]).toMatchObject({ id, text: 'the gate was left open', heardBy: 'OpenAI' }));
    expect(await keptSound(id)).toEqual([1, 2, 3, 4, 5]);

    typeNote('the gate was left open again');
    fireEvent.click(button('Save'));
    await title('Saved');
    expect(await getPulses()).toEqual([{ id, text: 'the gate was left open again', at: NOW.toISOString() }]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
    expect(sent).toHaveLength(1);
  });

  it('is not sent when the owner turned to the keyboard instead', async () => {
    await record();
    fireEvent.click(button('Type instead'));
    await title('Recorded');
    typeNote('my own words');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sent).toHaveLength(0);
  });

  it('is not sent when the sheet is closed on it: nobody is there to want the words', async () => {
    const view = await record();
    await view.hide();
    await waitFor(async () => expect((await listPendingCaptures())[0]?.bytes).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sent).toHaveLength(0);
  });

  for (const [what, end] of [
    ['the microphone went away', () => microphone.streams[0].track.end()],
    ['the app left the screen', () => setVisible(false)],
  ] as const) {
    it(`is not sent by itself when ${what}, and is one tap away afterwards`, async () => {
      await record();
      act(() => end());
      await title('Recorded');
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(sent).toHaveLength(0);
      act(() => setVisible(true));

      fireEvent.click(await screen.findByRole('button', { name: 'Turn into words' }));
      await waitFor(() => expect(field().value).toBe('the gate was left open'));
      expect(sent).toHaveLength(1);
    });
  }

  const failures: [string, () => Promise<Response>, RegExp][] = [
    ['the key is refused', refuses(401, 'invalid_api_key'), /^The API key was refused\. Check it in Settings\./],
    ['the account has no credit', refuses(429, 'insufficient_quota'), /^The account behind the API key has no credit left\./],
    ['the service is busy', refuses(429, 'rate_limit_exceeded'), /^The service is turning requests away for the moment\./],
    ['the service fails', refuses(500), /^The words did not come back\./],
    ['it heard nothing', says('   '), /^The recogniser returned nothing\./],
  ];
  for (const [what, answer, line] of failures) {
    it(`says so when ${what}, makes nothing up, and does not try again by itself`, async () => {
      answers = [answer];
      await recorded();
      const [{ id }] = await listPendingCaptures();

      expect(await screen.findByText(line)).toBeInTheDocument();
      expect(field().value).toBe('');
      expect(screen.queryByText(HEARD)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
      // Still here, whole, to be typed out.
      expect(await keptSound(id)).toEqual([1, 2, 3, 4, 5]);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(sent).toHaveLength(1);
    });
  }

  it('tries once more on the owner’s tap, and a second tap is not a second request', async () => {
    const second = held();
    answers = [refuses(500), second.answer];
    await recorded();
    await screen.findByText(/^The words did not come back\./);

    const again = button('Turn into words');
    fireEvent.click(again);
    fireEvent.click(again);
    await waitFor(() => expect(sent).toHaveLength(2));
    // Asking again is moving past the last failure.
    expect(screen.queryByText(/^The words did not come back\./)).toBeNull();
    expect(screen.getByText('Waiting for the recogniser.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn into words' })).toBeNull();

    await act(async () => second.give(await says('the ferry left early')()));
    await waitFor(() => expect(field().value).toBe('the ferry left early'));
    expect(sent).toHaveLength(2);
    expect(Array.from(new Uint8Array(await sent[1].file.arrayBuffer()))).toEqual([1, 2, 3, 4, 5]);
  });

  it('is not sent while the device knows it is offline, and goes when it is back and asked', async () => {
    online(false);
    await recorded();
    expect(await screen.findByText(/^There is no connection, so the recording was not sent\./)).toBeInTheDocument();
    expect(sent).toHaveLength(0);

    online(true);
    fireEvent.click(button('Turn into words'));
    await waitFor(() => expect(field().value).toBe('the gate was left open'));
    expect(sent).toHaveLength(1);
  });

  it('is called back when the owner throws the recording away while it is out', async () => {
    const waiting = held();
    answers = [waiting.answer];
    await recorded();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].signal?.aborted).toBe(false);

    fireEvent.click(button('Discard the recording'));
    fireEvent.click(button('Discard for good: the recording'));
    await waitFor(() => expect(sent[0].signal?.aborted).toBe(true));
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));

    // Whatever it says now is about a recording that is gone.
    await act(async () => waiting.give(await says('too late')()));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(field().value).toBe('');
    expect(await listPendingCaptures()).toEqual([]);
  });

  it('keeps words that come back after the owner started typing out of their way', async () => {
    const waiting = held();
    answers = [waiting.answer];
    await recorded();
    await waitFor(() => expect(sent).toHaveLength(1));

    typeNote('my own words');
    await act(async () => waiting.give(await says('something else')()));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(field().value).toBe('my own words');
    expect(screen.queryByText(HEARD)).toBeNull();
  });

  it('keeps words that come back after the sheet was closed, beside their recording', async () => {
    const waiting = held();
    answers = [waiting.answer];
    const view = await recorded();
    const [{ id }] = await listPendingCaptures();
    await waitFor(() => expect(sent).toHaveLength(1));

    await view.hide();
    await act(async () => waiting.give(await says('the gate was left open')()));
    await waitFor(async () =>
      expect((await listPendingCaptures())[0]).toMatchObject({ id, text: 'the gate was left open', heardBy: 'OpenAI' })
    );
    // Paid for once, and not a note until it is read and saved.
    expect(sent).toHaveLength(1);
    expect(await getPulses()).toEqual([]);
  });

  it('does nothing at all without a key, however it was switched on', async () => {
    await clearVoiceKey();
    await recorded();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sent).toHaveLength(0);
    expect(screen.getByText('There is no transcript. Type it to make it a note.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn into words' })).toBeNull();
    expect(button('Type it')).toBeEnabled();
  });

  it('does nothing at all when it is not what the owner switched on', async () => {
    await chooseProvider(browserSpeech);
    await recorded();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sent).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Turn into words' })).toBeNull();
  });

  it('sends nothing for opening the sheet, typing a note, or saving one', async () => {
    const { tap } = mount();
    tap();
    await title('Recording');
    fireEvent.click(button('Type instead'));
    typeNote('the kite permit came back stamped');
    // The recorder is still letting go; the note can be saved once it has.
    await waitFor(() => expect(button('Save')).toBeEnabled());
    fireEvent.click(button('Save'));
    await title('Saved');
    expect(sent).toHaveLength(0);
  });
});
