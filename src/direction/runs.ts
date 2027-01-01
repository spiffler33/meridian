/**
 * Runs — days for a daily habit, weeks for a weekly target, months for a
 * monthly one, counted in the real ones the owner lives in.
 *
 * Three things can stand between two periods that were met, and they are kept
 * apart because they mean different things:
 *
 *  - **a day off** joins them. Nothing was asked, so nothing was missed, and it
 *    adds nothing to the length either;
 *  - **an unknown one** does not join them and breaks nothing. The run before it
 *    stays where it was, as the last run there is a record of, and a truthful
 *    report for the gap makes one run of the two;
 *  - **an explicit miss** ends a run, and nothing that is said about other days
 *    can join what is on either side of it.
 *
 * The period that is not over yet is left open. It counts from the moment it is
 * met, and until then it says nothing.
 *
 * Nothing here is stored, so there is nothing to catch up on: a run is what the
 * record says each time it is asked.
 */

import { UNIT_DAYS, isQuantity } from './habitTypes';
import type { Per, Streak } from './habitTypes';
import { askedWeekdays } from './habits';
import type { Ask, DayRecord, Habit, HabitBook } from './habits';
import { eachDay, periodOf } from './periods';
import type { Period } from './periods';
import { addDays } from './time';

// ============================================================================
// What a stretch of days came to
// ============================================================================

export type Tally = {
  /** What was recorded, in the unit asked for. For a target what counts toward it; for a ceiling what counts against it. */
  units: number;
  /** The same with the guesses in, which is what is shown. */
  shown: number;
  estimated: boolean;
  /** Days it was done on, or a ceiling had an occurrence on. */
  days: number;
  times: number;
  /** Days expressly said to have had none. */
  missed: number;
  /** Days asked for and not suspended that have gone by with nothing said of them. */
  blank: number;
  /** Days asked for, suspended or not, up to the end of the stretch. */
  asked: number;
  eased: number;
  /** Days that were asked for and accounted for, one way or the other. */
  accounted: number;
};

/** What one day adds in the unit a goal counts in. Only what is firmly known. */
export function unitsOn(ask: Ask, { shown, firm }: DayRecord): number {
  if (ask.kind !== 'target' && ask.kind !== 'ceiling') return shown.status === 'confirmed' ? 1 : 0;
  if (isQuantity(ask.unit)) return shown.status === 'missed' ? 0 : firm;
  if (shown.status !== 'confirmed') return 0;
  return ask.unit === UNIT_DAYS ? 1 : shown.times;
}

/**
 * Whether a day is accounted for: somebody has said how it was, and that is the
 * whole of it. A ceiling on a quantity needs the day's whole figure, because
 * the parts of a day that were written down are never proof of the rest.
 */
export function isAccounted(ask: Ask, { shown, whole }: DayRecord): boolean {
  if (shown.status === 'missed') return true;
  if (shown.status !== 'confirmed') return false;
  return ask.kind !== 'ceiling' || !isQuantity(ask.unit) || whole;
}

/** What the days of a stretch came to, up to today. */
export function tallyOf(habit: Habit, { from, to }: Period, today: string): Tally {
  const { ask, on } = habit;
  const tally: Tally = {
    units: 0, shown: 0, estimated: false, days: 0, times: 0, missed: 0, blank: 0, asked: 0, eased: 0, accounted: 0,
  };
  const quantity = (ask.kind === 'target' || ask.kind === 'ceiling') && isQuantity(ask.unit);
  for (const day of eachDay({ from, to })) {
    const record = on(day);
    const { shown, asked, eased } = record;
    if (asked) tally.asked += 1;
    if (asked && eased) tally.eased += 1;
    if (day > today) continue;

    if (shown.status === 'confirmed') {
      tally.days += 1;
      tally.times += shown.times;
    }
    if (shown.status === 'missed') tally.missed += 1;
    // What a ceiling allows is suspended with the rest: nothing on such a day is held against it.
    if (ask.kind !== 'ceiling' || (asked && !eased)) {
      const units = unitsOn(ask, record);
      tally.units += units;
      tally.shown += quantity ? (shown.status === 'missed' ? 0 : (shown.amount?.value ?? 0)) : units;
      if (quantity && shown.amount?.quality === 'estimated') tally.estimated = true;
    }
    if (!asked || eased) continue;
    if (isAccounted(ask, record)) tally.accounted += 1;
    else if (day < today) tally.blank += 1;
  }
  return tally;
}

/**
 * Whether every day of a stretch that has gone by was accounted for, and at
 * least one was. Without this, "none" is only that nobody said.
 */
export function isCovered(tally: Tally): boolean {
  return tally.accounted > 0 && tally.blank === 0;
}

// ============================================================================
// What a period came to
// ============================================================================

/** `open` is the present one, while it can still become anything. */
export type Verdict = 'met' | 'missed' | 'excused' | 'unknown' | 'open';

/** The period a goal's runs are counted in. */
export function runUnit(ask: Ask): Per {
  return ask.kind === 'target' || ask.kind === 'ceiling' ? ask.per : 'day';
}

