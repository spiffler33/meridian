/** The zone the owner set is the one every page's "today" goes by, whatever the device says. */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { closeDb } from '../lib/db';
import { resetSession } from '../lib/entities';
import { deviceTimeZone } from '../lib/calendar';
import { installSyncTriggers } from '../lib/sync';
import { ownerZone, setOwnerZone } from '../lib/zone';
import { getToday } from '../utils/dates';
import { savePreferences } from './direction';
import { followOwnerZone } from './ownerZone';

let stop = (): void => undefined;
beforeEach(() => resetSession());
afterEach(async () => {
  stop();
  vi.useRealTimers();
  setOwnerZone(null);
  installSyncTriggers()();
  resetSession();
  await closeDb();
  indexedDB.deleteDatabase('meridian');
});

it('is the device\'s for a profile that names none, and follows the one it names as soon as it does', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // Ten in the morning of the 12th in UTC.
  vi.setSystemTime(new Date('2027-01-12T10:30:00Z'));
  stop = followOwnerZone();
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(ownerZone()).toBe(deviceTimeZone());

  // Already the 13th on one side of the world, and still the 11th on the other.
  await savePreferences({ timeZone: 'Pacific/Kiritimati' }, 'journal');
  await vi.waitFor(() => expect(getToday()).toBe('2027-01-13'));
  await savePreferences({ timeZone: 'Pacific/Pago_Pago' }, 'journal');
  await vi.waitFor(() => expect(getToday()).toBe('2027-01-11'));
});
