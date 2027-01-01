/**
 * The scene over the real store: what a thumb does to a circle, all the way to
 * the journal's outbox and back to the light on the water.
 *
 * Everything else about the circle is tested against a stand-in port
 * (habits.test.tsx). This is the one place that shows the two halves agree.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import { closeDb, peekOutbox } from '../lib/db';
import type { OutboxRecord } from '../lib/db';
import { ENTITY, resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import { resetLayersForTest } from '../lib/layers';
import { saveGoal, savePreferences } from '../services/direction';
import { createLiveGateway } from '../services/directionGateway';
import { NowView } from './NowView';
import { useNow } from './useNow';
import type { UseNowOptions } from './useNow';

/** Tuesday 12 January 2027, 21:00 in Singapore. */
const NOW = Date.parse('2027-01-12T13:00:00.000Z');

const nowhere = () => undefined;
const OPTIONS: UseNowOptions = {
  calendar: { mirror: null, loaded: true, configured: false, error: null, stale: false },
  goDirection: nowhere,
  goRead: nowhere,
  goYear: nowhere,
  capture: nowhere,
};

function Scene() {
  const [live] = useState(() => createLiveGateway({}));
  return <NowView model={useNow(OPTIONS)} gateway={live.gateway} />;
}

const settled = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));
const light = (name: RegExp) => within(screen.getByRole('group', { name: 'The five lights' })).getByRole('button', { name });
const circle = (title: string) => within(screen.getByRole('dialog')).getByRole('checkbox', { name: new RegExp(`^${title}, `) });
const observed = async () =>
  (await peekOutbox<JournalEvent & OutboxRecord>())
    .filter(event => event.entity === ENTITY.observation)
    .map(event => `${event.type} ${event.entityId}${event.type === 'upsert' ? ` ${String(event.fields.state)}` : ''}`);

function startAgain() {
  cleanup();
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
}

beforeEach(async () => {
  startAgain();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.useFakeTimers({ toFake: ['Date', 'performance'], now: NOW });
  await savePreferences({ timeZone: 'Asia/Singapore' }, 'journal');
  const manual = { manual: true, pulse: 'off' } as const;
  await saveGoal({ id: 'walk', area: 'health', kind: 'wish', text: 'Walk', cadence: { count: 1, per: 'day' }, sources: manual }, 'journal');
  await saveGoal({ id: 'paint', area: 'build', kind: 'wish', text: 'Paint', sources: manual }, 'journal');
  await saveGoal({ id: 'late', area: 'work', kind: 'limit', text: 'Late nights', limit: { max: 2, per: 'week' }, sources: manual }, 'journal');
  await saveGoal({ id: 'hour', area: 'self', kind: 'wish', text: 'An hour that belongs to nobody.' }, 'journal');
  render(<Scene />);
  await waitFor(() => expect(screen.getAllByText('Tuesday, 12 January')).not.toHaveLength(0));
  await settled();
});

afterEach(async () => {
  startAgain();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await settled();
  resetSession();
  await settled();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const gone = indexedDB.deleteDatabase('meridian');
    gone.onsuccess = () => resolve();
    gone.onerror = () => reject(gone.error ?? new Error('deleteDatabase failed'));
  });
});

it('a circle is on the record, in the numbers and on the water, and taken back is out of all three', async () => {
  const before = light(/^Health/).style.getPropertyValue('--tall');
  fireEvent.click(light(/^Health/));
  fireEvent.click(circle('Walk'));
  await waitFor(() => expect(circle('Walk')).toBeChecked());
  expect(await observed()).toEqual(['upsert m:walk:2027-01-12 done']);
  expect(screen.getByRole('dialog')).toHaveTextContent('1 day in January');
  await settled();

  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(light(/^Health/).querySelectorAll('.now-ripple')).toHaveLength(1);
  await waitFor(() => expect(light(/^Health/).style.getPropertyValue('--tall')).not.toBe(before));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  act(() => vi.advanceTimersByTime(1000));
  fireEvent.click(light(/^Health/));
  fireEvent.click(circle('Walk'));
  await waitFor(() => expect(circle('Walk')).not.toBeChecked());
  expect((await observed()).at(-1)).toBe('delete m:walk:2027-01-12');
});

