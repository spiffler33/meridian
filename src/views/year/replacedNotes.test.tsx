/**
 * Notes given back.
 *
 * The three ways one was written over, each as the events it left in a journal,
 * and the promise that matters more than getting it back: putting one back never
 * takes the place of words the owner was not shown.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { closeDb, enqueue, getDeviceId } from '../../lib/db';
import { resetSession } from '../../lib/entities';
import { installSyncTriggers } from '../../lib/sync';
import { readDayNote, replaceDayNote } from '../../services/dayNote';
import { resetLayersForTest } from '../../lib/layers';
import { NoteVersions } from './NoteVersions';
import { PutBack } from './PutBack';
import { ReplacedNotesLink, ReplacedNotesSheet } from './ReplacedNotes';

const DAY = '2026-11-24';
const OTHER = '2026-11-23';
const LOST = 'Quiet evening, clear head, and the spar is varnished.';

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
  resetSession();
});
afterEach(async () => {
  cleanup();
  await new Promise(resolve => setTimeout(resolve, 0));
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

/** One text after another on a day, a day apart and all in the past, each an event of its own as the old page wrote them. */
async function wrote(day: string, ...texts: string[]): Promise<void> {
  const from = Date.now() - 30 * 86_400_000;
  const device = await getDeviceId();
  await enqueue(
    texts.map((reflection, at) => ({
      id: `${day}-${at}`,
      seq: at + 1,
      device,
      ts: from + at * 86_400_000,
      entity: 'dailyEntry',
      entityId: day,
      type: 'upsert' as const,
      fields: { date: day, reflection },
    }))
  );
  resetSession();
}

async function openList(): Promise<HTMLElement> {
  render(
    <>
      <ReplacedNotesLink />
      <ReplacedNotesSheet />
    </>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Notes that were written over' }));
  const sheet = await screen.findByRole('dialog', { name: 'Notes that were written over' });
  await waitFor(() => expect(within(sheet).queryByText('Reading the journal.')).toBeNull());
  return sheet;
}

describe('the notes that were written over', () => {
  it.each([
    ['a blank, from a day opened and not touched', ''],
    ['one letter, from a day that looked empty', 'x'],
    ['the words of the day stepped from', 'Another day altogether.'],
  ])('lists one lost to %s, and puts it back', async (_how, by) => {
    await wrote(DAY, LOST, by);
    const sheet = await openList();
    expect(within(sheet).getByRole('heading', { name: 'Tuesday, 24 November 2026' })).toBeInTheDocument();
    expect(within(sheet).getByText(LOST)).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Put this back, 24 November' }));

    await waitFor(async () => expect(await readDayNote(DAY)).toBe(LOST));
    expect(await within(sheet).findByText('There are none to put back.')).toBeInTheDocument();
    expect(within(sheet).getByText('Done. Tuesday, 24 November 2026 says it again.')).toBeInTheDocument();
  });

  it('can keep both', async () => {
    await wrote(DAY, LOST, 'Another day altogether.');
    const sheet = await openList();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Keep both, 24 November' }));
    await waitFor(async () => expect(await readDayNote(DAY)).toBe(`Another day altogether.\n${LOST}`));
  });

  it('does not list a note the owner changed, and says plainly when there are none', async () => {
    await wrote(DAY, LOST, `${LOST} And rain.`);
    await wrote(OTHER, LOST, LOST.replace('clear head, ', ''));
    const sheet = await openList();
    expect(within(sheet).getByText('There are none to put back.')).toBeInTheDocument();
    expect(within(sheet).queryByRole('listitem')).toBeNull();
  });
});

describe('putting one back', () => {
  it('never takes the place of words that were not on the screen', async () => {
    await wrote(DAY, LOST, 'x');
    render(<PutBack day={DAY} text={LOST} standing="x" onDone={() => undefined} />);
    // Another device, a moment ago. This page has not drawn it.
    await replaceDayNote(DAY, 'x', 'Written on the laptop.');

    fireEvent.click(screen.getByRole('button', { name: /^Put this back/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The note had changed, so nothing was written.');
    expect(await readDayNote(DAY)).toBe('Written on the laptop.');
  });
});

describe('the earlier versions of a day', () => {
  it('are not mentioned where there are none', async () => {
    await wrote(DAY, LOST);
    const { container } = render(<NoteVersions day={DAY} zone="Asia/Singapore" />);
    await act(() => new Promise(resolve => setTimeout(resolve, 50)));
    expect(container).toBeEmptyDOMElement();
  });

  it('run from the oldest, say when and where each was written, and one put back can itself be undone', async () => {
    const write = (id: string, device: string, at: string, reflection: string) => ({
      id,
      seq: 1,
      device,
      ts: Date.parse(at),
      entity: 'dailyEntry',
      entityId: DAY,
      type: 'upsert' as const,
      fields: { date: DAY, reflection },
    });
    await enqueue([
      write('a', 'laptop01', '2026-11-24T13:04:00Z', LOST),
      write('b', await getDeviceId(), '2026-11-25T01:00:00Z', 'x'),
    ]);
    resetSession();
    render(<NoteVersions day={DAY} zone="Asia/Singapore" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Earlier versions' }));

    const [first, second] = screen.getAllByRole('listitem');
    expect(first).toHaveTextContent(`24 November 2026, 21:04, on another device${LOST}`);
    expect(second).toHaveTextContent('25 November 2026, 09:00 · what it says now');
    expect(within(second).queryByRole('button')).toBeNull();

    fireEvent.click(within(first).getByRole('button', { name: /^Put this back/ }));
    await waitFor(async () => expect(await readDayNote(DAY)).toBe(LOST));
    // What it replaced is an earlier version in its turn.
    await waitFor(() => expect(within(screen.getByText('x').closest('li')!).getByRole('button', { name: /^Put this back/ })).toBeInTheDocument());
  });
});
