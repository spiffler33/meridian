/**
 * What was written about a day, where a day is shown.
 *
 * What it does with the journal is in `services/dayNote.test.ts`. This is the
 * owner's end of the same promise. The ways a note was lost were each a field
 * that was there when nobody had asked for one: blank over an old day's words,
 * carried from one day to the next, or saved as it was before the day had been
 * read. So a day shows its words, and a field only when it is asked for.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { closeDb, outboxSize } from '../lib/db';
import { resetSession } from '../lib/entities';
import { installSyncTriggers } from '../lib/sync';
import { getDailyDataRange, upsertDailyEntry } from '../services/data';
import { addDays, getToday } from '../utils/dates';
import { DayNote } from './DayNote';

beforeEach(() => {
  resetSession();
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

const noteOf = async (day: string) => (await getDailyDataRange(day, day)).entries[0]?.reflection;
const LONG_AGO = addDays(getToday(), -40);
const pause = () => new Promise((resolve) => setTimeout(resolve, 700));

describe('a day forty days back that has a note', () => {
  it('shows it, and what is typed is added to it', async () => {
    await upsertDailyEntry(LONG_AGO, { reflection: 'A made-up evening.' });
    render(<DayNote date={LONG_AGO} />);

    expect(await screen.findByText('A made-up evening.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Edit the note' }));
    const field = screen.getByRole<HTMLTextAreaElement>('textbox');
    expect(field).toHaveValue('A made-up evening.');
    fireEvent.change(field, { target: { value: `${field.value} x` } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(async () => expect(await noteOf(LONG_AGO)).toBe('A made-up evening. x'));
    expect(await screen.findByText('A made-up evening. x')).toBeInTheDocument();
  });

  it('offers nowhere to write until it has been read', () => {
    render(<DayNote date={LONG_AGO} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Reading this day.');
  });
});

describe('going from one day to another', () => {
  const TWELFTH = '2027-01-12';
  const ELEVENTH = '2027-01-11';

  it('writes nothing, and each day keeps its own words', async () => {
    await upsertDailyEntry(TWELFTH, { reflection: 'The twelfth.' });
    await upsertDailyEntry(ELEVENTH, { reflection: 'The eleventh.' });
    const before = await outboxSize();
    const { rerender } = render(<DayNote date={TWELFTH} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the note' }));

    rerender(<DayNote date={ELEVENTH} />);
    expect(await screen.findByText('The eleventh.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    await pause();

    expect(await outboxSize()).toBe(before);
  });

  it('saves what was being written on the day it was written on', async () => {
    await upsertDailyEntry(TWELFTH, { reflection: 'The twelfth.' });
    await upsertDailyEntry(ELEVENTH, { reflection: 'The eleventh.' });
    const { rerender } = render(<DayNote date={TWELFTH} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the note' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'The twelfth. And rain.' } });

    rerender(<DayNote date={ELEVENTH} />);

    await waitFor(async () => expect(await noteOf(TWELFTH)).toBe('The twelfth. And rain.'));
    expect(await noteOf(ELEVENTH)).toBe('The eleventh.');
  });
});
