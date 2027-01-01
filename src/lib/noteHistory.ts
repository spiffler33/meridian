/**
 * What a day's note has said before, read from the journal.
 *
 * The fold keeps the last thing written to a field, which is right for a note
 * and means that a note written over is not in it any more. It is in the
 * journal: nothing is ever taken out of that. So this reads the events
 * themselves, in the one order every device agrees on, and never the fold.
 *
 * Texts are compared as text, character by character and line by line. Nothing
 * here reads what anybody wrote.
 */

import { isLocalDay } from './directionRows';
import { ENTITY } from './entities';
import { compareEvents } from './journal';
import type { JournalEvent } from './journal';

export type NoteVersion = {
  text: string;
  /** When it was first written, epoch ms, by the clock of the device that wrote it. */
  atMs: number;
  device: string;
};

export type DayNoteHistory = {
  /** Every text the day's note has had, each once, oldest first. A blank is not one of them. */
  versions: (NoteVersion & { stands: boolean })[];
};

/** A day whose note lost what it said, and has not had it back since. */
export type ReplacedNote = {
  day: string;
  /** What is no longer in the note, oldest first. Never empty. */
  lost: NoteVersion[];
  /** When the last of it was written over, and by which device. */
  replacedAtMs: number;
  replacedBy: string;
  /** What the day says now. Blank when it says nothing. */
  standing: string;
};

type Write = NoteVersion & { day: string };

/**
 * How long after a text is written the same device changing it is still
 * somebody finding their words, and not a note being replaced. Wiping it is
 * never that.
 */
const COMPOSING_MS = 60_000;

/** A letter or two is a slip of the hand and not something anybody would want back. */
const LEAST_TEXT = 3;

/** Every time a day's note was written, blanks among them, in fold order. */
function writesIn(events: readonly JournalEvent[]): Write[] {
  const entries = new Map<string, JournalEvent>();
  for (const event of events) if (event.entity === ENTITY.dailyEntry && !entries.has(event.id)) entries.set(event.id, event);
  const ordered = [...entries.values()].sort(compareEvents);

  // An entry is filed under its day, except one that came from before the
  // journal: that has an id of its own, and says its day in a field.
  const dayOf = new Map<string, string>();
  for (const event of ordered) {
    const date = event.type === 'upsert' ? event.fields.date : undefined;
    if (typeof date === 'string' && isLocalDay(date)) dayOf.set(event.entityId, date);
  }
  return ordered.flatMap((event): Write[] => {
    const day = dayOf.get(event.entityId) ?? (isLocalDay(event.entityId) ? event.entityId : undefined);
    if (day === undefined) return [];
    if (event.type === 'upsert' && event.fields.reflection === undefined) return [];
    const text = event.type === 'upsert' ? event.fields.reflection : '';
    return [{ day, text: typeof text === 'string' ? text : '', atMs: event.ts, device: event.device }];
  });
}

export function dayNoteHistory(events: readonly JournalEvent[], day: string, standing: string): DayNoteHistory {
  const byText = new Map<string, NoteVersion>();
  for (const { day: on, text, atMs, device } of writesIn(events)) {
    if (on === day && text.trim().length > 0 && !byText.has(text)) byText.set(text, { text, atMs, device });
  }
  return { versions: [...byText.values()].map((version) => ({ ...version, stands: version.text === standing })) };
}

/**
 * The days whose note lost what it said, the latest loss first.
 *
 * Lost is when a write left less than half of what was there, whether with a
 * blank, a letter or another day's words. Changing a sentence, adding to a note
 * or mending a word is none of these. A text that is whole in the note again,
 * because it was put back, is no longer lost.
 */
export function replacedNotes(events: readonly JournalEvent[], standingOn: (day: string) => string): ReplacedNote[] {
  const byDay = new Map<string, Write[]>();
  for (const write of writesIn(events)) {
    const written = byDay.get(write.day);
    if (written === undefined) byDay.set(write.day, [write]);
    else written.push(write);
  }
  return [...byDay]
    .flatMap(([day, writes]) => replacedOn(day, writes, standingOn(day)) ?? [])
    .sort((a, b) => b.replacedAtMs - a.replacedAtMs || (a.day < b.day ? 1 : -1));
}

function replacedOn(day: string, writes: readonly Write[], standing: string): ReplacedNote | null {
  let lost: { version: NoteVersion; by: Write }[] = [];
  writes.forEach((write, at) => {
    const before = writes[at - 1];
    // Putting back what was lost is a choice between the two, and would otherwise be answered by listing the other one.
    // Only from the device that wrote both: an old text arriving from another may be one that never saw the newer words,
    // and those are then really lost.
    const putsBack = before?.device === write.device && lost.some(({ version }) => version.text === write.text);
    lost = lost.filter(({ version }) => !holds(write.text, version.text));
    if (putsBack || before === undefined || before.text.trim().length < LEAST_TEXT || isCarriedOn(before, write)) return;
    lost.push({ version: { text: before.text, atMs: before.atMs, device: before.device }, by: write });
  });
  // Two entries for one day are merged by the reader, so what stands is asked and not assumed.
  lost = lost.filter(({ version }) => !holds(standing, version.text));
  const last = lost.at(-1);
  if (last === undefined) return null;
  return { day, lost: lost.map(({ version }) => version), replacedAtMs: last.by.atMs, replacedBy: last.by.device, standing };
}

function holds(text: string, earlier: string): boolean {
  return text.includes(earlier.trim());
}

/** Whether what was written goes on from what was there. */
function isCarriedOn(before: Write, after: Write): boolean {
  const isBlank = after.text.trim().length === 0;
  if (!isBlank && before.device === after.device && after.atMs - before.atMs < COMPOSING_MS) return true;
  const was = before.text.trim();
  return Math.max(keptAtTheEnds(was, after.text.trim()), keptLines(was, after.text)) * 2 >= was.length;
}

/** How much of a text is still there before and after the one place it was changed. */
function keptAtTheEnds(was: string, is: string): number {
  const most = Math.min(was.length, is.length);
  let start = 0;
  while (start < most && was[start] === is[start]) start += 1;
  let end = 0;
  while (end < most - start && was[was.length - 1 - end] === is[is.length - 1 - end]) end += 1;
  return start + end;
}

/** How much of it is in lines that are still there whole, wherever they have been moved to. */
function keptLines(was: string, is: string): number {
  const lines = new Set(is.split('\n'));
  return was.split('\n').reduce((sum, line) => sum + (lines.has(line) ? line.length + 1 : 0), 0);
}
