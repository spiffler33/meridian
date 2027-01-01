/**
 * The commitment sheet, against the real store.
 *
 * What it writes is the claim, so what is asserted is the outbox: one
 * `areaLink` event with exactly the fields that changed, and no event at all
 * for a save that changed nothing, a cancel, an Escape or a Back. The other
 * half is the zone. A time typed here is a time where the owner lives, and has
 * to land on the right instant from a machine that is somewhere else.
 *
 * Every item is invented.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../../lib/sync', () => ({ scheduleFlush: vi.fn() }));
vi.mock('../../services/direction', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/direction')>();
  return { ...actual, setAreaLink: vi.fn(actual.setAreaLink) };
});

import { closeDb, peekOutbox } from '../../lib/db';
import type { OutboxRecord } from '../../lib/db';
import { resetSession } from '../../lib/entities';
import type { JournalEvent } from '../../lib/journal';
import { openLayer, openLayers } from '../../lib/layers';
import { createTowerItem, updateTowerItem } from '../../services/data';
import { getAreaLink, savePreferences, setAreaLink } from '../../services/direction';
import { fill, forgetLayers, sheetGone } from '../direction/testing';
import { CommitSheet } from './CommitSheet';
import { commitLayer, towerRef } from './commitment';

/** Tuesday 12 January 2027: 14:15 in Singapore, 19:15 in Auckland. */
const TUESDAY = Date.parse('2027-01-12T06:15:00.000Z');
const SGT = 'Asia/Singapore';

beforeEach(async () => {
  forgetLayers();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TUESDAY);
  resetSession();
  await savePreferences({ timeZone: SGT, labels: { build: 'Workshop' } }, 'device');
});