/** How much a period has to hold. Nobody can have five days out of a week that has three in it. */
export function neededIn(habit: Habit): number {
  const { ask, goal } = habit;
  if (ask.kind !== 'target') return 1;
  const most = ask.per === 'week' && ask.unit === UNIT_DAYS ? Math.max(1, askedWeekdays(goal).length) : ask.count;
  return Math.min(ask.count, most);
}

export function verdictOn(habit: Habit, period: Period, today: string): Verdict {
  const { ask } = habit;
  if (runUnit(ask) === 'day') return dayVerdict(habit, period.from, today);

  const tally = tallyOf(habit, period, today);
  const isOver = period.to < today;
  if (ask.kind === 'ceiling') {
    if (tally.units > ask.max) return 'missed';
    if (!isOver) return 'open';
    if (isCovered(tally)) return 'met';
    return tally.asked === tally.eased ? 'excused' : 'unknown';
  }

  const needed = neededIn(habit);
  if (tally.units >= needed) return 'met';
  if (!isOver) return 'open';
  if (tally.asked === tally.eased) return 'excused';
  // Short, and known to be: either nobody left a day unspoken for, or every one
  // they did could not have made it up. A week that was partly suspended was
  // asked for less, so it is not held against the run.
  const couldHave = ask.kind === 'target' && ask.unit === UNIT_DAYS ? tally.units + tally.blank : Number.POSITIVE_INFINITY;
  if (tally.blank === 0 || couldHave < needed) return tally.eased > 0 ? 'excused' : 'missed';
  return 'unknown';
}

function dayVerdict({ ask, on }: Habit, day: string, today: string): Verdict {
  const record = on(day);
  const { status } = record.shown;
  const undecided: Verdict = day === today ? 'open' : 'unknown';
  if (ask.kind !== 'ceiling') {
    if (status === 'confirmed') return 'met';
    if (status === 'missed' || status === 'excused') return status;
    return undecided;
  }
  return keptOn(ask, record) ?? (!record.asked || record.eased ? 'excused' : undecided);
}

/**
 * Whether one day kept to a daily ceiling, or null when that is not known.
 *
 * Over it is known from what was recorded. Under it is known only from an
 * express "none", or from the day's whole figure: an occurrence within the
 * allowance is something that happened, and not the end of the day.
 */
export function keptOn(ask: Extract<Ask, { kind: 'ceiling' }>, record: DayRecord): 'met' | 'missed' | null {
  if (!record.asked || record.eased) return null;
  if (unitsOn(ask, record) > ask.max) return 'missed';
  const isNone = record.shown.status === 'missed';
  return isNone || (isQuantity(ask.unit) && record.whole) ? 'met' : null;
}

// ============================================================================
// Runs
// ============================================================================

export type Run = Period & {
  length: number;
  /** What came right after it, or null while nothing has: it reaches the present. */
  endedBy: 'unknown' | 'missed' | null;
  /** An explicit miss lies somewhere between this one and the next. */
  broken: boolean;
};

const RUNS = new WeakMap<Habit, readonly Run[]>();

/** Every run there has been, oldest first. */
export function runsOf(habit: Habit, book: HabitBook): readonly Run[] {
  const known = RUNS.get(habit);
  if (known !== undefined) return known;
  const runs = findRuns(habit, book);
  RUNS.set(habit, runs);
  return runs;
}

function findRuns(habit: Habit, { today, weekStart }: HabitBook): Run[] {
  const runs: Run[] = [];
  const [first] = habit.spoken;
  if (first === undefined) return runs;
  const per = runUnit(habit.ask);

  let open: Run | null = null;
  for (let at = periodOf(per, first, weekStart); at.from <= today; at = periodOf(per, addDays(at.to, 1), weekStart)) {
    const verdict = verdictOn(habit, at, today);
    switch (verdict) {
      case 'met':
        if (open === null) {
          open = { ...at, length: 0, endedBy: null, broken: false };
          runs.push(open);
        }
        open.to = at.to < today ? at.to : today;
        open.length += 1;
        break;
      case 'unknown':
      case 'missed': {
        if (open !== null) open.endedBy = verdict;
        open = null;
        const last = runs.at(-1);
        if (verdict === 'missed' && last !== undefined) last.broken = true;
        break;
      }
      case 'excused':
      case 'open':
        break;
    }
  }
  return runs;
}

/**
 * The run that reaches the present, and the one behind it where only a gap
 * nobody spoke for stands between them, or where there is none now.
 */
export function streakOf(habit: Habit, book: HabitBook): Streak {
  const runs = runsOf(habit, book);
  const newest = runs.at(-1);
  const current = newest !== undefined && newest.endedBy === null ? newest : undefined;
  const behind = current === undefined ? newest : runs.at(-2);
  const shows = behind !== undefined && (current === undefined || !behind.broken);
  return {
    unit: runUnit(habit.ask),
    current: current?.length ?? 0,
    ...(current === undefined ? {} : { currentFrom: current.from, currentTo: current.to }),
    ...(shows ? { last: { length: behind.length, from: behind.from, to: behind.to, endedBy: behind.endedBy ?? 'unknown' } } : {}),
  };
}
