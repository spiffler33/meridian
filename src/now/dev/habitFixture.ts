/**
 * Habits kept in memory, for the harness and the tests.
 *
 * It answers through the same `HabitsPort` the app does, from a list of things
 * said about invented goals on invented days, and it keeps the contract's rules
 * in the plainest way that keeps them: one day has one status, two reports of a
 * day are one day, a blank is nothing, and a run stops at a blank without
 * having been broken by it. It is not the engine, and nothing in the app
 * imports it. What it is for is putting every state a sheet can be in on the
 * screen, and letting a write be slow or fail on request.
 */

import { addDays, isoWeekday } from '../../direction';
import { DEFAULT_IMPORTANCE, UNIT_DAYS, UNIT_TIMES, manualObservationId } from '../../direction/habitTypes';
import type {
  HabitDay,
  HabitKind,
  HabitMonth,
  HabitSourceNote,
  HabitSummary,
  Importance,
  LightLevel,
  ObservationSource,
  ObservationState,
  Per,
  Streak,
  Unit,
} from '../../direction/habitTypes';
import type { Area } from '../../direction/types';
import type { HabitsPort } from '../habitPorts';
import { addMonths, monthOf } from '../habitWords';
import { standingOf } from '../standing';

// ============================================================================
// What a fixture is made of
// ============================================================================

export type FixtureGoal = {
  id: string;
  area: Area;
  title: string;
  kind?: HabitKind;
  importance?: Importance;
  cadenceWords?: string | null;
  /** What it is counted in, and how many of them are enough. A ceiling has `of` too; no summary ever says so. */
  per?: Per;
  unit?: Unit;
  of?: number;
  /** ISO weekdays it is asked on. Absent = every day. */
  asked?: readonly number[];
  /** False for one only a note or a connected source can feed. */
  manual?: boolean;
  /** Lines the engine would add under a month. */
};

export type Said = {
  id: string;
  goalId: string;
  day: string;
  state: ObservationState;
  source: ObservationSource;
  label: string;
  wording?: string;
  times?: number;
  amount?: HabitDay['amount'];
  atMs: number;
};

export type HabitFixtureOptions = {
  /** The local day it is. The fixture has no clock. */
  today: string;
  goals: readonly FixtureGoal[];
  said?: readonly Said[];
  /** What was recorded and does not settle its day, by goal and day: `loom 2027-01-12`. */
  partly?: Readonly<Record<string, NonNullable<HabitDay['partial']>>>;
  /** ISO weekday, 1 = Monday. */
  weekStart?: number;
  /** How long a write takes to land. */
  delayMs?: number;
  /** Every write is refused, after that long. */
  failing?: boolean;
};

export interface HabitFixture extends HabitsPort {
  /** Every write asked for, in order. */
  calls: string[];
  /** Turn refusal on or off. */
  refuse: (failing: boolean) => void;
  /** What there is to keep has been changed in the editor. */
  keep: (goals: readonly FixtureGoal[]) => void;
  /** How much of today has been recorded of something that does not settle it, or nothing. */
  partly: (goalId: string, partial: HabitDay['partial'] | null) => void;
  /** The same facts arriving by another way than these controls: another device, a note. */
  arrive: (said: Said) => void;
  /** A level to draw each light at, so the lake answers in the harness. Invented arithmetic; the engine has its own. */
  level: (area: Area) => LightLevel;
}

// ── Saying things ───────────────────────────────────────────────────────────

/** 20:10 in the evening of a day, as an instant. The time itself is never asserted on. */
function evening(day: string): number {
  return Date.parse(`${day}T20:10:00+08:00`);
}

/** The owner's own tap. `label` is the engine's to word; these are the plainest there are. */
export function byHand(goalId: string, day: string, state: ObservationState = 'done', label?: string): Said {
  return {
    id: manualObservationId(goalId, day),
    goalId,
    day,
    state,
    source: 'manual',
    label: label ?? (state === 'missed' ? 'You said it was not' : 'You checked it'),
    atMs: evening(day),
  };
}

