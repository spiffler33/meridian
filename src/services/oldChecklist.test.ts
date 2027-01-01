/**
 * The ten habits the app used to come with are never given back.
 *
 * They returned on a new device, after a sync that brought nothing, after an
 * error, and as soon as the last habit had been put away. What is left of them
 * is their names, for days they were ticked on.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, outboxSize } from '../lib/db';
import { resetSession } from '../lib/entities';
import { installSyncTriggers } from '../lib/sync';
import { LEGACY_HABITS } from '../types';
import { createHabit, getCompletions, getHabits, toggleCompletion } from './data';
import { putAwayOldHabit, readOldChecklist } from './oldChecklist';

beforeEach(() => {
  resetSession();
});
afterEach(async () => {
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

describe('the old checklist', () => {
  it('is empty on a device nobody has used, and reading it writes nothing', async () => {
    expect(await readOldChecklist()).toEqual([]);
    expect(await outboxSize()).toBe(0);
  });

  it('stays as it is when the last one is put away, with every day it was ticked', async () => {
    const walk = await createHabit({ label: 'Evening walk', category: 'health' });
    await toggleCompletion(walk.id, '2026-03-01', true);
    await toggleCompletion(walk.id, '2026-11-24', true);

    await putAwayOldHabit(walk.id, true);

    expect(await readOldChecklist()).toEqual([
      { id: walk.id, label: 'Evening walk', days: 2, first: '2026-03-01', last: '2026-11-24', putAway: true },
    ]);
    expect(await getHabits()).toEqual([]);
    expect(await getCompletions('2026-01-01', '2026-12-31')).toHaveLength(2);

    await putAwayOldHabit(walk.id, false);
    expect((await readOldChecklist())[0].putAway).toBe(false);
  });

  it.each(LEGACY_HABITS)('calls $label by its name where it was ticked and never stored, and lists none of the others', async ({ id, label }) => {
    await toggleCompletion(id, '2026-01-10', true);
    expect(await readOldChecklist()).toEqual([{ id, label, days: 1, first: '2026-01-10', last: '2026-01-10', putAway: null }]);
  });

  it('does not put the same one away twice', async () => {
    const walk = await createHabit({ label: 'Evening walk', category: 'health' });
    await putAwayOldHabit(walk.id, true);
    const written = await outboxSize();
    await putAwayOldHabit(walk.id, true);
    expect(await outboxSize()).toBe(written);
  });
});
