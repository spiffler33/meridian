/**
 * Habits, read — everything the journal holds that says something about a goal
 * on a day, as the one shape the engine counts from (`direction/habitTypes.ts`).
 *
 * Nothing here decides what a day came to. It answers one question, which
 * records speak for which goal, and the answer is always an explicit link the
 * owner made, looked up whole:
 *
 *  - what was recorded about the goal itself: a tap, or a fact from a note;
 *  - a tick in the old checklist, for a goal that names that old habit;
 *  - what the coder labelled a note with, for a goal that names that label.
 *
 * A record that names no goal speaks for none. In particular nothing counts
 * toward a goal because it belongs to the same part of life.
 *
 * The last two are read afresh every time and never written down. Mapping an
 * old habit to a goal therefore gives it its whole history at once, taking the
 * mapping off takes it away again, and neither leaves anything in the journal.
 *
 * All of history, and not the last few weeks of it: a month in the past and a
 * long run are as real as this week. Nothing here reads `AppContext`, which
 * keeps a fortnight.
 */

import { WORK_MORNING_ID, habitUnit, hearsNotes, isMorningOn } from '../direction';
import { pulseObservationId } from '../direction/habitTypes';
import type { Observation, Unit } from '../direction/habitTypes';
import type { Goal, Profile } from '../direction/types';
import { dayKey } from '../lib/calendar';
import { noteIdOf, noteRef, readAreaReportRows, readNoteReadRows, readObservationRows } from '../lib/directionRows';
import type { AreaReportRow, NoteReadRow, ObservationRow } from '../lib/directionRows';
import { readMergedHabitCompletions, readPulseRows } from '../lib/entities';
import type { Habit, HabitCompletion, PulseRow } from '../lib/entities';
import { closeSpans, dayNutrition } from '../lib/ledger';
import type { ClosedSpan } from '../lib/ledger';
import { LEGACY_HABITS } from '../types';

/** What the journal holds that can speak for a goal. */
export type HabitRecords = {
  observations: readonly ObservationRow[];
  /** Notes that have been read for what they say about habits. */
  notesRead: readonly NoteReadRow[];
  pulses: readonly PulseRow[];
  completions: readonly HabitCompletion[];
  reports: readonly AreaReportRow[];
};

/** All of it, from the session. Only meaningful straight after `hydrate`. */
export function readHabitRecords(): HabitRecords {
  return {
    observations: readObservationRows(),
    notesRead: readNoteReadRows(),
    pulses: readPulseRows(),
    completions: readMergedHabitCompletions(),
    reports: readAreaReportRows(),
  };
}

/** What each old habit was called. The list the app once came with is there for names, and offers nothing. */
export function checklistNames(habits: readonly Habit[]): Map<string, string> {
  return new Map([...LEGACY_HABITS, ...habits].map(({ id, label }) => [id, label]));
}

/** The identity of a tick in the old checklist. Never stored, unless the owner has said that one is wrong. */
export function legacyObservationId(habitId: string, day: string): string {
  return `l:${habitId}:${day}`;
}

/** Everything said about any of a profile's goals, by whatever said it. */
export function observationsOf(records: HabitRecords, { goals, preferences }: Profile, nowMs: number): Observation[] {
  const notes = new Set(records.pulses.map((pulse) => pulse.id));
  // A fact is worth what its note is worth. Deleting a note here is two writes,
  // and deleting it on another device may cross with this one recording what it
  // said, so a fact whose note is gone is not read in the meantime.
  const isFounded = ({ source, sourceRef }: ObservationRow) => source !== 'pulse' || notes.has(noteIdOf(sourceRef) ?? '');
  const stored = records.observations.filter((row) => !row.withdrawn && isFounded(row)).map(toObservation);

  const wrong = new Set(records.observations.filter((row) => row.withdrawn).map((row) => row.id));
  const derived = [
    ...fromChecklist(records.completions, goals),
    ...fromLabels(records, goals, preferences.timeZone, nowMs),
  ].filter((observation) => !wrong.has(observation.id));
  const mornings = isMorningOn(preferences.workMorning) ? records.reports.flatMap(morningOf) : [];
  return [...stored, ...derived, ...mornings];
}

/** The ref a report goes by everywhere, and the id of the assertion it is. */
export function reportRef(id: string): string {
  return `report:${id}`;
}

