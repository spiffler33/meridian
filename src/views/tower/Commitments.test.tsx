/**
 * The commitments sheet, over the real store: the records Tower always kept,
 * and nothing that says which of them is next. Every item is invented.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/sync', () => ({ scheduleFlush: vi.fn() }));
vi.mock('../../services/data', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/data')>();
  return { ...actual, createTowerItem: vi.fn(actual.createTowerItem), updateTowerItem: vi.fn(actual.updateTowerItem) };
});

import { closeDb } from '../../lib/db';
import { resetSession } from '../../lib/entities';
import { openLayer, openLayers } from '../../lib/layers';
import { completeTowerItem, createTowerItem, getTowerItems, updateTowerItem } from '../../services/data';
import type { TowerItemInput } from '../../services/data';
import { completeCommitment, getAreaLink, savePreferences, setAreaLink } from '../../services/direction';
import { forgetLayers } from '../direction/testing';
import { CommitmentSheets } from './Commitments';
import { COMMITMENTS_LAYER, towerRef } from './commitment';

/** Tuesday 12 January 2027, 14:15 in Singapore. */
const TUESDAY = Date.parse('2027-01-12T06:15:00.000Z');

let clock = TUESDAY;
/** Each a minute after the last, so that newest first means something. */
async function item(text: string, more: Partial<TowerItemInput> = {}): Promise<string> {
  clock += 60_000;
  vi.setSystemTime(clock);
  return (await createTowerItem({ text, ...more })).id;
}

beforeEach(async () => {
  forgetLayers();
  clock = TUESDAY;
  vi.useFakeTimers({ toFake: ['Date', 'performance'], now: TUESDAY });
  resetSession();
  await savePreferences({ timeZone: 'Asia/Singapore' }, 'journal');
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  forgetLayers();
  resetSession();
  await new Promise(resolve => setTimeout(resolve, 20));
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
  });
});

const sheet = () => screen.getByRole('dialog');
const box = () => within(sheet()).getByLabelText('Something to do');
const circle = (text: string) => within(sheet()).getByRole('checkbox', { name: text });
const words = (list: string) => within(within(sheet()).getByRole('list', { name: list })).getAllByRole('listitem').map(row => row.textContent);
const aMoment = () => act(() => vi.advanceTimersByTime(500));
const stored = async (id: string) => (await getTowerItems(true)).find(one => one.id === id);

async function show(): Promise<void> {
  render(<CommitmentSheets />);
  act(() => openLayer(COMMITMENTS_LAYER));
  await waitFor(() => expect(box()).toBeInTheDocument());
  await act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));
}

describe('the list', () => {
  it('has what was put first, then what has a time, then the newest; and says nothing is late', async () => {
    const old = await item('Mend the jetty', { expectsBy: '2027-01-02' });
    const timed = await item('Lantern order');
    await item('Ask about the sails', { expectsBy: '2027-01-14' });
    const first = await item('Kite permit form');
    await setAreaLink(towerRef(timed), { dueAtMs: Date.parse('2027-01-11T09:00:00Z'), estimateMin: 20 });
    await setAreaLink(towerRef(first), { pinned: true });
    await item('The ferry timetable', { status: 'waiting', waitingOn: 'the harbour office' });
    await item('Boat blessing', { isEvent: true });
    await item('Learn to splice', { status: 'someday' });
    await show();

    expect(words('To do')).toEqual([
      'Kite permit formFirst',
      'Lantern orderDue Mon 11 Jan, 17:00 · 20 min',
      'Ask about the sailsBy Thursday',
      'Mend the jetty',
    ]);
    expect(words('Waiting')).toEqual(['The ferry timetableOn the harbour office']);
    expect(words('To be at')).toEqual(['Boat blessing']);
    // Something to show up to has no circle: being planned is not having been there.
    expect(within(sheet()).queryByRole('checkbox', { name: 'Boat blessing' })).toBeNull();
    expect(sheet().textContent).not.toMatch(/late|overdue|\bnow\b|queue|\d+ (left|more|of)|Learn to splice/i);
    expect((await stored(old))?.expectsBy).toBe('2027-01-02');
  });

  it('is an empty page with a place to write, and no remark', async () => {
    await show();
    expect(sheet().textContent).toBe('CommitmentsAdd');
  });
});

describe('writing one down', () => {
  const add = (text: string) => {
    fireEvent.change(box(), { target: { value: text } });
    fireEvent.submit(box());
  };

  it('is there once it is kept, and the field is ready for another', async () => {
    await show();
    add('  Order rope ');
    await waitFor(() => expect(words('To do')).toEqual(['Order rope']));
    expect(box()).toHaveValue('');
  });

  it('twice at once is one', async () => {
    await show();
    add('Order rope');
    fireEvent.submit(box());
    await waitFor(() => expect(box()).toHaveValue(''));
    expect(await getTowerItems()).toHaveLength(1);
  });

  it('refused, keeps what was typed and says so', async () => {
    await show();
    vi.mocked(createTowerItem).mockRejectedValueOnce(new Error('full'));
    add('Order rope');
    await waitFor(() => expect(within(sheet()).getByText(/^That was not saved/)).toBeInTheDocument());
    expect(box()).toHaveValue('Order rope');
  });

  it('a second line sent while the first is still being written goes when its turn comes', async () => {
    await show();
    add('Order rope');
    add('Oil the oarlocks');
    await waitFor(() => expect(words('To do')).toHaveLength(2));
    expect((await getTowerItems()).map(one => one.text).sort()).toEqual(['Oil the oarlocks', 'Order rope']);
    expect(box()).toHaveValue('');
  });

  it('and still goes when the sheet is closed on it', async () => {
    await show();
    add('Order rope');
    add('Oil the oarlocks');
    cleanup();
    await waitFor(async () => expect((await getTowerItems()).map(one => one.text).sort()).toEqual(['Oil the oarlocks', 'Order rope']));
  });

  it('refused with another line already in the box, names the one that was lost and sends nothing by itself', async () => {
    await show();
    vi.mocked(createTowerItem).mockRejectedValueOnce(new Error('full'));
    add('Order rope');
    add('Oil the oarlocks');
    await waitFor(() => expect(within(sheet()).getByText('“Order rope” was not saved, and is no longer in the box. Type it again.')).toBeInTheDocument());
    expect(box()).toHaveValue('Oil the oarlocks');
    await aMoment();
    expect(await getTowerItems()).toHaveLength(0);
  });
});

