/**
 * A day's note is never replaced by somebody who has not seen it.
 *
 * Each of these is a way words were lost, or could have been: an old day that
 * opened blank over its note, a write that lands on top of another device's, a
 * field left before its pause was up, a store that refused and was not heard.
 * The store here is the real one; only its refusals are arranged.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  refusesToRead: false,
  refusesToWrite: false,
  /** While set, a write waits for it before it goes in. */
  held: null as Promise<void> | null,
  writes: [] as string[],
}));

vi.mock('../lib/entities', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/entities')>();
  return {
    ...actual,
    hydrate: async () => {
      if (store.refusesToRead) throw new Error('the local store would not open');
      return actual.hydrate();
    },
  };
});

vi.mock('./data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./data')>();
  return {
    ...actual,
    upsertDailyEntry: async (...args: Parameters<typeof actual.upsertDailyEntry>) => {
      if (store.held !== null) await store.held;
      if (store.refusesToWrite) throw new Error('the local store would not take it');
      store.writes.push(`${args[0]} ${args[1].reflection}`);
      return actual.upsertDailyEntry(...args);
    },
  };
});

import { closeDb } from '../lib/db';
import { resetSession } from '../lib/entities';
import { installSyncTriggers } from '../lib/sync';
import { upsertDailyEntry } from './data';
import { keepBoth, openDayNote, readDayNote, replaceDayNote } from './dayNote';
import type { DayNote } from './dayNote';

const DAY = '2026-11-24';

/** What each test left open. */
const left: (() => void)[] = [];

/** What another device, or the past, put on the day. Not counted as a write of ours. */
async function recorded(text: string, date = DAY): Promise<void> {
  await upsertDailyEntry(date, { reflection: text });
  store.writes = [];
}

beforeEach(() => {
  resetSession();
  store.refusesToRead = false;
  store.refusesToWrite = false;
  store.held = null;
  store.writes = [];
});

afterEach(async () => {
  for (const leave of left.splice(0)) leave();
  // The last save of a field that has gone is made after it has.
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

/** The note, with somebody looking at it. */
function opened(date = DAY): { note: DayNote; leave: () => void } {
  const note = openDayNote(date);
  const leave = note.subscribe(() => undefined);
  left.push(leave);
  return { note, leave };
}

async function read(note: DayNote): Promise<void> {
  await vi.waitFor(() => expect(note.getState().recorded).not.toBeNull());
}

const settled = (note: DayNote) =>
  vi.waitFor(() => expect(note.getState()).toMatchObject({ draft: null, problem: null }), { timeout: 3_000 });

describe('replacing a note', () => {
  it('writes over exactly what was being shown', async () => {
    await recorded('A made-up evening.');
    expect(await replaceDayNote(DAY, 'A made-up evening.', 'A made-up evening. And rain.')).toBe(
      'A made-up evening. And rain.'
    );
    expect(await readDayNote(DAY)).toBe('A made-up evening. And rain.');
  });

  it('writes nothing over words that were not, and says what they are', async () => {
    await recorded('A made-up evening.');
    expect(await replaceDayNote(DAY, '', 'x')).toBe('A made-up evening.');
    expect(await readDayNote(DAY)).toBe('A made-up evening.');
    expect(store.writes).toEqual([]);
  });

  it('leaves the rest of the day as it was', async () => {
    await upsertDailyEntry(DAY, { reflection: 'Before.', isHoliday: true, focus: 'made-up' });
    await replaceDayNote(DAY, 'Before.', 'After.');
    const { getDailyDataRange } = await import('./data');
    const { entries } = await getDailyDataRange(DAY, DAY);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ reflection: 'After.', is_holiday: true, focus: 'made-up' });
  });
});

describe('two versions of one note', () => {
  it.each([
    // What arrived, what was being written, what both began from, what is kept.
    ['Walked. Cooked.', 'Walked. Read.', 'Walked.', 'Walked. Cooked.\nRead.'],
    ['Cooked.', 'Read.', '', 'Cooked.\nRead.'],
    ['Cooked.\n', 'Read.', '', 'Cooked.\nRead.'],
    // Changed rather than added to: both, whole.
    ['Walked. Cooked.', 'Ran.', 'Walked.', 'Walked. Cooked.\nRan.'],
    // Cleared here, and more arrived: what arrived was never seen, so it stays.
    ['Walked. Cooked.', '', 'Walked.', 'Walked. Cooked.'],
    // Cleared there while it was being added to here.
    ['', 'Walked. Read.', 'Walked.', 'Walked. Read.'],
  ])('%j with %j over %j is %j', (arrived, draft, over, both) => {
    expect(keepBoth(arrived, draft, over)).toBe(both);
  });
});

