/**
 * A commitment written down is one record and nothing else.
 *
 * Enter, and the item is there, from the raw text, with nothing between the two:
 * no pulse written, no coder called, no chip on any item. `codePulse` is mocked
 * so its absence can be PROVED rather than assumed: a real one would be silent
 * here anyway (no key), which would let a call slip back onto this path
 * unnoticed. Everything else runs for real against fake-indexeddb.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const scheduleFlushMock = vi.hoisted(() => vi.fn());
vi.mock('../../lib/sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/sync')>();
  return { ...actual, scheduleFlush: scheduleFlushMock };
});

const codePulseMock = vi.hoisted(() => vi.fn());
vi.mock('../../services/coder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/coder')>();
  return { ...actual, codePulse: codePulseMock };
});

import { closeDb } from '../../lib/db';
import { resetSession } from '../../lib/entities';
import { getPulses, getTowerItems } from '../../services/data';
import type { Coding } from '../../services/coder';
import { openLayer, resetLayersForTest } from '../../lib/layers';
import { AppProvider } from '../../store/AppContext';
import { COMMITMENTS_LAYER } from './commitment';
import { CommitmentSheets } from './Commitments';

const NOW = new Date('2026-08-28T12:00:00.000Z');

/** A coder that has been reached and will never answer. It cannot write. */
const NEVER = () => new Promise<Coding | null>(() => undefined);

beforeEach(() => {
  // Date only. Faking timers wholesale deadlocks `waitFor`.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
  resetSession();
  codePulseMock.mockReset();
  codePulseMock.mockImplementation(NEVER);
});

afterEach(async () => {
  // `cleanup()` unmounts the provider, and its effect teardown is what removes
  // the sync listeners it installed and clears the flush debounce — both live
  // in the closure `installSyncTriggers` returned to it, which nothing else
  // can reach. Nothing fires against the database deleted below.
  cleanup();
  vi.useRealTimers();
  scheduleFlushMock.mockClear();
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

function renderTower() {
  openLayer(COMMITMENTS_LAYER);
  render(
    <AppProvider>
      <CommitmentSheets />
    </AppProvider>
  );
}

async function capture(text: string): Promise<void> {
  const box = (await screen.findByLabelText('Something to do')) as HTMLInputElement;
  fireEvent.change(box, { target: { value: text } });
  fireEvent.submit(box);
}

describe('capturing into Tower', () => {
  it('shows the item immediately, from the raw text', async () => {
    renderTower();

    await capture('  call the plumber  ');

    // In the reducer and on screen without a reload: the write goes through
    // the data layer, and the provider's own dispatch is what repaints.
    expect(await screen.findByText('call the plumber')).toBeInTheDocument();

    const box = (await screen.findByLabelText('Something to do')) as HTMLInputElement;
    await waitFor(() => expect(box.value).toBe(''));
  });

  it('writes no pulse and calls no coder — Tower is not a mouth (fence 9)', async () => {
    renderTower();

    await capture('chase the roof quote');
    expect(await screen.findByText('chase the roof quote')).toBeInTheDocument();

    // The item is the whole outcome. A submission here is a commitment the
    // owner made, not an utterance for a model to read: nothing about it
    // reaches the stream, and nothing about it is ever sent anywhere.
    expect(await getPulses()).toEqual([]);
    expect(codePulseMock).not.toHaveBeenCalled();
  });

  it('is one item on a double Enter, not two', async () => {
    renderTower();
    const box = (await screen.findByLabelText('Something to do')) as HTMLInputElement;

    fireEvent.change(box, { target: { value: 'chase the roof quote' } });
    fireEvent.submit(box);
    fireEvent.submit(box);

    expect(await screen.findByText('chase the roof quote')).toBeInTheDocument();
    expect(await getTowerItems()).toHaveLength(1);
  });

  it('renders no chip on an item — the coder proposes nothing about Tower', async () => {
    renderTower();

    await capture('call the plumber');
    expect(await screen.findByText('call the plumber')).toBeInTheDocument();

    // Asserted as absence, which is the only way to state a deleted feature.
    // Every chip on this page rendered a `dismiss <label>` button (`Chip`), so
    // none anywhere is the whole claim.
    expect(screen.queryByLabelText(/^dismiss /)).toBeNull();
  });
});
