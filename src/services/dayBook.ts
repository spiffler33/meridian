/**
 * What each local day holds, apart from its habits.
 *
 * Habits answer for themselves (`services/habits`: `recordedOn`, `months`). This
 * is the rest of what the journal knows about a day: what was written, what was
 * finished, what was said, the old tasks, a session out of a pack. All of it,
 * from any year, because a view that looks back and holds only a fortnight says
 * that nothing happened before then.
 *
 * It says what is there. A day that is not in the book is a day nobody recorded
 * anything on, which is not a day on which nothing was done.
 */

import {
  hydrate,
  readMergedDailyEntries,
  readPackRows,
  readPackSessionRows,
  readPulseRows,
  readReadItemRows,
  readTasks,
  readTowerItemRows,
} from '../lib/entities';
import type { DailyEntry, PackRow, PackSessionRow, PulseRow, ReadItemRow, Task, TowerItemRow } from '../lib/entities';
import { dayKey } from '../lib/calendar';
import { compareOldestFirst } from '../lib/pulse';
import { compareCodeUnits } from '../lib/order';

export interface DayRecord {
  /** What was written that day. Empty when nothing was. */
  note: string;
  /** The line the old day page had for what the day was about. */
  focus: string;
  /** The old checklist's switch for a whole day. Nothing sets it any more. */
  restDay: boolean;
  /** Commitments finished that day, in the order they were. */
  finished: { id: string; text: string }[];
  /** Oldest first. */
  pulses: PulseRow[];
  /** From the old day page. */
  tasks: { id: string; text: string; done: boolean }[];
  sessions: { id: string; pack: string; note: string | null }[];
  /** How many things in Read were marked read. */
  read: number;
}

export type DayBook = ReadonlyMap<string, DayRecord>;

export interface DayRows {
  entries: readonly DailyEntry[];
  items: readonly TowerItemRow[];
  pulses: readonly PulseRow[];
  tasks: readonly Task[];
  packs: readonly PackRow[];
  sessions: readonly PackSessionRow[];
  reads: readonly ReadItemRow[];
}

export const NOTHING: DayRecord = { note: '', focus: '', restDay: false, finished: [], pulses: [], tasks: [], sessions: [], read: 0 };

/** Pure: the rows and the owner's zone are all it goes by. */
export function indexDays(rows: DayRows, zone: string): DayBook {
  const book = new Map<string, DayRecord>();
  const on = (day: string): DayRecord => {
    let record = book.get(day);
    if (record === undefined) {
      record = { ...NOTHING, finished: [], pulses: [], tasks: [], sessions: [] };
      book.set(day, record);
    }
    return record;
  };
  /** The local day of an instant, or null for a stamp that is not one. */
  const dayOf = (instant: string | null): string | null => {
    const at = Date.parse(instant ?? '');
    return Number.isFinite(at) ? dayKey(at, zone) : null;
  };

  for (const { date, reflection, focus, is_holiday: restDay } of rows.entries) {
    const said = { note: reflection ?? '', focus: focus ?? '', restDay };
    if (said.note.trim() !== '' || said.focus.trim() !== '' || restDay) Object.assign(on(date), said);
  }
  const finished = rows.items
    .filter(({ status }) => status === 'done')
    .sort((a, b) => compareCodeUnits(a.done_at ?? '', b.done_at ?? '') || compareCodeUnits(a.id, b.id));
  for (const { id, text, done_at: doneAt } of finished) {
    const day = dayOf(doneAt);
    if (day !== null) on(day).finished.push({ id, text });
  }
  for (const pulse of [...rows.pulses].sort(compareOldestFirst)) {
    const day = dayOf(pulse.at);
    if (day !== null) on(day).pulses.push(pulse);
  }
  for (const { id, date, text, completed } of [...rows.tasks].sort((a, b) => a.sort_order - b.sort_order || compareCodeUnits(a.id, b.id)))
    on(date).tasks.push({ id, text, done: completed });
  const packs = new Map(rows.packs.map(({ id, label }) => [id, label]));
  for (const { id, pack_id: packId, date, note } of [...rows.sessions].sort((a, b) => compareCodeUnits(a.id, b.id)))
    on(date).sessions.push({ id, pack: packs.get(packId) ?? 'An old pack', note });
  for (const { read_at: readAt } of rows.reads) {
    const day = dayOf(readAt);
    if (day !== null) on(day).read += 1;
  }
  return book;
}

export async function readDayBook(zone: string): Promise<DayBook> {
  await hydrate();
  return indexDays(
    {
      entries: readMergedDailyEntries(),
      items: readTowerItemRows(),
      pulses: readPulseRows(),
      tasks: readTasks(),
      packs: readPackRows(),
      sessions: readPackSessionRows(),
      reads: readReadItemRows(),
    },
    zone
  );
}