/** A ceiling's: that the day was clear, or that it happened. */
export const clearByHand = (goalId: string, day: string) => byHand(goalId, day, 'missed', 'You said it was clear');
export const happenedByHand = (goalId: string, day: string) => byHand(goalId, day, 'done', 'You said it happened');

export function byNote(goalId: string, day: string, at: string, wording: string, more: Partial<Said> = {}): Said {
  return {
    id: `p:note-${goalId}-${day}:${goalId}:${day}`,
    goalId,
    day,
    state: 'done',
    source: 'pulse',
    label: `From a note at ${at}`,
    wording,
    atMs: Date.parse(`${day}T${at}:00+08:00`),
    ...more,
  };
}

export function byOldChecklist(goalId: string, day: string): Said {
  return {
    id: `l:old-${goalId}:${day}`,
    goalId,
    day,
    state: 'done',
    source: 'legacy',
    label: 'From the old checklist',
    atMs: evening(day),
  };
}

/** Every day from one to another, both included. */
export function daysFrom(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

// ============================================================================
// The port
// ============================================================================

type Span = { from: string; to: string; length: number; endedBy: 'unknown' | 'missed' | null };

export function createHabitFixture(options: HabitFixtureOptions): HabitFixture {
  const { today, weekStart = 1, delayMs = 0 } = options;
  let goals = options.goals;
  const said = new Map((options.said ?? []).map(item => [item.id, item]));
  const partly = new Map(Object.entries(options.partly ?? {}));
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  let failing = options.failing ?? false;

  const changed = () => {
    for (const listener of Array.from(listeners)) listener();
  };

  // ── Days ──────────────────────────────────────────────────────────────────

  const dayOf = (goal: FixtureGoal, day: string): HabitDay => {
    const nothing = { day, times: 0, sources: [], checkedByHand: false };
    if (day > today) return { ...nothing, status: 'future' };
    const about = [...said.values()]
      .filter(item => item.goalId === goal.id && item.day === day)
      .sort((a, b) => b.atMs - a.atMs);
    const note = ({ source, id, label, wording, atMs }: Said): HabitSourceNote => ({
      source,
      observationId: id,
      label,
      ...(wording === undefined ? {} : { wording }),
      atMs,
    });
    const done = about.filter(item => item.state === 'done');
    if (done.length > 0) {
      const amount = done.find(item => item.amount !== undefined)?.amount;
      return {
        day,
        status: 'confirmed',
        times: Math.max(1, ...done.map(item => item.times ?? 1)),
        ...(amount === undefined ? {} : { amount }),
        sources: done.map(note),
        checkedByHand: done.some(item => item.source === 'manual'),
      };
    }
    const [other] = about;
    if (other !== undefined) {
      return { ...nothing, status: other.state === 'missed' ? 'missed' : 'excused', sources: about.map(note) };
    }
    const asked = goal.asked === undefined || goal.asked.includes(isoWeekday(day));
    const partial = partly.get(`${goal.id} ${day}`);
    return { ...nothing, status: asked ? 'unknown' : 'excused', ...(asked && partial !== undefined ? { partial } : {}) };
  };

  const earliest = (goal: FixtureGoal): string =>
    [...said.values()].filter(item => item.goalId === goal.id).reduce((first, item) => (item.day < first ? item.day : first), today);

  // ── Runs ──────────────────────────────────────────────────────────────────

  /** The first day of the period a day is in, and the last. */
  const periodOf = (per: Per, day: string): { from: string; to: string } => {
    if (per === 'day') return { from: day, to: day };
    if (per === 'week') {
      const from = addDays(day, -((isoWeekday(day) - weekStart + 7) % 7));
      return { from, to: addDays(from, 6) };
    }
    const from = `${monthOf(day)}-01`;
    return { from, to: addDays(`${addMonths(monthOf(day), 1)}-01`, -1) };
  };

  const counted = (goal: FixtureGoal, from: string, to: string): number =>
    daysFrom(from, to)
      .map(day => dayOf(goal, day))
      .filter(day => day.status === 'confirmed')
      .reduce((sum, day) => sum + (goal.unit === UNIT_TIMES ? day.times : 1), 0);

  /**
   * Every run there has been, oldest first, of the days that were kept. A
   * ceiling's here are its clear days one after another, whatever it is counted
   * over: it is the run the owner can see.
   */
  const runsOf = (goal: FixtureGoal): Span[] => {
    const kind = goal.kind ?? 'target';
    const per = kind === 'target' ? (goal.per ?? 'day') : 'day';
    const standing = (day: HabitDay) => standingOf(kind, day.status);
    const runs: Span[] = [];
    let open: Span | null = null;
    const end = (by: 'unknown' | 'missed') => {
      if (open !== null) runs.push({ ...open, endedBy: by });
      open = null;
    };
    for (let at = periodOf(per, earliest(goal)); at.from <= today; at = periodOf(per, addDays(at.to, 1))) {
      const days = daysFrom(at.from, at.to > today ? today : at.to).map(day => dayOf(goal, day));
      const met = per === 'day' ? standing(days[0]) === 'kept' : counted(goal, at.from, at.to) >= (goal.of ?? 1);
      if (met) {
        const before: Span | null = open;
        open =
          before === null
            ? { from: at.from, to: at.to, length: 1, endedBy: null }
            : { ...(before as Span), to: at.to, length: (before as Span).length + 1 };
        continue;
      }
      const spoken = days.some(day => standing(day) === 'against');
      // Not over yet, and not asked for: neither says anything about a run.
      if ((at.to >= today && !(per === 'day' && spoken)) || days.every(day => day.status === 'excused')) continue;
      end(spoken ? 'missed' : 'unknown');
    }
    if (open !== null) runs.push(open);
    return runs;
  };

  const streakOf = (goal: FixtureGoal): Streak => {
    const runs = runsOf(goal);
    const unit = goal.kind === undefined || goal.kind === 'target' ? (goal.per ?? 'day') : 'day';
    const newest = runs.at(-1);
    const reaches = newest !== undefined && newest.endedBy === null;
    const last = reaches ? runs.at(-2) : newest;
    return {
      unit,
      current: reaches ? newest.length : 0,
      ...(reaches ? { currentFrom: newest.from, currentTo: newest.to > today ? today : newest.to } : {}),
      ...(last === undefined
        ? {}
        : { last: { length: last.length, from: last.from, to: last.to, endedBy: last.endedBy ?? 'unknown' } }),
    };
  };

  // ── Answers ───────────────────────────────────────────────────────────────

  const countsIn = (goal: FixtureGoal, month: string) => {
    const days = daysFrom(`${month}-01`, addDays(`${addMonths(month, 1)}-01`, -1)).map(day => dayOf(goal, day));
    const done = days.filter(day => day.status === 'confirmed');
    return {
      days,
      counts: {
        days: done.length,
        times: done.reduce((sum, day) => sum + day.times, 0),
        missed: days.filter(day => day.status === 'missed').length,
      },
    };
  };

  const summaryOf = (goal: FixtureGoal): HabitSummary => {
    const kind = goal.kind ?? 'target';
    const now = dayOf(goal, today);
    const month = monthOf(today);
    const { counts } = countsIn(goal, month);
    const per = goal.per ?? 'day';
    const present = periodOf(per, today);
    const period: HabitSummary['period'] =
      goal.of === undefined || kind === 'outcome' || kind === 'qualitative'
        ? undefined
        : {
            have: counted(goal, present.from, today),
            ...(kind === 'ceiling' ? {} : { of: goal.of }),
            per,
            unit: goal.unit ?? UNIT_DAYS,
            covered: false,
          };
    return {
      goalId: goal.id,
      area: goal.area,
      title: goal.title,
      kind,
      importance: goal.importance ?? DEFAULT_IMPORTANCE,
      cadenceWords: goal.cadenceWords ?? null,
      checkable: goal.manual !== false && now.status !== 'excused',
      ...(goal.manual === false ? { byHand: false } : {}),
      today: now,
      month: { month, days: counts.days, times: counts.times, missed: counts.missed },
      streak: streakOf(goal),
      ...(period === undefined ? {} : { period }),
    };
  };

  const monthFor = (goal: FixtureGoal, month: string): HabitMonth => {
    const { days, counts } = countsIn(goal, month);
    const [first] = days;
    const last = days[days.length - 1];
    return {
      goalId: goal.id,
      month,
      title: goal.title,
      days,
      firstWeekday: isoWeekday(first.day),
      weekStart,
      counts,
      streak: streakOf(goal),
      runs: runsOf(goal)
        .filter(run => run.from <= last.day && run.to >= first.day)
        .map(({ from, to }) => ({ from, to })),
      facts: [],
      hasPrevious: month > monthOf(earliest(goal)),
      hasNext: month < monthOf(today),
    };
  };

  const goalOf = (goalId: string) => goals.find(goal => goal.id === goalId);

  // ── Writes ────────────────────────────────────────────────────────────────

  const write = async (call: string, change: () => void): Promise<void> => {
    calls.push(call);
    await new Promise<void>(resolve => {
      if (delayMs > 0) window.setTimeout(resolve, delayMs);
      else resolve();
    });
    if (failing) throw new Error('The fixture was told to refuse.');
    change();
    changed();
  };

  return {
    calls,
    refuse: next => {
      failing = next;
    },
    keep: next => {
      goals = next;
      changed();
    },
    partly: (goalId, partial) => {
      if (partial) partly.set(`${goalId} ${today}`, partial);
      else partly.delete(`${goalId} ${today}`);
      changed();
    },
    arrive: item => {
      said.set(item.id, item);
      changed();
    },
    summaries: area => goals.filter(goal => goal.area === area).map(summaryOf),
    month: (goalId, month) => {
      const goal = goalOf(goalId);
      return goal === undefined ? null : monthFor(goal, month);
    },
    check: (goalId, day) =>
      write(`check ${goalId} ${day}`, () => {
        const item = goalOf(goalId)?.kind === 'ceiling' ? happenedByHand(goalId, day) : byHand(goalId, day);
        said.set(item.id, item);
      }),
    uncheck: (goalId, day) => write(`uncheck ${goalId} ${day}`, () => said.delete(manualObservationId(goalId, day))),
    markMissed: (goalId, day) =>
      write(`miss ${goalId} ${day}`, () => {
        const item = goalOf(goalId)?.kind === 'ceiling' ? clearByHand(goalId, day) : byHand(goalId, day, 'missed');
        said.set(item.id, item);
      }),
    retract: observationId => write(`retract ${observationId}`, () => said.delete(observationId)),
    subscribe: listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    level: area => {
      const weighted = goals.filter(goal => goal.area === area && (goal.kind === undefined || goal.kind === 'target'));
      const contributions = weighted.map(goal => {
        const per = goal.per ?? 'day';
        const from = per === 'day' ? addDays(today, -6) : periodOf(per, today).from;
        const wanted = per === 'day' ? 7 : (goal.of ?? 1);
        return {
          goalId: goal.id,
          weight: 3,
          value: Math.min(1, counted(goal, from, today) / wanted),
          basis: 'observed' as const,
        };
      });
      if (contributions.length === 0) return { brightness: 0.65, height: 0, weighted: false, contributions };
      const mean = contributions.reduce((sum, item) => sum + item.value, 0) / contributions.length;
      return { brightness: 0.3 + 0.7 * mean, height: mean, weighted: true, contributions };
    },
  };
}
