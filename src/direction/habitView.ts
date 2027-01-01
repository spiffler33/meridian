/**
 * What a light's sheet and a habit's month are made of.
 *
 * Everything here is read from the one book (`habits.ts`), so a row, a calendar
 * and the light above them cannot be counting different things. Periods are the
 * real ones the owner lives in: this week, this month.
 */

import { compareCodeUnits } from '../lib/order';
import { inForce } from './goals';
import { cadenceWords, monthFacts, weekdayWords } from './habitText';
import { DEFAULT_IMPORTANCE, UNIT_DAYS, isQuantity } from './habitTypes';
import type { HabitKind, HabitMonth, HabitSummary, Importance, Unit } from './habitTypes';
import { askedWeekdays, isHabit, sourcesOf } from './habits';
import type { Habit, HabitBook } from './habits';
import { morningWords } from './morning';
import { eachDay, monthOf, monthPeriod, periodOf } from './periods';
import { isCovered, neededIn, runsOf, streakOf, tallyOf } from './runs';
import { isoWeekday } from './time';
import type { Area } from './types';

const IMPORTANCE_ORDER: Readonly<Record<Importance, number>> = { essential: 0, important: 1, nice: 2 };
const KIND_ORDER: Readonly<Record<HabitKind, number>> = { target: 0, outcome: 1, qualitative: 2, ceiling: 3 };

// ============================================================================
// An area's habits
// ============================================================================

/** The habits of an area as of now, in the order its sheet lists them: what matters most first, and then by name. */
export function habitsIn(book: HabitBook, area: Area): Habit[] {
  return book.habits
    .filter(({ goal }) => goal.area === area && isHabit(goal) && inForce(goal, book.today) && (goal.startDay ?? '') <= book.today)
    .sort(
      (a, b) =>
        // The work morning is what the day's work is, and comes before any of it.
        Number(b.lens !== undefined) - Number(a.lens !== undefined) ||
        IMPORTANCE_ORDER[a.goal.importance ?? DEFAULT_IMPORTANCE] - IMPORTANCE_ORDER[b.goal.importance ?? DEFAULT_IMPORTANCE] ||
        KIND_ORDER[a.ask.kind] - KIND_ORDER[b.ask.kind] ||
        compareCodeUnits(a.title, b.title) ||
        compareCodeUnits(a.goal.id, b.goal.id)
    );
}

export function habitSummaries(book: HabitBook, area: Area): HabitSummary[] {
  return habitsIn(book, area).map(habit => summaryOf(habit, book));
}

function summaryOf(habit: Habit, book: HabitBook): HabitSummary {
  const { goal, ask, title, on } = habit;
  const today = on(book.today).shown;
  const byHand = sourcesOf(goal).manual;
  const month = monthOf(book.today);
  const { days, times, missed } = tallyOf(habit, monthPeriod(month), book.today);
  const period = periodNow(habit, book);
  return {
    goalId: goal.id,
    area: goal.area,
    title,
    kind: ask.kind,
    importance: goal.importance ?? DEFAULT_IMPORTANCE,
    cadenceWords:
      habit.lens === undefined
        ? cadenceWords(ask, askedWeekdays(goal))
        : morningWords(habit.lens, weekdayWords(askedWeekdays(goal))),
    // A day off offers no circle, unless there is something on it to take back.
    checkable: byHand && today.status !== 'excused',
    byHand,
    today,
    month: { month, days, times, missed },
    streak: streakOf(habit, book),
    ...(period === undefined ? {} : { period }),
  };
}

/** How the present day, week or month stands, in real units, or nothing for what has no number to stand against. */
function periodNow(habit: Habit, { today, weekStart }: HabitBook): HabitSummary['period'] {
  const { ask, on } = habit;
  if (ask.kind !== 'target' && ask.kind !== 'ceiling') return undefined;
  const { per, unit } = ask;
  const tally = tallyOf(habit, periodOf(per, today, weekStart), today);
  const covered = isCovered(tally);
  const estimated = tally.estimated ? { estimated: true } : {};
  // Nothing says how much of a ceiling there is. That would be an invitation.
  if (ask.kind === 'ceiling') return { have: tally.shown, per, unit, covered, ...estimated };

  const { shown } = on(today);
  if (per === 'day' && ask.measure !== null) {
    const { atLeast } = ask.measure;
    return {
      have: shown.amount?.value ?? 0,
      ...(atLeast === undefined ? {} : { of: atLeast }),
      per,
      unit: ask.measure.unit,
      covered,
      ...(shown.amount?.quality === 'estimated' ? { estimated: true } : {}),
    };
  }
  // One walk of two is one walk, though the day is not done yet.
  const have = per === 'day' ? (shown.partial?.have ?? (unit === UNIT_DAYS ? tally.days : tally.times)) : tally.shown;
  return { have, of: neededIn(habit), per, unit, covered, ...estimated };
}

// ============================================================================
// A month
// ============================================================================

/** One real local month of one habit, or null where there is no such habit or no such month. */
export function habitMonth(book: HabitBook, goalId: string, month: string): HabitMonth | null {
  const habit = book.of(goalId);
  const span = monthPeriod(month);
  const days = eachDay(span);
  if (habit === undefined || !isHabit(habit.goal) || days.length === 0) return null;

  const { today, weekStart } = book;
  const { days: done, times, missed } = tallyOf(habit, span, today);
  const thisMonth = monthOf(today);
  const [first] = habit.spoken;
  const amount = amountIn(habit, month, book);
  return {
    goalId,
    month,
    title: habit.title,
    days: days.map(day => habit.on(day).shown),
    firstWeekday: isoWeekday(span.from),
    weekStart,
    counts: { days: done, times, missed },
    ...(amount === null ? {} : { amount }),
    streak: streakOf(habit, book),
    runs: runsOf(habit, book)
      .filter(run => run.from <= span.to && run.to >= span.from)
      .map(({ from, to }) => ({ from, to })),
    facts: factsOf(habit, month, book),
    // Always as far as last month, where a day can still be put right, and then
    // as far as there is anything to see.
    hasPrevious: month === thisMonth || (month < thisMonth && first !== undefined && monthOf(first) < month),
    hasNext: month < thisMonth,
  };
}

/**
 * What a month came to in the habit's own unit. Hours are worth adding up where
 * the goal itself adds them up: a month of days at two hours each is not
 * sixty hours of anything.
 */
function amountIn({ ask, ...habit }: Habit, month: string, { today }: HabitBook): { value: number; unit: Unit; estimated: boolean } | null {
  if ((ask.kind !== 'target' && ask.kind !== 'ceiling') || ask.per === 'day' || !isQuantity(ask.unit)) return null;
  const { shown, estimated } = tallyOf({ ask, ...habit }, monthPeriod(month), today);
  return shown > 0 ? { value: shown, unit: ask.unit, estimated } : null;
}

/** What a month held, in words. Empty for a month with nothing in it. */
function factsOf(habit: Habit, month: string, book: HabitBook): string[] {
  const tally = tallyOf(habit, monthPeriod(month), book.today);
  const clear = habit.ask.kind === 'ceiling' ? tally.missed : null;
  return monthFacts(habit.title, { ...tally, clear, amount: amountIn(habit, month, book) }, month, book.today);
}

/** The first thing there is to say of each of an area's habits this month, and nothing of one there is nothing to say about. */
export function factsIn(book: HabitBook, area: Area): string[] {
  return habitsIn(book, area).flatMap(habit => factsOf(habit, monthOf(book.today), book).slice(0, 1));
}
