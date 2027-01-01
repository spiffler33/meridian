/**
 * Habits — the ports between what is drawn and what is stored.
 *
 * A light's sheet, a habit's month and the journal's optional "Today's habits"
 * are presentational: they are handed a `HabitsPort` and never reach the store,
 * the clock or the projection themselves. That is what lets one component be
 * rendered from a fixture, from a test and from the live wiring.
 *
 * A spoken or typed report reaches the same facts through `NoteFactsPort`, and
 * only through it: what a note says is recorded under that note's own identity,
 * so correcting or deleting the note reverses exactly what it added and leaves
 * a tap the owner made by hand where it was.
 *
 * Every write resolves once it is durable on this device (in the outbox), and
 * rejects without having changed what is shown.
 */

import type { HabitMonth, HabitSummary, Observation, ObservationState } from '../direction/habitTypes';
import type { Area } from '../direction/types';

export interface HabitsPort {
  /** The area's countable goals as of now, in the order a sheet lists them. */
  summaries: (area: Area) => HabitSummary[];
  /** One real local calendar month of one habit, or null when there is no such goal. `month` is `YYYY-MM`. */
  month: (goalId: string, month: string) => HabitMonth | null;
  /**
   * The owner's own tap: this goal was done on this local day. A second call
   * for a day already checked by hand does nothing.
   */
  check: (goalId: string, day: string) => Promise<void>;
  /**
   * Takes back the owner's own tap for that day, and only that. If something
   * else still confirms the day, the day stays confirmed and says from what.
   */
  uncheck: (goalId: string, day: string) => Promise<void>;
  /**
   * An explicit "not done" for that day. Only ever from a control that says
   * so: a second tap on a confirmed circle is an undo, never this.
   */
  markMissed: (goalId: string, day: string) => Promise<void>;
  /** Removes one assertion the owner says is wrong, whatever it came from. The correction for a source that is not a tap. */
  retract: (observationId: string) => Promise<void>;
  /** Called after anything these answers rest on has changed. */
  subscribe: (listener: () => void) => () => void;
}

/** What an accepted reading of one note asks to be recorded. */
export type NoteFact = {
  goalId: string;
  /** The local day it is about. A range is given as one fact per expressly stated day. */
  day: string;
  state: Exclude<ObservationState, 'excused'>;
  times?: number;
  amount?: Observation['amount'];
  /** The words it came from, for the receipt. */
  wording?: string;
  sameAs?: string;
};

export interface NoteFactsPort {
  /**
   * Makes what is recorded from this note exactly `facts`, as one change:
   * facts it no longer states are removed, and nothing from any other note or
   * from the owner's own taps is touched. The same call twice writes nothing
   * the second time. A call carrying an older `revision` than the one already
   * applied does nothing.
   */
  applyFromNote: (note: { pulseId: string; revision: string; atMs: number }, facts: NoteFact[]) => Promise<void>;
  /** Removes everything recorded from this note. */
  retractNote: (pulseId: string) => Promise<void>;
  /** What is recorded from this note now. */
  recordedFrom: (pulseId: string) => Observation[];
}
