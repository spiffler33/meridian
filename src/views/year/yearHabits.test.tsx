/**
 * The habits of each area, in Year: the made-up complete profile, five
 * intentions and twelve habits, read through the real importer.
 *
 * In a file of its own because the clock has to be held still before the habits
 * are first read: what has not come cannot be opened, and that depends on today.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

import complete from '../../../docs/meridian-2027/examples/settings-complete.example.json?raw';
import { closeDb } from '../../lib/db';
import { resetSession } from '../../lib/entities';
import { openLayers, resetLayersForTest } from '../../lib/layers';
import { installSyncTriggers } from '../../lib/sync';
import { liveHabits } from '../../services/habits';
import { applySettings, parseSettingsFile } from '../../services/settingsImport';
import { YearView } from '../YearView';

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

describe('the habits of each area', () => {
  const NOW = Date.parse('2027-03-10T00:00:00Z');
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const read = parseSettingsFile(complete);
    if (!read.ok) throw new Error('the made-up profile does not read');
    await applySettings(read.settings, 'journal');
    await liveHabits().ready();
  });
  afterEach(() => vi.useRealTimers());

  const area = (name: string) => within(screen.getByRole('heading', { name: 'Intentions' }).closest('section')!).getByText(name, { exact: true }).closest('li')!;
  const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const twelve = (title: string) => screen.getByRole('list', { name: new RegExp(`^${title}, `) });

  it('are folded under its intention, and say only how many there are', async () => {
    await show(2027, '2027-03-10');
    const controls = ['4 habits, Health', '3 habits, Kite loft', '3 habits, Family', '2 habits, Boatshed'].map(name => screen.getByRole('button', { name }));
    expect(controls.map(control => control.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'false', 'false']);
    expect(screen.queryByRole('button', { name: /^Swim/ })).toBeNull();
    // An intention is whole without a habit.
    expect(area('Self')).toHaveTextContent(/^SelfKeep a corner of each week for wandering$/);
  });

  it('open to the names their light has, each on a line of its own', async () => {
    await show(2027, '2027-03-10');
    open('4 habits, Health');
    expect(screen.getByRole('button', { name: '4 habits, Health' })).toHaveAttribute('aria-expanded', 'true');
    const names = liveHabits().habits.summaries('health').map(habit => habit.title);
    expect(names).toHaveLength(4);
    expect(within(area('Health')).getAllByRole('list', { name: / 2027 month by month$/ }).map(list => list.getAttribute('aria-label'))).toEqual(
      names.map(name => `${name}, 2027 month by month`)
    );
    fireEvent.click(screen.getByRole('button', { name: 'Swim' }));
    expect(openLayers()).toEqual(['sheet:habit:complete-swim']);
  });

  it('say what the year and each month came to, in what the habit is counted in, and leave a blank month blank', async () => {
    const { check, markMissed } = liveHabits().habits;
    for (const day of ['2027-01-12', '2027-01-14', '2027-03-08', '2027-03-09']) await check('complete-swim', day);
    for (const day of ['2027-03-08', '2027-03-09']) await check('complete-stretch', day);
    await check('complete-orchard', '2027-01-16');
    // A ceiling: two days said to be clear of it, and one on which it happened.
    for (const day of ['2027-01-12', '2027-01-13']) await markMissed('complete-suppers', day);
    await check('complete-suppers', '2027-02-02');
    await show(2027, '2027-03-10');
    open('4 habits, Health');
    open('3 habits, Family');

    const swim = twelve('Swim');
    expect(swim.closest('li')).toHaveTextContent('4 days');
    expect(twelve('Stretch').closest('li')).toHaveTextContent('2 days · 2 days in a row');
    expect(within(swim).getAllByRole('button').map(month => month.getAttribute('aria-label'))).toEqual([
      'January, 2 days',
      'February, nothing recorded',
      'March, 2 days',
    ]);
    const february = within(swim).getByRole('button', { name: /^February/ });
    expect(february.textContent).toBe('F');
    // What has not come is a letter, and nothing that can be opened.
    expect(within(swim).getAllByRole('listitem')).toHaveLength(12);
    expect(swim).toHaveTextContent('December, not yet');

    expect(twelve('Orchard').closest('li')).toHaveTextContent('Once');
    expect(twelve('Late suppers').closest('li')).toHaveTextContent('2 clear days · it happened on 1 day');
    expect(within(twelve('Late suppers')).getByRole('button', { name: 'February, it happened on 1 day' }).textContent).toBe('F');
    expect(screen.getByRole('heading', { name: 'Intentions' }).closest('section')!.textContent).not.toMatch(
      /%|\d+\/\d+|\b0\b|\d of \d|streak|perfect|consisten|average|score|best/i
    );
  });

  it('of a year gone by have no run, and all twelve months to open', async () => {
    const { check } = liveHabits().habits;
    for (const day of ['2026-12-30', '2026-12-31', '2027-03-08', '2027-03-09']) await check('complete-swim', day);
    await show(2026, '2026-12-31');
    open('4 habits, Health');
    const swim = twelve('Swim');
    expect(swim.closest('li')).not.toHaveTextContent('in a row');
    expect(within(swim).getAllByRole('button')).toHaveLength(12);
    fireEvent.click(within(swim).getByRole('button', { name: 'December, 2 days' }));
    expect(await within(await screen.findByRole('dialog', { name: 'Swim' })).findByRole('grid', { name: /December 2026/ })).toBeInTheDocument();
  });

  it('are not there in a year that has not begun', async () => {
    await show(2028, '2028-01-01');
    expect(screen.queryByRole('button', { name: /habits?, / })).toBeNull();
  });
});