afterEach(async () => {
  cleanup();
  vi.mocked(setAreaLink).mockClear();
  vi.useRealTimers();
  forgetLayers();
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

/** What was written to links: the fields of each event, without the time it was written at. */
async function links(): Promise<Record<string, unknown>[]> {
  const events = await peekOutbox<JournalEvent & OutboxRecord>();
  return events.flatMap(event => {
    if (event.entity !== 'areaLink' || event.type !== 'upsert') return [];
    const { at, ...fields } = event.fields;
    expect(at).toBeTypeOf('string');
    return [fields];
  });
}

const sheet = () => within(screen.getByRole('dialog'));
const field = (label: string) => sheet().getByLabelText(label);
const press = (name: string) => fireEvent.click(sheet().getByRole('button', { name }));

/** Open the sheet for an item, and wait until it holds what is recorded. */
async function open(itemId: string): Promise<void> {
  render(<CommitSheet />);
  act(() => openLayer(commitLayer(itemId)));
  await screen.findByRole('dialog');
}

async function permit(): Promise<string> {
  return (await createTowerItem({ text: 'Kite permit form' })).id;
}

describe('recording one', () => {
  it('is one event, holding what was given and nothing else', async () => {
    const id = await permit();
    await open(id);
    expect(screen.getByRole('dialog', { name: 'Kite permit form' })).toBeInTheDocument();
    expect(sheet().getByText('Commitment')).toBeInTheDocument();
    // By the owner's own names, each with its dot.
    expect(sheet().getAllByRole('checkbox').slice(0, 5).map(box => box.closest('label')?.textContent)).toEqual([
      'Health',
      'Work',
      'Family',
      'Workshop',
      'Self',
    ]);

    fill(field('Due'), '2027-01-14');
    fill(field('At'), '17:00');
    fill(field('Takes, in minutes'), '20');
    fireEvent.click(field('Workshop'));
    press('Save');
    await sheetGone();

    expect(await links()).toEqual([{ areas: ['build'], dueAt: '2027-01-14T09:00:00.000Z', estimateMin: 20 }]);
  });

  it('takes a time on its own as today, and shows the day it took', async () => {
    const id = await permit();
    await open(id);
    expect(field('Due')).toHaveValue('');

    fill(field('At'), '17:00');
    expect(field('Due')).toHaveValue('2027-01-12');
    press('Save');
    await sheetGone();

    expect(await links()).toEqual([{ dueAt: '2027-01-12T09:00:00.000Z' }]);
  });

  it('takes minutes with no due time, and areas with neither', async () => {
    const id = await permit();
    await open(id);
    fill(field('Takes, in minutes'), ' 45 ');
    press('Save');
    await sheetGone();

    act(() => openLayer(commitLayer(id)));
    await screen.findByRole('dialog');
    fireEvent.click(field('Self'));
    press('Save');
    await sheetGone();

    expect(await links()).toEqual([{ estimateMin: 45 }, { areas: ['self'] }]);
  });

  it('takes a time that has already gone by: it is the owner’s fact', async () => {
    const id = await permit();
    await open(id);
    fill(field('Due'), '2027-01-08');
    fill(field('At'), '09:30');
    press('Save');
    await sheetGone();
    expect(await links()).toEqual([{ dueAt: '2027-01-08T01:30:00.000Z' }]);
  });

  it('writes once for a double tap', async () => {
    const id = await permit();
    await open(id);
    fill(field('At'), '17:00');
    press('Save');
    press('Save');
    await sheetGone();
    expect(await links()).toHaveLength(1);
  });
});

describe('the zone', () => {
  it('is the profile’s, on a machine that is somewhere else', async () => {
    await savePreferences({ timeZone: 'Pacific/Auckland' }, 'device');
    // 22:00 on the 12th in Singapore is already three in the morning of the 13th there.
    vi.setSystemTime(Date.parse('2027-01-12T14:00:00.000Z'));
    const id = await permit();
    await open(id);
    expect(sheet().getByText(/These are Pacific\/Auckland times\.$/)).toBeInTheDocument();

    fill(field('At'), '09:00');
    expect(field('Due')).toHaveValue('2027-01-13');
    fill(field('Due'), '2027-01-14');
    press('Save');
    await sheetGone();
    // Thirteen hours ahead of UTC in January.
    expect(await links()).toEqual([{ dueAt: '2027-01-13T20:00:00.000Z' }]);

    act(() => openLayer(commitLayer(id)));
    await screen.findByRole('dialog');
    expect(field('Due')).toHaveValue('2027-01-14');
    expect(field('At')).toHaveValue('09:00');
  });
});

describe('changing one', () => {
  async function recorded(): Promise<string> {
    const id = await permit();
    await setAreaLink(towerRef(id), {
      areas: ['build', 'work'],
      dueAtMs: Date.parse('2027-01-12T09:00:00.000Z'),
      estimateMin: 20,
    });
    return id;
  }

  it('opens on what is recorded, and an unchanged save writes nothing and closes', async () => {
    const id = await recorded();
    await open(id);
    expect(field('Due')).toHaveValue('2027-01-12');
    expect(field('At')).toHaveValue('17:00');
    expect(field('Takes, in minutes')).toHaveValue('20');
    expect(field('Work')).toBeChecked();
    expect(field('Workshop')).toBeChecked();
    expect(field('Self')).not.toBeChecked();

    // There and back is no change either.
    fireEvent.click(field('Self'));
    fireEvent.click(field('Self'));
    press('Save');
    await sheetGone();

    expect(await links()).toHaveLength(1);
  });

  it('writes only what changed', async () => {
    const id = await recorded();
    await open(id);
    fill(field('Takes, in minutes'), '35');
    press('Save');
    await sheetGone();
    expect((await links()).at(-1)).toEqual({ estimateMin: 35 });
  });

  it('leaves a due time recorded to the second alone, unless it is the due time that changed', async () => {
    const id = await permit();
    await setAreaLink(towerRef(id), { dueAtMs: Date.parse('2027-01-12T09:00:30.000Z') });
    await open(id);
    fill(field('Takes, in minutes'), '10');
    press('Save');
    await sheetGone();
    expect((await links()).at(-1)).toEqual({ estimateMin: 10 });
    expect((await getAreaLink(towerRef(id)))?.dueAt).toBe('2027-01-12T09:00:30.000Z');
  });

  it('removes the due time and only that: the minutes and the areas stay', async () => {
    const id = await recorded();
    await open(id);
    press('Remove the due time');
    await sheetGone();

    expect((await links()).at(-1)).toEqual({ dueAt: null });
    expect(await getAreaLink(towerRef(id))).toMatchObject({ areas: ['work', 'build'], dueAt: null, estimateMin: 20 });
  });

  it('keeps minutes that were being changed when the due time was removed', async () => {
    const id = await recorded();
    await open(id);
    fill(field('Takes, in minutes'), '35');
    press('Remove the due time');
    await sheetGone();

    expect((await links()).at(-1)).toEqual({ dueAt: null, estimateMin: 35 });
  });

  it('does not remove it over minutes that cannot be kept', async () => {
    const id = await recorded();
    await open(id);
    const before = await links();
    fill(field('Takes, in minutes'), 'soon');
    press('Remove the due time');

    expect(field('Takes, in minutes')).toHaveFocus();
    expect(await links()).toEqual(before);
  });

  it('offers to remove one only when there is one', async () => {
    const id = await permit();
    await open(id);
    expect(sheet().queryByRole('button', { name: 'Remove the due time' })).toBeNull();
  });

  it('reads both cleared as no due time, and leaves the minutes, which were not cleared', async () => {
    const id = await recorded();
    await open(id);
    fill(field('Due'), '');
    fill(field('At'), '');
    press('Save');
    await sheetGone();
    expect((await links()).at(-1)).toEqual({ dueAt: null });
  });
});

describe('what it will not take', () => {
  it.each(['0', '-5', '2.5', 'twenty'])('minutes of “%s”', async text => {
    const id = await permit();
    await open(id);
    fill(field('Takes, in minutes'), text);
    press('Save');

    expect(field('Takes, in minutes')).toHaveAccessibleDescription('A whole number of minutes, above zero.');
    expect(field('Takes, in minutes')).toHaveFocus();
    expect(await links()).toEqual([]);
  });

  it('a day with no time on it: the app will not make one up', async () => {
    const id = await permit();
    await open(id);
    fill(field('Due'), '2027-01-14');
    press('Save');

    expect(field('At')).toHaveAccessibleDescription('Choose a time as well, or clear the day.');
    expect(field('At')).toHaveFocus();
    expect(await links()).toEqual([]);
  });

  it('a refusal in silence: it says so, and keeps what was typed', async () => {
    const id = await permit();
    await open(id);
    fill(field('At'), '17:00');
    fill(field('Takes, in minutes'), '20');
    vi.mocked(setAreaLink).mockRejectedValueOnce(new Error('the disk is full'));
    press('Save');

    expect(await sheet().findByRole('alert')).toHaveTextContent(
      'That was not saved. What you typed is still here; try again.'
    );
    expect(document.body).not.toHaveTextContent('the disk is full');
    expect(field('At')).toHaveValue('17:00');
    expect(field('Takes, in minutes')).toHaveValue('20');
    expect(await links()).toEqual([]);

    press('Save');
    await sheetGone();
    expect(await links()).toEqual([{ dueAt: '2027-01-12T09:00:00.000Z', estimateMin: 20 }]);
  });
});

describe('leaving it', () => {
  it.each([
    ['Cancel', () => press('Cancel')],
    ['Escape', () => fireEvent.keyDown(field('At'), { key: 'Escape' })],
    ['Back', () => window.history.back()],
  ])('by %s writes nothing', async (_, leave) => {
    const id = await permit();
    await open(id);
    fill(field('At'), '17:00');
    leave();
    await sheetGone();

    expect(await links()).toEqual([]);
    expect(openLayers()).toEqual([]);
  });

  it('starts from what is recorded when it is opened again', async () => {
    const id = await permit();
    await open(id);
    fill(field('At'), '17:00');
    press('Cancel');
    await sheetGone();

    act(() => openLayer(commitLayer(id)));
    await screen.findByRole('dialog');
    expect(field('At')).toHaveValue('');
  });

  it('is still open, on the same item, after a reload', async () => {
    const id = await permit();
    await createTowerItem({ text: 'Seed list' });
    forgetLayers([commitLayer(id)]);
    render(<CommitSheet />);

    expect(await screen.findByRole('dialog', { name: 'Kite permit form' })).toBeInTheDocument();
  });

  it('does not stay open over an item that is no longer something to act on', async () => {
    const id = await permit();
    await updateTowerItem(id, { status: 'done' });
    render(<CommitSheet />);
    act(() => openLayer(commitLayer(id)));

    await waitFor(() => expect(openLayers()).toEqual([]));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
