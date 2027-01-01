/**
 * The field a day's note is written in, on the page that has one.
 *
 * What it does with the journal is in `services/dayNote.test.ts`. This is the
 * owner's end of the same promise, through the real provider and the real page:
 * open an old day, see what it says, and add to it. Two ways of losing a note
 * are held closed here, and each was live (the third, a day opened straight from
 * its address and not touched, needs a real page: `e2e/notes.spec.ts`):
 *
 *   - a day older than a fortnight was never read, so it opened blank over its
 *     note, and one letter typed there replaced it;
 *   - one field served every day, so stepping to another day wrote the note of
 *     the first one over it, with nobody typing anything.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const store = vi.hoisted(() => ({ answers: true }));

vi.mock('../services/dayNote', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/dayNote')>();
  return {
    ...actual,
    // A store that is slow to open, for as long as a test says so.
    openDayNote: (date: string) =>
      store.answers
        ? actual.openDayNote(date)
        : { ...actual.openDayNote(date), subscribe: () => () => undefined },
  };
});

import { closeDb, outboxSize } from '../lib/db';
import { resetSession } from '../lib/entities';
import { installSyncTriggers } from '../lib/sync';
import { getDailyDataRange, upsertDailyEntry } from '../services/data';
import { AppProvider, useApp } from '../store/AppContext';
import { addDays, getToday } from '../utils/dates';
import { HabitsView } from '../views/HabitsView';
import { Records } from './Records';

beforeEach(() => {
  resetSession();
  store.answers = true;
});

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  installSyncTriggers()();
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

/** The page as the app shows it, and a way to step it to another day. */
function openPage(first: string): { goTo: (day: string) => void } {
  const page = (day: string) => (
    <AppProvider>
      <Records>
        <HabitsView selectedDate={day} onPrevious={vi.fn()} onNext={vi.fn()} onDateSelect={vi.fn()} />
      </Records>
    </AppProvider>
  );
  const { rerender } = render(page(first));
  return { goTo: (day) => rerender(page(day)) };
}

const field = () => screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'thoughts' });

async function noteOf(day: string): Promise<string | null | undefined> {
  return (await getDailyDataRange(day, day)).entries[0]?.reflection;
}

const LONG_AGO = addDays(getToday(), -40);

describe('a day forty days back that has a note', () => {
  it('shows the note, and what is typed is added to it', async () => {
    await upsertDailyEntry(LONG_AGO, { reflection: 'A made-up evening.' });
    openPage(LONG_AGO);

    const note = await field();
    expect(note).toHaveValue('A made-up evening.');

    fireEvent.change(note, { target: { value: `${note.value} x` } });
    await waitFor(async () => expect(await noteOf(LONG_AGO)).toBe('A made-up evening. x'), { timeout: 3_000 });
  });

  it('is never shown as an empty one while it is being read', async () => {
    await upsertDailyEntry(LONG_AGO, { reflection: 'A made-up evening.' });
    store.answers = false;
    openPage(LONG_AGO);

    expect(await screen.findByText('reading this day.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByPlaceholderText("what's on your mind?")).toBeNull();
  });
});

describe('going from one day to another', () => {
  const TWELFTH = '2027-01-12';
  const ELEVENTH = '2027-01-11';
  const TENTH = '2027-01-10';

  it('writes nothing, and each day keeps its own words', async () => {
    await upsertDailyEntry(TWELFTH, { reflection: 'The twelfth.' });
    await upsertDailyEntry(ELEVENTH, { reflection: 'The eleventh.' });
    const before = await outboxSize();
    const { goTo } = openPage(TWELFTH);
    expect(await field()).toHaveValue('The twelfth.');

    goTo(ELEVENTH);
    await waitFor(async () => expect(await field()).toHaveValue('The eleventh.'));
    goTo(TENTH);
    await waitFor(async () => expect(await field()).toHaveValue(''));
    // Longer than the pause a save waits for.
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));

    expect(await outboxSize()).toBe(before);
    expect(await noteOf(TWELFTH)).toBe('The twelfth.');
    expect(await noteOf(ELEVENTH)).toBe('The eleventh.');
    expect(await noteOf(TENTH)).toBeUndefined();
  });

  it('saves what was being written on the day it was written on', async () => {
    await upsertDailyEntry(TWELFTH, { reflection: 'The twelfth.' });
    await upsertDailyEntry(ELEVENTH, { reflection: 'The eleventh.' });
    const { goTo } = openPage(TWELFTH);

    fireEvent.change(await field(), { target: { value: 'The twelfth. And rain.' } });
    // Gone within the pause. It used to go with the field.
    goTo(ELEVENTH);

    await waitFor(async () => expect(await noteOf(TWELFTH)).toBe('The twelfth. And rain.'));
    expect(await field()).toHaveValue('The eleventh.');
    expect(await noteOf(ELEVENTH)).toBe('The eleventh.');
  });
});

describe('the rest of the app', () => {
  it('hears about a note, though it was not the provider that wrote it', async () => {
    const day = getToday();
    const said: string[] = [];
    function Elsewhere() {
      said.push(useApp().getDailyData(day).reflection);
      return null;
    }
    render(
      <AppProvider>
        <Elsewhere />
        <Records>
          <HabitsView selectedDate={day} onPrevious={vi.fn()} onNext={vi.fn()} onDateSelect={vi.fn()} />
        </Records>
      </AppProvider>
    );

    const note = await field();
    fireEvent.change(note, { target: { value: 'Written today.' } });
    fireEvent.blur(note);

    await waitFor(() => expect(said.at(-1)).toBe('Written today.'));
  });
});
