/**
 * Tower's way into a commitment.
 *
 * Tower itself is somebody else's and is tested beside itself; what is pinned
 * here is only what was added to it. Every active item can be asked `when?`,
 * nothing else can, a recorded due time is read back in the owner's zone, and a
 * save shows on the row without a reload.
 *
 * Every item is invented.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../../lib/sync', async importOriginal => {
  const actual = await importOriginal<typeof import('../../lib/sync')>();
  return { ...actual, scheduleFlush: vi.fn() };
});
vi.mock('../../services/coder', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/coder')>();
  return { ...actual, codePulse: vi.fn(() => new Promise(() => undefined)) };
});

import { closeDb } from '../../lib/db';
import { resetSession } from '../../lib/entities';
import { createTowerItem, completeTowerItem } from '../../services/data';
import { savePreferences, setAreaLink } from '../../services/direction';
import { AppProvider } from '../../store/AppContext';
import TowerView from '../TowerView';
import { fill, forgetLayers, sheetGone } from '../direction/testing';
import { commitmentWords, committing, towerRef } from './commitment';

/** Tuesday 12 January 2027, 14:15 in Singapore. */
const TUESDAY = Date.parse('2027-01-12T06:15:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const SGT = 'Asia/Singapore';

describe('the words', () => {
  const say = (dueAt: string | null, estimateMin: number | null, zone = SGT) =>
    commitmentWords({ dueAt, estimateMin }, zone, '2027-01-12');

  it('read back a due time as a person would say it from here', () => {
    expect(say('2027-01-12T09:00:00.000Z', 20)).toBe('due 17:00 · 20 min');
    expect(say('2027-01-14T01:00:00.000Z', null)).toBe('due Thu 14 Jan, 09:00');
    expect(say('2028-01-14T01:00:00.000Z', null)).toBe('due Fri 14 Jan 2028, 09:00');
    expect(say(null, 20)).toBe('20 min');
    expect(say(null, null)).toBe('when?');
    expect(commitmentWords(undefined, SGT, '2027-01-12')).toBe('when?');
  });

  it('are in the zone they are asked for, not the machine’s', () => {
    expect(say('2027-01-12T14:00:00.000Z', null)).toBe('due 22:00');
    expect(say('2027-01-12T14:00:00.000Z', null, 'Pacific/Auckland')).toBe('due Wed 13 Jan, 03:00');
  });

  it('never say late', () => {
    expect(say('2027-01-11T09:00:00.000Z', 20)).toBe('due Mon 11 Jan, 17:00 · 20 min');
    expect(say('2027-01-12T01:00:00.000Z', null)).toBe('due 09:00');
  });
});

describe('the layer', () => {
  it('names the item it is about', () => {
    expect(committing([])).toBeNull();
    expect(committing(['journal', 'sheet:light:work'])).toBeNull();
    expect(committing(['sheet:tower:commit:abc'])).toBe('abc');
  });
});

describe('on the Tower', () => {
  beforeEach(async () => {
    forgetLayers();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TUESDAY);
    resetSession();
    await savePreferences({ timeZone: SGT }, 'device');
  });

  afterEach(async () => {
    cleanup();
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

  const show = () =>
    render(
      <AppProvider>
        <TowerView mirror={null} />
      </AppProvider>
    );

  /** Everything on the page that opens a commitment, by its accessible name. */
  const asked = () =>
    screen
      .getAllByRole('button')
      .map(element => element.getAttribute('aria-label') ?? '')
      .filter(name => name.startsWith('when?') || name.startsWith('due '))
      .sort();

  it('asks on every active item, wherever it is on the page, and on nothing else', async () => {
    // A day apart. Tower puts what has waited longest first, and between things
    // written in one instant it has no order to give.
    for (const [day, text] of ['Kite permit form', 'Seed list', 'Lantern glue', 'Oar varnish', 'Bell rope'].entries()) {
      vi.setSystemTime(TUESDAY + day * DAY_MS);
      await createTowerItem({ text });
    }
    await createTowerItem({ text: 'Ferry timetable', status: 'waiting', waitingOn: 'the harbour' });
    await createTowerItem({ text: 'Lighthouse book', status: 'someday' });
    const done = await createTowerItem({ text: 'Borrowed ladder' });
    await completeTowerItem(done.id);
    show();

    await screen.findByText('Kite permit form');
    // The hero and the two behind it; then the rest, once they are asked for.
    expect(asked()).toEqual(['when? Kite permit form', 'when? Lantern glue', 'when? Seed list']);
    fireEvent.click(screen.getByText('[+2 more]'));
    fireEvent.click(screen.getByRole('button', { name: /Follow Up/ }));
    fireEvent.click(screen.getByRole('button', { name: /Someday/ }));
    expect(screen.getByText('Ferry timetable')).toBeInTheDocument();
    expect(screen.getByText('Lighthouse book')).toBeInTheDocument();
    expect(asked()).toEqual([
      'when? Bell rope',
      'when? Kite permit form',
      'when? Lantern glue',
      'when? Oar varnish',
      'when? Seed list',
    ]);
  });

  it('reads back what is recorded', async () => {
    const { id } = await createTowerItem({ text: 'Kite permit form' });
    await setAreaLink(towerRef(id), { dueAtMs: Date.parse('2027-01-12T09:00:00.000Z'), estimateMin: 20 });
    show();

    expect(await screen.findByRole('button', { name: 'due 17:00 · 20 min Kite permit form' })).toHaveTextContent(
      'due 17:00 · 20 min'
    );
  });

  it('opens the sheet for that item, and the row says what was saved without a reload', async () => {
    await createTowerItem({ text: 'Kite permit form' });
    await createTowerItem({ text: 'Seed list' });
    show();

    fireEvent.click(await screen.findByRole('button', { name: 'when? Seed list' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Seed list' }));
    fill(sheet.getByLabelText('Due'), '2027-01-14');
    fill(sheet.getByLabelText('At'), '09:00');
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
    await sheetGone();

    expect(await screen.findByRole('button', { name: 'due Thu 14 Jan, 09:00 Seed list' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'when? Kite permit form' })).toBeInTheDocument();
  });

  it('moves with the day when the app is come back to', async () => {
    const { id } = await createTowerItem({ text: 'Kite permit form' });
    await setAreaLink(towerRef(id), { dueAtMs: Date.parse('2027-01-13T09:00:00.000Z') });
    show();
    await screen.findByText('due Wed 13 Jan, 17:00');

    vi.setSystemTime(Date.parse('2027-01-13T00:00:00.000Z'));
    fireEvent(document, new Event('visibilitychange'));

    await waitFor(() => expect(screen.getByText('due 17:00')).toBeInTheDocument());
  });
});