/** A report that covers the work morning, or a part of it, as what it says of that day's. */
function morningOf({ id, day, morningPart, sourceRef, at }: AreaReportRow): Observation[] {
  if (morningPart === null) return [];
  const isNote = noteIdOf(sourceRef) !== null;
  return [
    {
      id: reportRef(id),
      goalId: WORK_MORNING_ID,
      day,
      state: 'done',
      source: isNote ? 'pulse' : 'manual',
      sourceRef: reportRef(id),
      part: morningPart,
      assertedAtMs: Date.parse(at),
    },
  ];
}

export function toObservation(row: ObservationRow): Observation {
  const { id, goalId, day, state, times, amount, source, sourceRef, revision, wording, sameAs, at } = row;
  const observation: Observation = { id, goalId, day, state, source, assertedAtMs: Date.parse(at) };
  if (times !== null) observation.times = times;
  if (amount !== null) {
    const { value, unit, quality, total } = amount;
    observation.amount = { value, unit, quality, ...(total ? { total } : {}) };
  }
  if (sourceRef !== null) observation.sourceRef = sourceRef;
  if (revision !== null) observation.revision = revision;
  if (wording !== null) observation.wording = wording;
  if (sameAs !== null) observation.sameAs = sameAs;
  return observation;
}

// ============================================================================
// The old checklist
// ============================================================================

/** Ticks made in the old checklist, for each goal that names the habit they were made for. */
function fromChecklist(completions: readonly HabitCompletion[], goals: readonly Goal[]): Observation[] {
  const byHabit = new Map<string, Goal[]>();
  for (const goal of goals) {
    for (const habitId of goal.counts?.habits ?? []) byHabit.set(habitId, [...(byHabit.get(habitId) ?? []), goal]);
  }
  if (byHabit.size === 0) return [];
  return completions.flatMap(({ habit_id: habitId, date, created_at: at }) =>
    (byHabit.get(habitId) ?? []).map((goal): Observation => ({
      id: legacyObservationId(habitId, date),
      goalId: goal.id,
      day: date,
      state: 'done',
      source: 'legacy',
      sourceRef: `habit:${habitId}:${date}`,
      assertedAtMs: Date.parse(at),
    }))
  );
}

// ============================================================================
// Notes the coder has labelled
// ============================================================================

const MS_PER_MINUTE = 60_000;

/** Notes that describe something that happened. A plan, a wish and a remark do not, however they are labelled. */
function hasHappened({ signal, nutrition }: PulseRow): boolean {
  return signal === 'block' || signal === 'event' || (signal !== undefined && signal !== 'plan' && nutrition !== undefined);
}

/** When it happened: where its span began, or failing that when it was said. */
function happenedAt(pulse: PulseRow): number {
  const start = Date.parse(pulse.span?.start ?? '');
  if (Number.isFinite(start)) return start;
  // An instant nobody can read is no day at all, and must not stop the rest being read.
  const at = Date.parse(pulse.at);
  return Number.isFinite(at) ? at : 0;
}

/**
 * What the coder's own labels say, for each goal that names one of them.
 *
 * It labels a note and knows nothing of anybody's goals, so once a note has
 * been read for what it says about them (`NoteFactsPort`), that reading is the
 * whole of what the note says and its labels are no longer asked. "Nothing in
 * it" is such a reading too.
 */
