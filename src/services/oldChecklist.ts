/**
 * The checklist Meridian used to have, as a record of it.
 *
 * Every habit anything was ever ticked under is here, by the name it had: the
 * ones still stored, the ones put away, and the built-in ones that were ticked
 * without being stored at all. Nothing here is offered to be ticked, and putting
 * one away changes only that one's own record. What was ticked is never touched.
 */

import { ENTITY, commit, hydrate, readHabits, readMergedHabitCompletions } from '../lib/entities';
import { compareCodeUnits } from '../lib/order';
import { scheduleFlush } from '../lib/sync';
import { checklistNames } from './habitsRead';

export interface OldHabit {
  id: string;
  label: string;
  /** Different days it was ticked on. */
  days: number;
  /** The first and the last of them, or null where there are none. */
  first: string | null;
  last: string | null;
  /** Whether it is put away; null for one that was never stored, which there is nothing to put away of. */
  putAway: boolean | null;
}

export async function readOldChecklist(): Promise<OldHabit[]> {
  await hydrate();
  const stored = readHabits();
  const names = checklistNames(stored);
  const days = new Map<string, Set<string>>(stored.map(({ id }) => [id, new Set()]));
  for (const { habit_id: id, date } of readMergedHabitCompletions()) {
    if (id === '') continue;
    const on = days.get(id) ?? new Set();
    days.set(id, on.add(date));
  }
  return [...days]
    .map(([id, on]) => {
      const sorted = [...on].sort(compareCodeUnits);
      const habit = stored.find((row) => row.id === id);
      return {
        id,
        label: names.get(id)?.trim() || 'An old habit',
        days: on.size,
        first: sorted[0] ?? null,
        last: sorted.at(-1) ?? null,
        putAway: habit === undefined ? null : habit.archived_at !== null,
      };
    })
    .sort((a, b) => compareCodeUnits(b.last ?? '', a.last ?? '') || compareCodeUnits(a.label, b.label));
}

/** Put one away, or bring it back. Its name, its id and every day it was ticked stay as they are. */
export async function putAwayOldHabit(id: string, away: boolean): Promise<void> {
  await hydrate();
  const held = readHabits().find((row) => row.id === id);
  if (held === undefined) throw new Error('there is no such habit');
  if ((held.archived_at !== null) === away) return;
  const at = away ? new Date().toISOString() : null;
  await commit([{ entity: ENTITY.habit, entityId: id, type: 'upsert', fields: { archived_at: at } }]);
  scheduleFlush();
}
