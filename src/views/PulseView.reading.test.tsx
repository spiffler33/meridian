/**
 * The Pulse page with something switched on to read notes: what is sent from it
 * and when, and what becomes of a habit's day as its lines are put right.
 *
 * The journal, the live habit ports and the page are real. What reads a note is
 * a stand-in that counts what it is sent.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/sync')>()), scheduleFlush: vi.fn() }));
vi.mock('../services/coder', async (importOriginal) => ({ ...(await importOriginal<typeof import('../services/coder')>()), codePulse: async () => null }));

import { did, GOALS, on } from '../interpret/fixtures';
import { closeDb, putCachedFile } from '../lib/db';
import { resetSession } from '../lib/entities';
import { announceCaptureChanged } from '../pulse/changes';
import { createPulse, getPulses } from '../services/data';
import { saveGoal } from '../services/direction';
import { createHabitPorts } from '../services/habits';
import type { LiveHabits } from '../services/habits';
import { createNoteReader } from '../services/interpretation';
import type { LiveNoteReader } from '../services/interpretation';
import { READER_ADDRESS, READER_KEY, standInReader } from '../services/interpretation.fakes';
import type { StandInReader } from '../services/interpretation.fakes';
import { chooseInterpreter, none, relay, saveRelay } from '../services/interpretationProviders';
import { AppProvider } from '../store/AppContext';
import { addDays, getToday } from '../utils/dates';
import { PulseView } from './PulseView';

const NOW = new Date('2027-01-14T12:00:00.000Z');
let service: StandInReader;
let ports: LiveHabits;
let reader: LiveNoteReader;
let today: string;
let yesterday: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  resetSession();
  today = getToday();
  yesterday = addDays(today, -1);
  vi.stubEnv('VITE_INTERPRETER_ORIGIN', READER_ADDRESS);
  service = standInReader();
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => service.handle(String(url), init)));
  for (const { id, area, kind, text, name, cadence, sources } of GOALS.slice(0, 2)) {
    await saveGoal({ id, area, kind, text, name, cadence, sources }, 'journal');
  }
  await saveRelay({ address: READER_ADDRESS, key: READER_KEY });
  await chooseInterpreter(relay);
  ports = createHabitPorts();
  reader = createNoteReader({ facts: ports.facts, habits: ports.habits, ready: ports.ready });
});

afterEach(async () => {
  cleanup();
  reader.dispose();
  ports.dispose();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await closeDb();
  for (const name of ['meridian', 'meridian-capture']) {
    await new Promise<void>((resolve) => {
      const gone = indexedDB.deleteDatabase(name);
      gone.onsuccess = gone.onerror = () => resolve();
    });
  }
  resetSession();
});

function Page() {
  const [day, setDay] = useState(today);
  return (
    <AppProvider>
      <PulseView selectedDate={day} onDateSelect={setDay} reader={reader} />
    </AppProvider>
  );
}
const status = (goalId: string, day = today) => ports.day(goalId, day)?.status;
const quiet = () => new Promise((resolve) => setTimeout(resolve, 60));

/** The line's own two taps, and then its words. */
async function correct(text: string) {
  fireEvent.click(await screen.findByLabelText(/^actions for the pulse at/));
  fireEvent.click(screen.getByRole('button', { name: 'correct' }));
  const editor = screen.getByLabelText(/^correct the pulse at/);
  fireEvent.change(editor, { target: { value: text } });
  fireEvent.keyDown(editor, { key: 'Enter' });
}

/** A note already read once, in the sheet, that said the swim was done. */
async function swamNote(at = NOW.toISOString(), day = today) {
  service.understands(() => ({ observations: [did('swim', on(day), 'swam')] }));
  const { id, text } = await createPulse('swam', { id: `note-${at}`, at });
  await reader.read({ id, at, text });
  expect(status('swim', day)).toBe('confirmed');
  return id;
}

it('opening it, looking at other days and hearing of other notes sends nothing', async () => {
  await createPulse('from before');
  render(<Page />);
  await screen.findByText('from before');
  fireEvent.click(screen.getByLabelText('previous day'));
  await screen.findByText('No notes on this device for this day.');
  fireEvent.click(screen.getByLabelText('next day'));
  await screen.findByText('from before');
  await createPulse('from elsewhere');
  announceCaptureChanged();
  await screen.findByText('from elsewhere');
  await quiet();
  expect(service.requests).toHaveLength(0);
});

it('shows what a pull brings while the page is open, and lets go of what another device deleted', async () => {
  render(<Page />);
  // Not known to be empty until the store has said so.
  expect(screen.getByText('Looking for this day’s notes.')).toBeInTheDocument();
  await screen.findByText('No notes on this device for this day.');

  // As a pull does it: another device's file into the cache, and the session let go.
  const line = (seq: number, type: 'upsert' | 'delete', entityId: string) =>
    JSON.stringify({
      id: `elsewhere-${seq}`, device: 'elsewhere', seq, ts: NOW.getTime() + seq, type, entity: 'pulse', entityId,
      ...(type === 'upsert' ? { fields: { text: `note ${entityId}`, at: new Date(NOW.getTime() - 60_000 * seq).toISOString() } } : {}),
    });
  const path = 'journal/2027-01.elsewhere.jsonl';
  const pull = async (lines: string[], sha: string) => {
    await putCachedFile({ path, text: `${lines.join('\n')}\n`, sha, fetchedAt: 1 });
    resetSession();
  };
  const three = [line(1, 'upsert', 'one'), line(2, 'upsert', 'two'), line(3, 'upsert', 'three')];
  await pull(three, 'a');
  for (const text of ['note one', 'note two', 'note three']) expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.queryByText(/^No notes/)).toBeNull();

  await pull([...three, line(4, 'delete', 'two')], 'b');
  await waitFor(() => expect(screen.queryByText('note two')).toBeNull());
  expect(screen.getByText('note one')).toBeInTheDocument();
  expect(service.requests).toHaveLength(0);
});

