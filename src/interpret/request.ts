/**
 * One note and the owner's profile in, the least that has to be sent out.
 *
 * What goes is decided here and nowhere else. A goal goes by what it is called
 * and how it is counted: not its number, its importance, how it is going, or
 * why it is there. Which goals go is the owner's to say, by what they let notes
 * do for each, and never follows from how one happens to be counted: a walk
 * with no number behind it is what most people talk about. One that notes are
 * told to leave alone does not go, and neither does a sentence that is not a
 * habit, because nothing is ever recorded about one.
 */

import { inForce } from '../direction/goals';
import { habitKind, habitTitle, habitUnit, hearsNotes, sourcesOf } from '../direction/habits';
import type { HabitKind, HabitSources } from '../direction/habitTypes';
import { localDay, usableZone } from '../direction/time';
import type { Profile } from '../direction/types';
import { INTERPRETATION_FORMAT, INTERPRETATION_VERSION, MAX_GOALS, MAX_NOTE_CHARS, WHOLE_MORNING } from './contract';
import type { Counted, InterpretationRequest, RequestGoal, RequestPart } from './contract';
import { revisionOf } from './revision';

/** A goal a note may be about, with what a note is allowed to do for it. The last part is never sent. */
export type HeardGoal = RequestGoal & { pulse: HabitSources['pulse'] };

/** A note as it was saved. */
export type SavedNote = { id: string; text: string; /** ISO instant. */ at: string };

const COUNTED: Readonly<Record<HabitKind, Counted>> = {
  target: 'target',
  ceiling: 'ceiling',
  outcome: 'plain',
  // Nobody has said what enough would be. That decides how it is weighed, and
  // not whether it can be spoken about.
  qualitative: 'plain',
};

/** The goals a note made on this day may be about, in the order the profile keeps them. */
export function heardGoals({ goals }: Pick<Profile, 'goals'>, day: string): HeardGoal[] {
  return goals
    .filter((goal) => hearsNotes(goal) && inForce(goal, day))
    .slice(0, MAX_GOALS)
    .map((goal) => ({
      id: goal.id,
      area: goal.area,
      title: habitTitle(goal),
      aliases: [...(goal.aliases ?? [])],
      counted: COUNTED[habitKind(goal)],
      unit: habitUnit(goal),
      pulse: sourcesOf(goal).pulse,
    }));
}

/** The parts of the work morning a note may cover, the whole of it first. Empty when the owner keeps none. */
export function morningParts({ preferences }: Pick<Profile, 'preferences'>): RequestPart[] {
  const lens = preferences.workMorning;
  if (lens === null || !lens.enabled) return [];
  const parts = lens.parts.map(({ id, label }) => ({ id, label }));
  return [{ id: WHOLE_MORNING, label: 'the whole work morning' }, ...parts.filter((part) => part.id !== WHOLE_MORNING)];
}

/** What is asked about one note, and what was kept back to judge the answer with. */
export type Asked = { request: InterpretationRequest; goals: HeardGoal[] };

/**
 * Everything to be asked about one saved note, or null for one that cannot be:
 * it has no readable instant, so "today" means nothing in it, or it is longer
 * than any note is.
 */
export function askAbout(note: SavedNote, profile: Pick<Profile, 'goals' | 'preferences'>): Asked | null {
  const atMs = Date.parse(note.at);
  if (!Number.isFinite(atMs) || note.text.length > MAX_NOTE_CHARS) return null;
  const zone = usableZone(profile.preferences.timeZone);
  const day = localDay(atMs, zone);
  const goals = heardGoals(profile, day);
  return {
    goals,
    request: {
      format: INTERPRETATION_FORMAT,
      version: INTERPRETATION_VERSION,
      noteId: note.id,
      revision: revisionOf(note.text),
      text: note.text,
      at: new Date(atMs).toISOString(),
      zone,
      day,
      // Field by field, so that what a goal gains later is not sent by having been added.
      goals: goals.map(({ id, area, title, aliases, counted, unit }) => ({ id, area, title, aliases, counted, unit })),
      morning: morningParts(profile),
    },
  };
}