describe('a day opened to be written to', () => {
  it('is not known to be empty until it has been read, and takes nothing until then', async () => {
    await recorded('A made-up evening.');
    const { note } = opened();

    expect(note.getState()).toEqual({ recorded: null, draft: null, problem: null });
    note.write('x');
    expect(note.getState().draft).toBeNull();

    await read(note);
    expect(note.getState().recorded).toBe('A made-up evening.');
    expect(store.writes).toEqual([]);
  });

  it('saves what was added to what it says', async () => {
    await recorded('A made-up evening.');
    const { note } = opened();
    await read(note);

    note.write('A made-up evening. And rain.');
    expect(note.getState().draft).toBe('A made-up evening. And rain.');
    await settled(note);

    expect(await readDayNote(DAY)).toBe('A made-up evening. And rain.');
    expect(store.writes).toHaveLength(1);
  });

  it('writes nothing for being looked at, or for a letter typed and taken back', async () => {
    await recorded('A made-up evening.');
    const { note, leave } = opened();
    await read(note);

    note.write('A made-up evening.x');
    note.write('A made-up evening.');
    expect(note.getState().draft).toBeNull();
    leave();

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store.writes).toEqual([]);
  });

  it('saves at once when the field is left, and when the page goes', async () => {
    const { note, leave } = opened();
    await read(note);

    note.write('Left the field.');
    note.settle();
    await settled(note);
    expect(store.writes).toEqual([`${DAY} Left the field.`]);

    note.write('Left the field. And the page.');
    leave();
    await vi.waitFor(async () => expect(await readDayNote(DAY)).toBe('Left the field. And the page.'));
  });

  it('saves when the app is put away', async () => {
    const { note } = opened();
    await read(note);
    note.write('Put away.');

    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    hidden.mockRestore();

    await settled(note);
    expect(await readDayNote(DAY)).toBe('Put away.');
  });
});

describe('words that arrive while others are being written', () => {
  it('are shown at once when nobody is writing', async () => {
    await recorded('From before.');
    const { note } = opened();
    await read(note);

    await recorded('From before. And from the laptop.');

    await vi.waitFor(() => expect(note.getState().recorded).toBe('From before. And from the laptop.'));
  });

  it('are kept with them, and neither takes the place of the other', async () => {
    await recorded('From before.');
    const { note } = opened();
    await read(note);
    note.write('From before. Typed here.');

    await recorded('From before. And from the laptop.');
    // Not pulled out from under the one who is typing.
    expect(note.getState().draft).toBe('From before. Typed here.');
    await settled(note);

    expect(await readDayNote(DAY)).toBe('From before. And from the laptop.\nTyped here.');
  });

  it('a letter typed while a save is on its way is saved after it, and is not an arrival', async () => {
    const { note } = opened();
    await read(note);
    let letGo = (): void => undefined;
    store.held = new Promise((resolve) => {
      letGo = resolve;
    });

    note.write('One');
    note.settle();
    note.write('One two');
    letGo();
    store.held = null;
    await settled(note);

    expect(await readDayNote(DAY)).toBe('One two');
  });

  it('taking back what is on its way to the journal is something to save too', async () => {
    await recorded('From before.');
    const { note } = opened();
    await read(note);
    let letGo = (): void => undefined;
    store.held = new Promise((resolve) => {
      letGo = resolve;
    });

    note.write('From before. Oh no.');
    note.settle();
    note.write('From before.');
    letGo();
    store.held = null;
    await settled(note);

    expect(note.getState().recorded).toBe('From before.');
    expect(await readDayNote(DAY)).toBe('From before.');
  });
});

describe('a store that refuses', () => {
  it('to read: the day is not offered as an empty one, and can be asked for again', async () => {
    await recorded('A made-up evening.');
    store.refusesToRead = true;
    const { note } = opened();

    await vi.waitFor(() => expect(note.getState().problem).toBe('unread'));
    expect(note.getState().recorded).toBeNull();
    note.write('x');
    expect(note.getState().draft).toBeNull();

    store.refusesToRead = false;
    note.retry();
    await read(note);
    expect(note.getState()).toEqual({ recorded: 'A made-up evening.', draft: null, problem: null });
  });

  it('to write: the words stay where they are, it is said, and the next try takes them', async () => {
    const { note } = opened();
    await read(note);
    store.refusesToWrite = true;

    note.write('Only here so far.');
    note.settle();
    await vi.waitFor(() => expect(note.getState().problem).toBe('unsaved'));
    expect(note.getState().draft).toBe('Only here so far.');

    store.refusesToWrite = false;
    note.retry();
    await settled(note);
    expect(await readDayNote(DAY)).toBe('Only here so far.');
  });
});
