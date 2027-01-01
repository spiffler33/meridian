/**
 * Habits as the sheets use them: what the port says, and which days have been
 * asked about and not answered yet.
 *
 * A tap is felt at once and believed only when it is kept. From the moment of
 * the tap its circle is HELD — a pressed look, with no word and no number in it
 * — and it stays what it was: not done, not counted, no ring on the water. Only
 * when the write is durable does the day read as done. Putting the phone away
 * between the two is an ordinary thing to do, and the app must not have said
 * "done" about something that was never written. A write that fails lets the
 * circle go again and says so in words.
 *
 * Held once for the whole scene, above every sheet, so that a write still on
 * its way when its sheet is closed is not one that can fail with nobody told.
 *
 * It decides four things and no others:
 *
 *  - what a tap on a circle means (`tap`): this day was kept, or take back the
 *    owner's own tap, or nothing when it is not the owner's to take back. Kept
 *    is done for something to do, and expressly clear for a ceiling
 *    (standing.ts). The other thing — not done, or it happened — has a control
 *    of its own that says so, and no tap on a circle ever means it;
 *  - that while a day is waiting for an answer nothing else can be asked of it,
 *    so two taps can never become two writes that contradict each other;
 *  - that the second tap of a natural double tap is not a change of mind;
 *  - that a ring goes out on the water when something was newly confirmed here,
 *    after the write, and for no other reason (ripple.ts).
 */

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import type { DayStatus, HabitDay, HabitMonth, HabitSummary } from '../direction/habitTypes';
import { AREAS } from '../direction/types';
import type { Area } from '../direction/types';
import type { HabitsPort } from './habitPorts';
import { monthOf } from './habitWords';
import { rippleArea, stillArea } from './ripple';
import { byOwnTap, standingOf } from './standing';

/**
 * How long after one tap on a circle the next one on the same circle is not
 * heard. The two taps of a double tap are 80 to 300 ms apart, by which time the
 * first has landed and the same spot has come to mean the opposite: it would
 * confirm a day and take it straight back, and nothing would seem to have
 * happened.
 */
export const DOUBLE_TAP_MS = 400;

/**
 * How long a circle goes on being held once its write has landed and the
 * port's answers do not show it yet. They are worked out again after the
 * write, which takes a moment; letting go at the instant of landing would show
 * the old day for a frame or two on the way to the new one. Past this the
 * port's answer is the truth, whatever it is.
 */
const CATCH_UP_MS = 1500;

/** What has been asked of a day, and how to tell that the port is showing it. */
type Asked = { shows: (day: HabitDay) => boolean };

/** What did not happen, and how the day stood when it did not. */
type Problem = { words: string; status: DayStatus };

/**
 * What a tap on a circle came to.
 *
 *  - `asked`     — to keep the day, or to take the owner's own tap back;
 *  - `elsewhere` — something else has already said how the day stands, and not a
 *                  tap: the row says what, and that is where it is corrected;
 *  - `unheard`   — it is still waiting on the last one, or this is the second
 *                  half of a double tap.
 */
export type Tapped = 'asked' | 'elsewhere' | 'unheard';

type Named = Pick<HabitSummary, 'goalId' | 'area' | 'kind'>;

export interface Habits {
  /** The area's goals, in the order a sheet lists them. */
  summaries: (area: Area) => HabitSummary[];
  /** One of them, by id. */
  find: (goalId: string) => HabitSummary | null;
  month: (goalId: string, month: string) => HabitMonth | null;
  /** The circle. */
  tap: (habit: Named, day: HabitDay) => Tapped;
  /** The day was settled by something other than its own circle, here and just now: the last part of a morning. */
  answerIfKept: (habit: Named, day: HabitDay) => void;
  /** The owner says the other thing: not done, or for a ceiling that it happened. Only ever from a control that says so. */
  against: (habit: Named, day: HabitDay) => void;
  /** One assertion is wrong: a note's, the old checklist's, or the owner's own. */
  retract: (habit: Named, day: HabitDay, observationId: string) => void;
  /** Whether this day has been asked about and not answered. For a pressed look and nothing else. */
  held: (goalId: string, day: HabitDay) => boolean;
  /** What did not happen the last time something was asked of this day, or null. */
  problem: (goalId: string, day: HabitDay) => string | null;
}

const NOT_SAVED = 'That was not saved. Nothing has changed; try again.';
const NOT_TAKEN_BACK = 'That was not taken back. Nothing has changed; try again.';

/** One goal on one day. Neither part is read back out of it. */
function keyOf(goalId: string, day: string): string {
  return `${day} ${goalId}`;
}