it('a line typed here is read once, and its receipt is under it', async () => {
  service.understands(() => ({ observations: [did('walk', on(today), 'walked')] }));
  render(<Page />);
  const box = await screen.findByLabelText('capture a pulse');
  fireEvent.change(box, { target: { value: 'walked' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  const undo = await screen.findByRole('button', { name: 'Undo Walk, today' });
  expect(undo.closest('li.grid')).toHaveTextContent('walked');
  expect(status('walk')).toBe('confirmed');
  fireEvent.click(undo);
  await screen.findByRole('button', { name: 'Check off Walk, today' });
  expect(status('walk')).toBe('unknown');
  expect(service.requests).toHaveLength(1);
});

it('a corrected line gives up what it said, is read again once, and a tap for the day is still there', async () => {
  const was = await swamNote();
  await ports.habits.check('swim', today);
  const before = service.requests.length;
  render(<Page />);
  await screen.findByText('swam');
  service.understands(() => ({ observations: [did('walk', on(today), 'walked')] }));
  await correct('walked');
  await screen.findByRole('button', { name: 'Undo Walk, today' });
  expect(service.requests).toHaveLength(before + 1);
  expect(ports.facts.recordedFrom(was)).toEqual([]);
  expect(ports.day('swim', today)).toMatchObject({ status: 'confirmed', checkedByHand: true });
  expect(ports.day('swim', today)?.sources.map((one) => one.source)).toEqual(['manual']);
  const [row] = await getPulses();
  expect(row).toMatchObject({ text: 'walked', at: NOW.toISOString() });
});

it('the same words again are neither a correction nor a request', async () => {
  await swamNote();
  render(<Page />);
  await screen.findByText('swam');
  await correct('swam');
  await quiet();
  expect(service.requests).toHaveLength(1);
  expect(status('swim')).toBe('confirmed');
});

it('a deleted line takes back what it said and nothing else', async () => {
  await ports.habits.check('walk', today);
  await swamNote();
  render(<Page />);
  fireEvent.click(await screen.findByLabelText(/^actions for the pulse at/));
  fireEvent.click(screen.getByRole('button', { name: 'delete' }));
  await waitFor(() => expect(status('swim')).toBe('unknown'));
  expect(status('walk')).toBe('confirmed');
  expect(service.requests).toHaveLength(1);
});

it('a day that is over can be put right, has no box and no eating on it, and has no tomorrow past today', async () => {
  const at = new Date(NOW.getTime() - 86_400_000).toISOString();
  await swamNote(at, yesterday);
  render(<Page />);
  await screen.findByLabelText('capture a pulse');
  fireEvent.click(screen.getByLabelText('previous day'));
  await screen.findByText('swam');
  expect(screen.queryByLabelText('capture a pulse')).toBeNull();
  service.understands(() => ({ observations: [did('walk', on(yesterday), 'walked')] }));
  await correct('walked');
  await screen.findByRole('button', { name: 'Undo Walk, yesterday' });
  // Read as of the day it was said, and not as of now.
  expect(service.requests.at(-1)).toMatchObject({ day: yesterday, at });
  expect([status('swim', yesterday), status('walk', yesterday), status('walk')]).toEqual(['unknown', 'confirmed', 'unknown']);
  fireEvent.click(screen.getByLabelText('next day'));
  fireEvent.click(await screen.findByLabelText('next day'));
  expect(await screen.findByLabelText('capture a pulse')).toBeInTheDocument();
});

it('a line never read can be, by a tap of its own, once', async () => {
  await createPulse('walked, with no connection at the time', { id: 'offline', at: NOW.toISOString() });
  service.understands(() => ({ observations: [did('walk', on(today), 'walked')] }));
  render(<Page />);
  const more = await screen.findByLabelText(/^actions for the pulse at/);
  fireEvent.click(more);
  expect(service.requests).toHaveLength(0);
  fireEvent.click(await screen.findByRole('button', { name: 'read it' }));
  await screen.findByRole('button', { name: 'Undo Walk, today' });
  expect(service.requests.map((one) => [one.noteId, one.at])).toEqual([['offline', NOW.toISOString()]]);
  fireEvent.click(more);
  await screen.findByRole('button', { name: 'correct' });
  expect(screen.queryByRole('button', { name: 'read it' })).toBeNull();
});

it('with nothing switched on a correction is only a correction', async () => {
  await chooseInterpreter(none);
  await createPulse('swam');
  render(<Page />);
  await screen.findByText('swam');
  fireEvent.click(await screen.findByLabelText(/^actions for the pulse at/));
  expect(screen.queryByRole('button', { name: 'read it' })).toBeNull();
  fireEvent.click(screen.getByLabelText(/^actions for the pulse at/));
  await correct('walked');
  await screen.findByText('walked');
  await quiet();
  expect(service.requests).toHaveLength(0);
  expect(screen.queryByRole('region', { name: 'What was understood' })).toBeNull();
});
