/**
 * Year: intentions, months, and one day of them.
 *
 * It used to open on a grade, and its tests pinned how a day was shaded by the
 * share of a list that had been ticked. There is no share here to pin. What is
 * held instead is that everything recorded can be reached however old it is,
 * that a day says what it held and asks for nothing, and that no number is ever
 * set against another.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { closeDb, outboxSize } from '../lib/db';
import { ENTITY, commit, resetSession } from '../lib/entities';
import { openLayer, openLayers, resetLayersForTest } from '../lib/layers';
import { installSyncTriggers } from '../lib/sync';
import { createPulse, toggleCompletion, upsertDailyEntry } from '../services/data';
import { saveGoal } from '../services/direction';
import { liveHabits } from '../services/habits';
import { YearView } from './YearView';
import { dayLayer } from './year/dayLayer';

beforeEach(() => {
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

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
});

const LIGHTS = (['health', 'work', 'family', 'build', 'self'] as const).map(area => ({
  area,
  label: area,
  color: '#158555',
  state: 'quiet' as const,
  tall: 50,
  ariaLabel: area,
}));

async function show(year: number, date: string) {
  const onViewChange = vi.fn();
  const onYearChange = vi.fn();
  render(<YearView selectedYear={year} selectedDate={date} onYearChange={onYearChange} onViewChange={onViewChange} lights={LIGHTS as never} />);
  await screen.findByRole('heading', { name: 'Intentions' });
  return { onViewChange, onYearChange };
}

const SWIM = { area: 'health', kind: 'commitment', text: 'Swim twice a week', name: 'Swim', cadence: { count: 2, per: 'week', unit: 'days' } } as const;

describe('the year', () => {
  it('begins with the five areas, each with its intention where there is one', async () => {
    await saveGoal({ area: 'build', kind: 'wish', text: 'Finish the little boat', intentionYear: 2026 } as never, 'journal');
    await show(2026, '2026-11-24');

    const intentions = screen.getByRole('heading', { name: 'Intentions' }).closest('section')!;
    const rows = within(intentions).getAllByRole('listitem').map(row => row.textContent);
    expect(rows).toEqual(['Health', 'Work', 'Family', 'BuildFinish the little boat', 'Self']);
  });

  it('opens on the month of the day it was given, and the others are one tap away', async () => {
    await show(2026, '2026-11-24');
    expect(screen.getAllByRole('grid').map(grid => grid.getAttribute('aria-label'))).toEqual(['November 2026']);
    fireEvent.click(screen.getByRole('button', { name: /^March/ }));
    expect(screen.getByRole('grid', { name: 'March 2026' })).toBeInTheDocument();
  });

  it('measures nothing against anything', async () => {
    await saveGoal(SWIM as never, 'journal');
    await liveHabits().ready();
    await toggleCompletion('habit-old', '2026-11-24', true);
    await show(2026, '2026-11-24');
    expect(document.body.textContent).not.toMatch(/%|\d+\/\d+|streak|perfect|consisten|days left/i);
  });

  it('tells a day with something on it from one with nothing, however old it is', async () => {
    await upsertDailyEntry('2019-03-04', { reflection: 'A made-up evening.' });
    await show(2019, '2019-03-04');
    expect(screen.getByRole('button', { name: 'Monday 4 March, a note' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tuesday 5 March, nothing recorded' })).toBeInTheDocument();
  });

  it('moves about a month with the arrows, as one stop', async () => {
    await show(2026, '2026-11-24');
    const grid = screen.getByRole('grid');
    expect(within(grid).getAllByRole('button').filter(day => day.tabIndex === 0)).toHaveLength(1);
    const day = within(grid).getByRole('button', { name: /24 November/ });
    day.focus();
    fireEvent.keyDown(day, { key: 'ArrowUp' });
    expect(within(grid).getByRole('button', { name: /17 November/ })).toHaveFocus();
  });
});

describe('a day', () => {
  it('opens over the year, holding what was recorded and nothing to fill in', async () => {
    await toggleCompletion('sleep', '2026-11-24', true);
    await upsertDailyEntry('2026-11-24', { reflection: 'Quiet evening.' });
    const written = await outboxSize();
    await show(2026, '2026-11-24');

    fireEvent.click(screen.getByRole('button', { name: /24 November/ }));

    expect(openLayers()).toEqual(['sheet:day:2026-11-24']);
    const day = await screen.findByRole('dialog', { name: 'Tuesday 24 November' });
    // Ticked without ever being stored, and still called what it was.
    expect(day).toHaveTextContent('Slept 7+');
    expect(await within(day).findByText('Quiet evening.')).toBeInTheDocument();
    expect(within(day).queryByRole('checkbox')).toBeNull();
    expect(within(day).queryByRole('textbox')).toBeNull();
    expect(await outboxSize()).toBe(written);
  });

  it('says what was finished and what was said, in the order it was', async () => {
    await commit([
      {
        entity: ENTITY.towerItem,
        entityId: 'permit',
        type: 'upsert',
        fields: { text: 'Kite permit form', status: 'done', done_at: '2026-11-24T04:00:00Z' },
      },
    ]);
    await createPulse('varnished the spar');
    await show(2026, '2026-11-24');
    openLayer(dayLayer('2026-11-24'));
    const day = await screen.findByRole('dialog', { name: /24 November/ });
    expect(within(day).getByRole('heading', { name: 'Finished' }).closest('section')).toHaveTextContent('Kite permit form');
    // Said today, which is another day.
    expect(day).not.toHaveTextContent('varnished the spar');
  });

  it('with nothing on it says that once, and offers to write', async () => {
    await show(2026, '2026-11-24');
    openLayer(dayLayer('2026-11-10'));
    const day = await screen.findByRole('dialog', { name: /10 November/ });
    expect(day).toHaveTextContent('Nothing is recorded for this day.');
    expect(await within(day).findByRole('button', { name: 'Write a note' })).toBeInTheDocument();
  });

  it('leads from a habit still kept to its own month, over the day', async () => {
    const goal = await saveGoal(SWIM as never, 'journal');
    await liveHabits().habits.check(goal.id, '2026-11-24');
    await show(2026, '2026-11-24');
    openLayer(dayLayer('2026-11-24'));
    const day = await screen.findByRole('dialog', { name: /24 November/ });
    fireEvent.click(await within(day).findByRole('button', { name: 'Swim' }));
    await waitFor(() => expect(openLayers()).toEqual(['sheet:day:2026-11-24', `sheet:habit:${goal.id}`]));
    expect(await screen.findByRole('dialog', { name: 'Swim' })).toBeInTheDocument();
  });
});
