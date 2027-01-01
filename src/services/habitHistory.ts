/**
 * What was recorded, by the day and by the month, for the views that look back.
 *
 * It says what is on the record and nothing about what is not: a day or a month
 * nobody wrote down is empty here, which is not the same as a day on which
 * nothing was done, and nothing is a share of anything. A habit the owner has
 * since put away is still in the months it was kept in.
 *
 * Ticks in the old checklist are history too. One that is mapped to a goal is
 * that goal's record and is counted there; any other is listed under the name
 * it had, and belongs to an area only where the owner has mapped it to one.
 */

import { isHabit } from '../direction';
import type { HabitBook } from '../direction';
import type { HabitDay, HabitKind } from '../direction/habitTypes';
import { addMonths, eachDay, monthOf, monthPeriod } from '../direction/periods';
import { AREAS } from '../direction/types';
import type { Area, AreaMappings, Goal } from '../direction/types';
import type { HabitCompletion } from '../lib/entities';
import { compareCodeUnits } from '../lib/order';

/** A tick in the old checklist that no goal has taken in. */
export type OldTick = { habitId: string; label: string; areas: Area[] };

export type DayHistory = {
  day: string;
  /** Every habit something was said of that day, in the order of the areas. */
  habits: { goalId: string; area: Area; title: string; kind: HabitKind; day: HabitDay }[];
  checklist: OldTick[];
};

export type MonthHistory = {
  month: string;
  areas: Record<
    Area,
    {
      /** Different days on which something in the area was done. What a ceiling counts is not something done. */
      days: number;
      /** Habits with anything on the record this month. For a ceiling, `days` is days it happened and `missed` its clear ones. */
      habits: { goalId: string; title: string; kind: HabitKind; days: number; times: number; missed: number }[];
    }
  >;
  checklist: (OldTick & { days: number })[];
};

export type HistorySource = {
  book: HabitBook;
  completions: readonly HabitCompletion[];
  names: ReadonlyMap<string, string>;
  mappings: AreaMappings['habits'];
};

/** What the old list is called where even its name is gone. */
const UNNAMED = 'An old habit';

/** Ticks nobody has mapped to a goal, each once a day. */
function ticksOn({ book, completions, names, mappings }: HistorySource, isIn: (day: string) => boolean): Map<string, OldTick & { on: Set<string> }> {
  const taken = new Set(book.habits.flatMap(({ goal }: { goal: Goal }) => goal.counts?.habits ?? []));
  const ticks = new Map<string, OldTick & { on: Set<string> }>();
  for (const { habit_id: habitId, date } of completions) {
    if (habitId.length === 0 || taken.has(habitId) || !isIn(date)) continue;
    const known = ticks.get(habitId);
    if (known !== undefined) known.on.add(date);
    else {
      const label = names.get(habitId)?.trim() || UNNAMED;
      ticks.set(habitId, { habitId, label, areas: Object.hasOwn(mappings, habitId) ? mappings[habitId] : [], on: new Set([date]) });
    }
  }
  return new Map([...ticks].sort(([a, x], [b, y]) => compareCodeUnits(x.label, y.label) || compareCodeUnits(a, b)));
}

/** In the order of the areas, and by name within one. */
function inOrder(book: HabitBook) {
  return book.habits
    .filter(({ goal }) => isHabit(goal))
    .sort(
      (a, b) =>
        AREAS.indexOf(a.goal.area) - AREAS.indexOf(b.goal.area) ||
        compareCodeUnits(a.title, b.title) ||
        compareCodeUnits(a.goal.id, b.goal.id)
    );
}

export function dayHistory(source: HistorySource, day: string): DayHistory {
  return {
    day,
    habits: inOrder(source.book).flatMap(({ goal, title, ask, spoken, on }) =>
      spoken.includes(day) ? [{ goalId: goal.id, area: goal.area, title, kind: ask.kind, day: on(day).shown }] : []
    ),
    checklist: [...ticksOn(source, (date) => date === day).values()].map(({ habitId, label, areas }) => ({ habitId, label, areas })),
  };
}

export function monthHistory(source: HistorySource, month: string): MonthHistory {
  const active = new Map<Area, Set<string>>(AREAS.map((area) => [area, new Set()]));
  const areas = Object.fromEntries(AREAS.map((area) => [area, { days: 0, habits: [] }])) as unknown as MonthHistory['areas'];
  for (const { goal, title, ask, spoken, on } of inOrder(source.book)) {
    const said = spoken.filter((day) => monthOf(day) === month).map((day) => on(day).shown);
    const done = said.filter(({ status }) => status === 'confirmed');
    const missed = said.filter(({ status }) => status === 'missed').length;
    if (done.length + missed === 0) continue;
    const times = done.reduce((sum, day) => sum + day.times, 0);
    areas[goal.area].habits.push({ goalId: goal.id, title, kind: ask.kind, days: done.length, times, missed });
    if (ask.kind !== 'ceiling') for (const { day } of done) active.get(goal.area)?.add(day);
  }
  const ticks = [...ticksOn(source, (date) => monthOf(date) === month && date <= source.book.today).values()];
  for (const { areas: supported, on } of ticks) for (const area of supported) for (const day of on) active.get(area)?.add(day);
  for (const area of AREAS) areas[area].days = active.get(area)?.size ?? 0;
  return {
    month,
    areas,
    checklist: ticks.map(({ habitId, label, areas: supported, on }) => ({ habitId, label, areas: supported, days: on.size })),
  };
}

/** The months from one to another, both included, oldest first. */
export function monthsFrom(from: string, to: string): string[] {
  const months: string[] = [];
  for (let month = from; month <= to && eachDay(monthPeriod(month)).length > 0; month = addMonths(month, 1)) months.push(month);
  return months;
}

/** The month of the earliest thing on the record, or null where there is none. */
export function firstMonth({ book, completions }: HistorySource): string | null {
  const days = [...book.habits.flatMap(({ spoken }) => spoken.slice(0, 1)), ...completions.map(({ date }) => date)];
  const first = days.filter((day) => day <= book.today).sort(compareCodeUnits)[0];
  return first === undefined ? null : monthOf(first);
}