function omit<T>(from: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> {
  if (!Object.hasOwn(from, key)) return from;
  const rest = { ...from };
  delete rest[key];
  return rest;
}

/** What can be read, as of one announcement from the port and one set of things asked. */
function answers(
  port: HabitsPort,
  waiting: Readonly<Record<string, Asked>>,
  problems: Readonly<Record<string, Problem>>,
  asOf: number
): Pick<Habits, 'summaries' | 'find' | 'month' | 'held' | 'problem'> & { asOf: number } {
  return {
    asOf,
    summaries: port.summaries,
    month: port.month,
    find: goalId => {
      for (const area of AREAS) {
        const habit = port.summaries(area).find(item => item.goalId === goalId);
        if (habit !== undefined) return habit;
      }
      return null;
    },
    held: (goalId, day) => {
      const key = keyOf(goalId, day.day);
      return Object.hasOwn(waiting, key) && !waiting[key].shows(day);
    },
    problem: (goalId, day) => {
      const key = keyOf(goalId, day.day);
      // It was about the day as it stood then. If the day has moved on since,
      // by any route, what failed no longer matters.
      return Object.hasOwn(problems, key) && problems[key].status === day.status ? problems[key].words : null;
    },
  };
}

export function useHabits(port: HabitsPort): Habits {
  const [asOf, changed] = useReducer((count: number) => count + 1, 0);
  useEffect(() => port.subscribe(changed), [port]);

  const [waiting, setWaiting] = useState<Readonly<Record<string, Asked>>>({});
  const [problems, setProblems] = useState<Readonly<Record<string, Problem>>>({});

  /** The days being written now. A ref as well as state: the second of two taps in one turn has to see the first. */
  const inFlight = useRef(new Set<string>());
  /** When each circle was last heard. */
  const heardAt = useRef(new Map<string, number>());
  /** The waits still to come, so that none of them outlives the page that asked. */
  const lettingGo = useRef(new Set<number>());
  useEffect(() => {
    const pending = lettingGo.current;
    return () => {
      for (const timer of pending) window.clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const ask = useCallback(
    (key: string, was: DayStatus, shows: Asked['shows'], failed: string, write: () => Promise<void>, landed: () => void) => {
      if (inFlight.current.has(key)) return;
      inFlight.current.add(key);
      const asked: Asked = { shows };
      setWaiting(all => ({ ...all, [key]: asked }));
      setProblems(all => omit(all, key));
      /** Only its own: the same day may have been asked something else since. */
      const letGo = () => setWaiting(all => (all[key] === asked ? omit(all, key) : all));

      void write().then(
        () => {
          inFlight.current.delete(key);
          landed();
          const timer = window.setTimeout(() => {
            lettingGo.current.delete(timer);
            letGo();
          }, CATCH_UP_MS);
          lettingGo.current.add(timer);
        },
        (failure: unknown) => {
          if (import.meta.env.DEV) console.error('A habit was not written:', failure);
          inFlight.current.delete(key);
          // Tapping it again straight away is trying again, not a double tap.
          heardAt.current.delete(key);
          letGo();
          setProblems(all => ({ ...all, [key]: { words: failed, status: was } }));
        }
      );
    },
    []
  );

  const answerIfKept = useCallback(
    ({ goalId, area, kind }: Named, { day }: HabitDay) => {
      const shown = port.month(goalId, monthOf(day))?.days.find(item => item.day === day);
      if (shown !== undefined && standingOf(kind, shown.status) === 'kept') rippleArea(area, keyOf(goalId, day));
    },
    [port]
  );

  const tap = useCallback(
    (habit: Named, day: HabitDay): Tapped => {
      const key = keyOf(habit.goalId, day.day);
      const now = performance.now();
      if (inFlight.current.has(key)) return 'unheard';
      if (now - (heardAt.current.get(key) ?? Number.NEGATIVE_INFINITY) < DOUBLE_TAP_MS) return 'unheard';

      const { goalId, area, kind } = habit;
      const standing = standingOf(kind, day.status);
      // A day that was kept; and, for a ceiling, one on which it happened. A
      // tap may not make that day clear: it takes back what the owner said, and
      // what something else said is corrected where it is shown.
      const spokenFor = standing === 'kept' || (standing === 'against' && kind === 'ceiling');
      if (spokenFor && !byOwnTap(day)) return 'elsewhere';
      heardAt.current.set(key, now);

      if (spokenFor) {
        ask(
          key,
          day.status,
          shown => !byOwnTap(shown),
          NOT_TAKEN_BACK,
          () => port.uncheck(goalId, day.day),
          () => stillArea(area, key)
        );
        return 'asked';
      }
      ask(
        key,
        day.status,
        shown => standingOf(kind, shown.status) === 'kept',
        NOT_SAVED,
        // For a ceiling "explicitly not" is the day it was clear, and the only
        // honest way one is ever known to have been kept.
        () => (kind === 'ceiling' ? port.markMissed(goalId, day.day) : port.check(goalId, day.day)),
        // Asked of the day itself: what is recorded can still leave it unsettled,
        // and then there is nothing for the water to answer.
        () => answerIfKept(habit, day)
      );
      return 'asked';
    },
    [ask, port, answerIfKept]
  );

  const against = useCallback(
    (habit: Named, day: HabitDay) => {
      const { goalId, area, kind } = habit;
      const key = keyOf(goalId, day.day);
      ask(
        key,
        day.status,
        shown => standingOf(kind, shown.status) === 'against',
        NOT_SAVED,
        () => (kind === 'ceiling' ? port.check(goalId, day.day) : port.markMissed(goalId, day.day)),
        // Recorded. The water has nothing to say about it, and if it was about
        // to answer the same day it no longer does.
        () => stillArea(area, key)
      );
    },
    [ask, port]
  );

  const retract = useCallback(
    (habit: Named, day: HabitDay, observationId: string) => {
      const key = keyOf(habit.goalId, day.day);
      const last = day.sources.every(source => source.observationId === observationId);
      ask(
        key,
        day.status,
        shown => shown.sources.every(source => source.observationId !== observationId),
        NOT_TAKEN_BACK,
        () => port.retract(observationId),
        () => {
          if (last) stillArea(habit.area, key);
        }
      );
    },
    [ask, port]
  );

  return useMemo<Habits>(
    () => ({ ...answers(port, waiting, problems, asOf), tap, answerIfKept, against, retract }),
    [port, waiting, problems, asOf, tap, answerIfKept, against, retract]
  );
}
