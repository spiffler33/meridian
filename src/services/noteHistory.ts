/**
 * What a day's note has said before, and the notes that were written over.
 *
 * Read from the events already on this device and sent nowhere. Putting one
 * back is an ordinary write, through `dayNote.ts` like any other: it is added
 * to the journal, and what it takes the place of stays in there too.
 */

import { getDeviceId } from '../lib/db';
import { hydrate, readMergedDailyEntries, sessionJournal } from '../lib/entities';
import { dayNoteHistory, replacedNotes } from '../lib/noteHistory';
import type { DayNoteHistory, NoteVersion, ReplacedNote } from '../lib/noteHistory';

export type { NoteVersion, ReplacedNote };

/** What every day's note says now, as the day's own page reads it. */
function standing(): (day: string) => string {
  const notes = new Map(readMergedDailyEntries().map((entry) => [entry.date, entry.reflection ?? '']));
  return (day) => notes.get(day) ?? '';
}

/** Every text one day's note has had, oldest first, and which one stands. `thisDevice` is the id to compare each `device` with. */
export async function readNoteHistory(day: string): Promise<DayNoteHistory & { thisDevice: string }> {
  const thisDevice = await getDeviceId();
  await hydrate();
  return { ...dayNoteHistory(sessionJournal(), day, standing()(day)), thisDevice };
}

/** The days whose note lost what it said and has not had it back, the latest loss first. */
export async function readReplacedNotes(): Promise<ReplacedNote[]> {
  await hydrate();
  return replacedNotes(sessionJournal(), standing());
}