it('a habit with no number, a ceiling’s clear day and a sentence are each what they are', async () => {
  fireEvent.click(light(/^Build/));
  fireEvent.click(circle('Paint'));
  await waitFor(() => expect(circle('Paint')).toBeChecked());
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  fireEvent.click(light(/^Work/));
  fireEvent.click(circle('Late nights'));
  await waitFor(() => expect(circle('Late nights')).toHaveAccessibleName('Late nights, clear today'));
  expect(screen.getByRole('dialog')).toHaveTextContent('1 clear day in January');
  expect(await observed()).toEqual(['upsert m:paint:2027-01-12 done', 'upsert m:late:2027-01-12 missed']);
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  fireEvent.click(light(/^Self/));
  const self = screen.getByRole('dialog');
  expect(within(self).getAllByText('An hour that belongs to nobody.')).toHaveLength(1);
  expect(within(self).queryByRole('checkbox')).toBeNull();
});

it('a habit added from inside its light is kept, and can be ticked there', async () => {
  fireEvent.click(light(/^Self/));
  await settled();
  fireEvent.click(screen.getByRole('button', { name: 'Add a habit to Self' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mend the nets' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Self' })).toBeInTheDocument());
  await waitFor(() => expect(circle('Mend the nets')).toBeInTheDocument());
  fireEvent.click(circle('Mend the nets'));
  await waitFor(() => expect(circle('Mend the nets')).toBeChecked());
  expect(await observed()).toHaveLength(1);
});

it('the morning is covered part by part or whole, by the same reports Direction makes', async () => {
  // A quarter past ten.
  vi.setSystemTime(Date.parse('2027-01-12T02:15:00.000Z'));
  const parts = [
    { id: 'orders', label: 'Orders that cannot wait' },
    { id: 'crew', label: 'A word with the crew' },
  ];
  const window_ = { startMin: 540, endMin: 840, days: [1, 2, 3, 4, 5] };
  await act(() => savePreferences({ workMorning: { enabled: true, window: window_, parts } }, 'journal'));
  await settled();
  fireEvent.click(light(/^Work/));
  await settled();
  const reports = async () =>
    (await peekOutbox<JournalEvent & OutboxRecord>())
      .filter(event => event.entity === ENTITY.areaReport)
      .map(event => `${event.type} ${event.entityId}`);

  fireEvent.click(circle('Morning'));
  await waitFor(() => expect(circle('Morning')).toBeChecked());
  expect(await reports()).toEqual(['upsert morning:2027-01-12:all']);
  await act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));
  act(() => vi.advanceTimersByTime(1000));
  fireEvent.click(circle('Morning'));
  await waitFor(() => expect(circle('Morning')).not.toBeChecked());

  const part = (name: string) => within(screen.getByRole('dialog')).getByRole('checkbox', { name });
  await waitFor(() => expect(part('A word with the crew')).toBeInTheDocument());
  fireEvent.click(part('A word with the crew'));
  await waitFor(() => expect(part('A word with the crew')).toBeChecked());
  expect(screen.getByRole('dialog')).toHaveTextContent('1 of 2 parts recorded');
  fireEvent.click(part('Orders that cannot wait'));
  await waitFor(() => expect(circle('Morning')).toBeChecked());
  expect((await reports()).slice(-2)).toEqual(['upsert morning:2027-01-12:crew', 'upsert morning:2027-01-12:orders']);
  expect(await observed()).toEqual([]);

  // It was not one tap, so the circle takes nothing back: it points at what was.
  await act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));
  act(() => vi.advanceTimersByTime(1000));
  const before = (await reports()).length;
  fireEvent.click(circle('Morning'));
  await settled();
  expect((await reports()).length).toBe(before);
  expect(circle('Morning')).toBeChecked();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Take it back/ }));
  await waitFor(() => expect(circle('Morning')).not.toBeChecked());
  expect(screen.getByRole('dialog')).toHaveTextContent('1 of 2 parts recorded');
});
