/**
 * Two things Settings says about the rest of the app.
 *
 * Its list of habits is the real one or a sentence saying why there is none.
 * There used to be a "reset" here that put the app's own ten on it, in place of
 * whatever the owner had and without storing them, so there is no test of that
 * control: there is one that it is gone.
 *
 * And its list of shortcuts is checked against the hook that answers them, key
 * by key, because a list that is wrong is worse than none.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';

/** The store on the morning it will not answer. Off everywhere else. */
const store = vi.hoisted(() => ({ refuses: false }));

vi.mock('../services/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/data')>();
  return {
    ...actual,
    getHabits: async (...args: Parameters<typeof actual.getHabits>) => {
      if (store.refuses) throw new Error('the local store would not open');
      return actual.getHabits(...args);
    },
  };
});

import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { closeDb } from '../lib/db';
import { resetSession } from '../lib/entities';
import { createHabit, getHabits, updateProfile } from '../services/data';
import { AppProvider } from '../store/AppContext';
import { ThemeProvider } from '../store/ThemeContext';
import { SettingsView } from './SettingsView';

beforeEach(() => {
  resetSession();
  store.refuses = false;
});
afterEach(async () => {
  cleanup();
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

/** One section of the page, by the label on its rule. */
function section(label: string): HTMLElement {
  const found = screen.getByRole('heading', { level: 2, name: label }).closest('section');
  if (found === null) throw new Error(`no section called ${label}`);
  return found;
}

function show(): void {
  render(
    <ThemeProvider>
      <AppProvider>
        <SettingsView />
      </AppProvider>
    </ThemeProvider>
  );
}

/** The page, once the local store has been read. */
async function open(): Promise<HTMLElement> {
  show();
  await waitFor(() => expect(within(section('habits')).getByRole('button', { name: '+ add habit' })).toBeInTheDocument());
  return section('habits');
}

describe('the list of habits', () => {
  it('on a device that has none says so, and offers no list of its own', async () => {
    const habits = await open();

    expect(habits).toHaveTextContent('no habits have been recorded on this device.');
    expect(screen.queryByRole('button', { name: /reset/i })).toBeNull();
    expect(habits).not.toHaveTextContent('Smoke-free');
  });

  it('takes one that is added, and when the last is taken off says that it was, and keeps it', async () => {
    const habits = await open();

    fireEvent.click(within(habits).getByRole('button', { name: '+ add habit' }));
    fireEvent.change(within(habits).getByPlaceholderText('habit name'), { target: { value: 'Evening walk' } });
    fireEvent.click(within(habits).getByRole('button', { name: 'add' }));
    await waitFor(() => expect(within(habits).getByText('Evening walk')).toBeInTheDocument());
    expect(habits).not.toHaveTextContent('no habits have been recorded');

    fireEvent.click(within(habits).getByRole('button', { name: '×' }));
    await waitFor(() =>
      expect(habits).toHaveTextContent('none on the list. what was ticked before is kept, on its own day.')
    );

    // Taken off the list. Still on record, under its own id and name.
    expect(await getHabits()).toEqual([]);
    expect((await getHabits(true)).map(({ label }) => label)).toEqual(['Evening walk']);
  });

  it('is the one that was stored', async () => {
    await createHabit({ label: 'Evening walk', category: 'health' });
    const habits = await open();
    expect(within(habits).getByText('Evening walk')).toBeInTheDocument();
    expect(habits).not.toHaveTextContent(/none on the list|no habits have been recorded/);
  });
});

/**
 * A blank field over something that has not been read looks exactly like a blank
 * one, and the last write to a field wins. So until it has been read nothing can
 * be written over it.
 */
describe('a store that will not answer', () => {
  it('leaves nothing on the page that would write over what it could not read', async () => {
    await createHabit({ label: 'Evening walk', category: 'health' });
    await updateProfile({ personal_context: 'A made-up paragraph.', kcal_target: 2100, display_name: 'Sample' });
    store.refuses = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    show();

    await waitFor(() => expect(within(section('habits')).getByRole('alert')).toHaveTextContent('could not be read'));
    const habits = section('habits');
    expect(within(habits).queryByRole('button', { name: '+ add habit' })).toBeNull();
    const over = () => [
      within(section('ai')).getAllByRole('textbox').at(-1),
      screen.getByRole('spinbutton', { name: 'daily kcal target' }),
      ...within(section('data')).getByText('username').closest('.grid')!.querySelectorAll('input'),
    ];
    expect(over()).toHaveLength(4);
    for (const field of over()) expect(field).toHaveAttribute('readonly');

    store.refuses = false;
    fireEvent.click(within(habits).getByRole('button', { name: 'try again' }));

    await waitFor(() => expect(within(habits).getByText('Evening walk')).toBeInTheDocument());
    for (const field of over()) expect(field).not.toHaveAttribute('readonly');
    expect(over()[0]).toHaveValue('A made-up paragraph.');
    expect(over()[1]).toHaveValue(2100);
  });
});

describe('the list of shortcuts', () => {
  it('holds every key that does something, and none that does not', async () => {
    await open();
    const claimed = [...section('shortcuts').querySelectorAll('.grid > span:first-child')].map((cell) => cell.textContent);

    const act = vi.fn();
    renderHook(() =>
      useKeyboardShortcuts({
        onViewChange: act,
        onCapture: act,
        onGoToToday: act,
        onPreviousDay: act,
        onNextDay: act,
        onOpenWeek: act,
      })
    );
    const printed: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→' };
    const letters = Array.from({ length: 26 }, (_, at) => String.fromCharCode(97 + at));
    const digits = Array.from({ length: 10 }, (_, at) => String(at));
    const answered = [...letters, ...digits, 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
      // A key that is answered is one the browser is not given.
      .filter((key) => !fireEvent.keyDown(window, { key }))
      .map((key) => printed[key] ?? key);

    expect([...claimed].sort()).toEqual([...answered].sort());
  });
});