function fromLabels(records: HabitRecords, goals: readonly Goal[], zone: string, nowMs: number): Observation[] {
  const labelled = goals.flatMap((goal) => {
    const { activities = [], domains = [] } = goal.counts ?? {};
    if (activities.length + domains.length === 0 || !hearsNotes(goal)) return [];
    const names = (pulse: PulseRow) =>
      (typeof pulse.activity === 'string' && activities.includes(pulse.activity)) ||
      (typeof pulse.domain === 'string' && domains.includes(pulse.domain));
    return [{ goal, names, unit: habitUnit(goal) }];
  });
  if (labelled.length === 0) return [];

  const read = new Set(
    [...records.notesRead, ...records.observations.filter((row) => row.revision !== null)].map((row) => noteIdOf(row.sourceRef))
  );
  const unread = records.pulses.filter((pulse) => !read.has(pulse.id));
  const happened = unread.filter((pulse) => hasHappened(pulse) && happenedAt(pulse) <= nowMs);
  const needsSpans = labelled.some(({ unit }) => unit === 'minutes');
  const spans = new Map(needsSpans ? closeSpans(records.pulses, zone).map((span) => [span.pulseId, span]) : []);

  return labelled.flatMap(({ goal, names, unit }) => {
    const said = happened.filter(names).map((pulse): Observation => {
      const amount = amountIn(unit, pulse, spans.get(pulse.id), nowMs);
      const eventId = pulse.links?.eventId;
      return {
        ...saidOf(goal, pulse, dayKey(happenedAt(pulse), zone)),
        times: 1,
        ...(amount === undefined ? {} : { amount }),
        ...(typeof eventId === 'string' && eventId.length > 0 ? { sameAs: `cal:${eventId}` } : {}),
      };
    });
    if (unit !== 'kcal') return said;
    const known = new Set(said.map(({ id }) => id));
    const totals = unread
      .filter(names)
      .flatMap((pulse) => (pulse.corrections ?? []).map(({ date }) => saidOf(goal, pulse, date)))
      .filter(({ id }) => !known.has(id));
    return withDayTotals([...said, ...totals], records.pulses, zone);
  });
}

/** One note about one goal on one day, before anything is known of how many or how much. */
function saidOf(goal: Goal, pulse: PulseRow, day: string): Observation {
  return {
    id: pulseObservationId(pulse.id, goal.id, day),
    goalId: goal.id,
    day,
    state: 'done',
    source: 'pulse',
    sourceRef: noteRef(pulse.id),
    wording: pulse.text,
    assertedAtMs: Date.parse(pulse.at),
  };
}

/** One note's figure in one unit, where it has one in exactly that. */
function amountIn(unit: Unit | null, pulse: PulseRow, span: ClosedSpan | undefined, nowMs: number): Observation['amount'] {
  const food = pulse.nutrition;
  switch (unit) {
    case 'kcal':
      return typeof food?.kcal === 'number' ? { value: food.kcal, unit, quality: food.kcalSource } : undefined;
    case 'proteinG':
      return food?.proteinG === undefined
        ? undefined
        : { value: food.proteinG, unit, quality: food.proteinSource ?? 'estimated' };
    case 'minutes': {
      if (span === undefined) return undefined;
      // An end nobody gave is a guess, and one that has not come yet has not been spent.
      const value = Math.round(((span.derived ? Math.min(span.endMs, nowMs) : span.endMs) - span.startMs) / MS_PER_MINUTE);
      return value <= 0 ? undefined : { value, unit, quality: span.derived || pulse.span?.approx === true ? 'estimated' : 'stated' };
    }
    default:
      return undefined;
  }
}

/**
 * The same, with the owner's own total in place of the sum on each day they
 * gave one.
 *
 * What a day's food came to, and which meals a stated total already holds, is
 * the ledger's to say. Its answer stands as the day's figure, said last, so
 * that it covers every meal and this can never add one up a second time.
 */
function withDayTotals(said: readonly Observation[], pulses: readonly PulseRow[], zone: string): Observation[] {
  const corrections = pulses.filter((pulse) => pulse.corrections !== undefined);
  const corrected = new Set(corrections.flatMap((pulse) => (pulse.corrections ?? []).map(({ date }) => date)));
  if (corrected.size === 0) return [...said];
  const meals = new Map<string, PulseRow[]>();
  for (const pulse of pulses) {
    if (pulse.nutrition === undefined || pulse.corrections !== undefined) continue;
    const day = dayKey(happenedAt(pulse), zone);
    if (corrected.has(day)) meals.set(day, [...(meals.get(day) ?? []), pulse]);
  }

  const last = new Map<string, Observation>();
  for (const one of said) {
    const held = last.get(one.day);
    if (corrected.has(one.day) && (held === undefined || one.assertedAtMs > held.assertedAtMs)) last.set(one.day, one);
  }
  return said.map((one) => {
    if (last.get(one.day) !== one) return one;
    const { kcal } = dayNutrition([...(meals.get(one.day) ?? []), ...corrections], one.day, zone);
    return { ...one, amount: { value: kcal, unit: 'kcal', quality: 'corrected', total: true } };
  });
}