describe('the circle', () => {
  it('finishes one where it stands, and a second tap puts it back exactly as it was', async () => {
    const id = await item('Order rope', { status: 'waiting', waitingOn: 'the chandler' });
    const before = await stored(id);
    await show();
    fireEvent.click(circle('Order rope'));
    // Held, and not done until it is kept.
    expect(circle('Order rope')).not.toBeChecked();
    await waitFor(() => expect(circle('Order rope')).toBeChecked());
    expect((await stored(id))?.status).toBe('done');
    expect(words('Waiting')).toEqual(['Order ropeDone']);

    aMoment();
    fireEvent.click(circle('Order rope'));
    await waitFor(() => expect(circle('Order rope')).not.toBeChecked());
    expect(await stored(id)).toEqual(before);
  });

  it('a double tap is one tap', async () => {
    const id = await item('Order rope');
    await show();
    fireEvent.click(circle('Order rope'));
    await waitFor(() => expect(circle('Order rope')).toBeChecked());
    fireEvent.click(circle('Order rope'));
    await act(() => new Promise<void>(resolve => setTimeout(resolve, 30)));
    expect((await stored(id))?.status).toBe('done');
  });

  it('takes one back even when something else has been finished since', async () => {
    const rope = await item('Order rope');
    const sails = await item('Ask about the sails');
    await show();
    fireEvent.click(circle('Order rope'));
    await waitFor(() => expect(circle('Order rope')).toBeChecked());
    await act(async () => void (await completeCommitment(towerRef(sails), Date.now())));
    aMoment();
    fireEvent.click(circle('Order rope'));
    await waitFor(() => expect(circle('Order rope')).not.toBeChecked());
    expect(await stored(rope)).toMatchObject({ status: 'active' });
    expect((await stored(rope))?.doneAt).toBeUndefined();
    expect((await stored(sails))?.status).toBe('done');
  });
});

describe('changing one', () => {
  it('opens over the list, and what is saved there is on its row', async () => {
    const id = await item('Order rope');
    await show();
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Order rope' }));
    await waitFor(() => expect(sheet()).toHaveAccessibleName('Order rope'));
    expect(openLayers()).toEqual([COMMITMENTS_LAYER, `sheet:tower:commit:${id}`]);

    fireEvent.change(within(sheet()).getByLabelText('What it is'), { target: { value: 'Order more rope' } });
    fireEvent.click(within(sheet()).getByLabelText('Waiting'));
    fireEvent.change(within(sheet()).getByLabelText('Waiting on'), { target: { value: 'the chandler' } });
    fireEvent.click(within(sheet()).getByLabelText('Put it first'));
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sheet()).toHaveAccessibleName('Commitments'));
    await waitFor(() => expect(words('Waiting')).toEqual(['Order more ropeFirst · on the chandler']));
    expect((await getAreaLink(towerRef(id)))?.pinned).toBe(true);
  });

  it('refused, leaves everything as it was and what was typed in the field', async () => {
    const id = await item('Order rope');
    await show();
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Order rope' }));
    await waitFor(() => expect(sheet()).toHaveAccessibleName('Order rope'));
    vi.mocked(updateTowerItem).mockRejectedValueOnce(new Error('full'));
    fireEvent.change(within(sheet()).getByLabelText('What it is'), { target: { value: 'Order more rope' } });
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(sheet()).getByText(/^That was not saved/)).toBeInTheDocument());
    expect(within(sheet()).getByLabelText('What it is')).toHaveValue('Order more rope');
    expect((await stored(id))?.text).toBe('Order rope');
  });
});

it('older records are one tap on, and can be brought back', async () => {
  const done = await item('Paint the buoys');
  await completeTowerItem(done);
  await item('Learn to splice', { status: 'someday' });
  await show();
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Older records' }));
  await waitFor(() => expect(words('Done')).toEqual(['Paint the buoys12\u00a0JanuaryBring back']));
  expect(words('Someday')).toEqual(['Learn to spliceBring back']);
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Bring back Paint the buoys' }));
  await waitFor(() => expect(within(sheet()).queryByRole('list', { name: 'Done' })).toBeNull());
  expect(await stored(done)).toMatchObject({ status: 'active' });
  act(() => window.history.back());
  await waitFor(() => expect(sheet()).toHaveAccessibleName('Commitments'));
  expect(words('To do')).toEqual(['Paint the buoys']);
});
