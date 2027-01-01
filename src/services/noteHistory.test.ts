import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import { closeDb, getDeviceId, outboxSize, putCachedFile } from '../lib/db';
import { resetSession } from '../lib/entities';
import { replaceDayNote } from './dayNote';
import { readNoteHistory, readReplacedNotes } from './noteHistory';

const DAY = '2026-11-05';
const LONG = 'The ferry was late, and we mended the sail.';

afterEach(async () => {
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const gone = indexedDB.deleteDatabase('meridian');
    gone.onsuccess = () => resolve();
    gone.onerror = () => reject(gone.error);
  });
});

it('finds a lost note in the journal on this device, and putting it back is one more write', async () => {
  const line = (seq: number, reflection: string) =>
    JSON.stringify({ id: `o${seq}`, device: 'old-phone', seq, ts: Date.parse(`${DAY}T20:00:00Z`) + seq * 86_400_000, type: 'upsert', entity: 'dailyEntry', entityId: DAY, fields: { date: DAY, reflection } });
  await putCachedFile({ path: 'journal/2026-11.old-phone.jsonl', text: [line(1, LONG), line(2, 'x')].join('\n'), sha: 's', fetchedAt: 0 });

  const [lost] = await readReplacedNotes();
  expect(lost).toMatchObject({ day: DAY, standing: 'x', lost: [{ text: LONG, device: 'old-phone' }] });
  const queued = await outboxSize();
  expect(await replaceDayNote(DAY, lost.standing, lost.lost[0].text)).toBe(LONG);
  expect(await outboxSize()).toBe(queued + 1);

  expect(await readReplacedNotes()).toEqual([]);
  const { versions, thisDevice } = await readNoteHistory(DAY);
  expect(versions.map(({ text, stands }) => [text, stands])).toEqual([[LONG, true], ['x', false]]);
  expect(thisDevice).toBe(await getDeviceId());
});
