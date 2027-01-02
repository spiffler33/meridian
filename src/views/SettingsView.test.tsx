/**
 * What Settings holds, what it no longer offers, and that its list of shortcuts
 * is true: that is checked against the hook that answers them, key by key.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';

/** The store on the morning it will not answer. Off everywhere else. */
const store = vi.hoisted(() => ({ refuses: false }));

vi.mock('../services/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/data')>();
  return {
    ...actual,
    getPacks: async (...args: Parameters<typeof actual.getPacks>) => {
      if (store.refuses) throw new Error('the local store would not open');
      return actual.getPacks(...args);
    },
  };
});

import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { resetLayersForTest } from '../lib/layers';
import { closeDb, peekOutbox } from '../lib/db';
import { resetSession } from '../lib/entities';
import { updateProfile } from '../services/data';
import { getProfile } from '../services/direction';
import { createLiveGateway } from '../services/directionGateway';
import { AppProvider } from '../store/AppContext';
import { ThemeProvider } from '../store/ThemeContext';
import { LEGACY_HABITS } from '../types';
import { SEEDS } from './direction/dev/seeds';
import { createFakeGateway } from './direction/fakeGateway';
import { SettingsView } from './SettingsView';

beforeEach(() => {
  resetSession();
  store.refuses = false;
});
afterEach(async () => {
  cleanup();
  history.replaceState(null, '', '#view=settings');
  resetLayersForTest();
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
        <SettingsView gateway={createFakeGateway(SEEDS.empty)} />
      </AppProvider>
    </ThemeProvider>
  );
}

/** The page, once the local store has been read. */
async function open(): Promise<HTMLElement> {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Advanced' }));
  return waitFor(() => section('shortcuts'));
}

/** What the old page offered, and what was written for it stays in the journal. */
describe('what is not here any more', () => {
  it('is a personality, a paragraph for it, a list of habits and a way to get the ten back', async () => {
    await open();
    expect(screen.queryByText(/stoic|friendly|wise/i)).toBeNull();
    expect(screen.queryByRole('textbox', { name: /context/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /reset|add habit/i })).toBeNull();
    for (const { label } of LEGACY_HABITS.filter(({ label }) => label !== 'Read')) expect(screen.queryByText(label)).toBeNull();
  });
});

describe('the day a week begins on', () => {
  it('is Monday until it is said otherwise, and is then in the journal', async () => {
    const live = createLiveGateway();
    render(
      <ThemeProvider>
        <AppProvider>
          <SettingsView gateway={live.gateway} />
        </AppProvider>
      </ThemeProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'My day' }));
    const chosen = await screen.findByRole('radio', { name: 'Monday' });
    expect(chosen).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'Sunday' }));

    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sunday' })).toBeChecked());
    expect((await getProfile()).preferences.weekStart).toBe(7);
    const written = await peekOutbox<{ id: string; seq: number; entity: string; fields: Record<string, unknown> }>();
    expect(written.map(({ entity, fields }) => [entity, fields.weekStart])).toEqual([['directionPrefs', 7]]);
  });
});

/**
 * A blank field over something that has not been read looks exactly like a blank
 * one, and the last write to a field wins. So until it has been read nothing can
 * be written over it.
 */
describe('a store that will not answer', () => {
  it('leaves nothing on the page that would write over what it could not read', async () => {
    await updateProfile({ kcal_target: 2100 });
    store.refuses = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    show();

    fireEvent.click(await screen.findByRole('button', { name: 'My day' }));
    const target = await screen.findByRole('spinbutton', { name: 'daily kcal target' });
    await waitFor(() => expect(target).toHaveAttribute('placeholder', 'not read yet'));
    expect(target).toHaveAttribute('readonly');
  });
});

describe('the list of shortcuts', () => {
  it('holds every key that does something, and none that does not', async () => {
    await open();
    const claimed = [...section('shortcuts').querySelectorAll('.grid > span:first-child')].map((cell) => cell.textContent);

    cleanup();
    history.replaceState(null, '', '#view=settings');
    resetLayersForTest();
    const act = vi.fn();
    renderHook(() =>
      useKeyboardShortcuts({
        onViewChange: act,
        onCapture: act,
        onGoToToday: act,
        onPreviousDay: act,
        onNextDay: act,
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
