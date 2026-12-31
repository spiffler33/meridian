/**
 * Tower's list in the provider, now that something else can change it.
 *
 * Two promises. An item added here is one row — the list is re-read whenever
 * the session folds, and that re-read used to land before the provider's own
 * append, drawing every new item twice until a reload (found in the browser,
 * in both engines, the night it was introduced). And an item completed from
 * the lake, through the direction service rather than through this provider,
 * leaves the active list without anyone reloading.
 */

import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

vi.mock('../lib/sync', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/sync')>();
  return {
    ...actual,
    // No token on this device, so there is nothing to pull or push; kept inert
    // so a debounce timer cannot outlive the test.
    scheduleFlush: () => undefined,
    syncDown: async () => null,
    installSyncTriggers: () => () => undefined,
  };
});

import { closeDb } from '../lib/db';
import { resetSession } from '../lib/entities';
import { completeCommitment, undoLastCommand } from '../services/direction';
import { AppProvider, useApp } from './AppContext';

let api: ReturnType<typeof useApp> | null = null;

function Probe() {
  const app = useApp();
  // Handed out so the test can call the provider's own methods.
  useEffect(() => {
    api = app;
  });
  return (
    <ul>
      {app.state.tower.map(item => (
        <li key={item.id} data-status={item.status}>
          {item.text}
        </li>
      ))}
    </ul>
  );
}

const settle = () => new Promise(resolve => setTimeout(resolve, 30));

beforeEach(() => {
  resetSession();
  api = null;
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

describe('Tower in the provider', () => {
  it('shows an added item once, however the re-read and the append interleave', async () => {
    render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
    await act(settle);

    await act(async () => {
      await api?.addTowerItem({ text: 'Wind the clock' });
      await settle();
    });

    expect(screen.getAllByText('Wind the clock')).toHaveLength(1);

    await act(async () => {
      await api?.addTowerItem({ text: 'Oil the hinge' });
      await settle();
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('drops an item completed from outside the provider, and takes it back on undo', async () => {
    render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
    await act(settle);
    await act(async () => {
      await api?.addTowerItem({ text: 'Wind the clock' });
      await settle();
    });
    const id = api?.state.tower[0].id ?? '';

    await act(async () => {
      await completeCommitment(`tower:${id}`, Date.now());
      await settle();
    });
    // The provider lists what is not done.
    await waitFor(() => expect(screen.queryByText('Wind the clock')).toBeNull());

    await act(async () => {
      expect(await undoLastCommand()).toBe('undone');
      await settle();
    });
    await waitFor(() => expect(screen.getAllByText('Wind the clock')).toHaveLength(1));
    expect(screen.getByText('Wind the clock')).toHaveAttribute('data-status', 'active');
  });
});
