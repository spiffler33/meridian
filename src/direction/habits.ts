/**
 * Habits — what a goal asks for, and what one local day answers.
 *
 * A habit is a goal that can be counted, and nothing more: there is no second
 * kind of record here. What was said about it on a day arrives as observations,
 * whatever said it, and this is where several of them become one day.
 *
 * **Who decides a day.** Everything said about a day stands until it is taken
 * back, and each can be taken back without touching another. Where they
 * disagree:
 *
 *  1. the owner's own word — a tap, a note, a tick in the old checklist —
 *     outranks a connected source, whenever it was said;
 *  2. among the owner's, the last one said decides. "I didn't go" at noon after
 *     a tap at nine is not done; "went after all" at seven is done again;
 *  3. what is then counted is what was said since the last word to the
 *     contrary, because that word settled everything before it.
 *
 * So taking back the word that decided gives the day to the one before it. It
 * is never left at nothing while something still stands.
 *
 * **Once for one thing.** A tap and a report of the same day are one day. Two
 * accounts of one event are one occurrence, by the event they both name.
 * Occurrences are only ever added up where a source gave a number of them.
 *
 * **Amounts are compared in the goal's own unit and no other.** There are no
 * conversions. A figure somebody guessed is shown and decides nothing: neither
 * that a day reached what was asked, nor that it fell short.
 */

import { compareCodeUnits } from '../lib/order';
import { openContextLastDay } from './contexts';
import { sourceLabel } from './habitText';
import { DEFAULT_SOURCES, UNIT_DAYS, UNIT_TIMES, isQuantity } from './habitTypes';
import type {
  DayStatus,
  HabitDay,
  HabitFields,
  HabitKind,
  HabitSourceNote,
  HabitSources,
  Observation,
  Per,
  Unit,
} from './habitTypes';
import { PARTS, WHOLE_MORNING, WORK_MORNING_ID, coveredWords, isMorningOn, morningGoal, partsCovered } from './morning';
import { usableWeekStart } from './periods';
import {
  MINUTES_PER_DAY,
  addDays,
  daysBetween,
  instantAtMinute,
  isoWeekday,
  localDay,
  newestFirst,
  startOfDayMs,
  usableZone,
  windowOnWeekday,
} from './time';
import type { Goal, Profile, WorkMorning } from './types';

// ============================================================================
// What a goal asks for
// ============================================================================

export type DayMeasure = NonNullable<HabitFields['measure']>;

/**
 * What a goal asks, with every way there is of recording it read one way.
 *
 * `measure` is what one day has to come to before it counts at all, where the
 * goal says.
 */
export type Ask =
  | { kind: 'target'; per: Per; count: number; unit: Unit; measure: DayMeasure | null }
  | { kind: 'ceiling'; per: Per; max: number; unit: Unit; measure: DayMeasure | null; cap: number | null }
  | { kind: 'outcome' }
  | { kind: 'qualitative' };

export function askOf(goal: Goal): Ask {
  const measure = goal.measure ?? null;
  if (goal.kind === 'limit') {
    const { limit } = goal;
    if (limit !== undefined) {
      return { kind: 'ceiling', per: limit.per, max: limit.max, unit: limit.unit ?? UNIT_TIMES, measure, cap: limit.cap ?? null };
    }
    // "Under forty pages", with no period named, is about a day.
    if (measure?.atMost === undefined) return { kind: 'qualitative' };
    return { kind: 'ceiling', per: 'day', max: measure.atMost, unit: measure.unit, measure: null, cap: null };
  }

  const { cadence } = goal;
  if (cadence !== undefined && cadence.count > 0) {
    const unit = cadence.unit ?? UNIT_TIMES;
    // "Thirty minutes a day" is one day that comes to thirty minutes.
    if (cadence.per === 'day' && isQuantity(unit)) return dayTarget(measure ?? { unit, atLeast: cadence.count });
    // There is only one day in a day.
    if (cadence.per === 'day' && unit === UNIT_DAYS) return dayTarget(measure);
    return { kind: 'target', per: cadence.per, count: cadence.count, unit, measure };
  }
  if (measure !== null) return dayTarget(measure);
  // An outcome is one the owner called an outcome. Being something that can be
  // ticked makes nothing one: a walk noted once would otherwise be a walk
  // finished with, and hold its light up for good.
  if (goal.outcome === true) return { kind: 'outcome' };
  // "On weekdays" says what enough is: each of them.
  return goal.days !== undefined && goal.days.length > 0 ? dayTarget(null) : { kind: 'qualitative' };
}

function dayTarget(measure: DayMeasure | null): Ask {
  return { kind: 'target', per: 'day', count: 1, unit: UNIT_DAYS, measure };
}

/** How a goal is counted. */
export function habitKind(goal: Goal): HabitKind {
  return askOf(goal).kind;
}

/** What a row calls it: its short name, else the owner's sentence. */
export function habitTitle(goal: Goal): string {
  const name = goal.name?.trim() ?? '';
  return name.length > 0 ? name : goal.text.trim();
}

/** The unit a day's amount is given in for this goal, or null when all that matters is whether it happened. */
export function habitUnit(goal: Goal): Unit | null {
  return [goal.measure?.unit, goal.cadence?.unit, goal.limit?.unit].find(isQuantity) ?? null;
}

/**
 * Whether a goal is a habit at all. The one definition, and the rest of the app
 * is derived from it: what a sheet lists, what has a circle, what a note can be
 * read for, what anything may be recorded about.
 *
 * It is one when there is something to judge a day by — a cadence, a measure, a
 * limit, the weekdays it is asked on, or the owner calling it an outcome — or
 * when the owner has said how it is fed, which is how something with no number
 * comes to have a circle. Anything else is their sentence, and stays one.
 */
export function isHabit(goal: Goal): boolean {
  return askOf(goal).kind !== 'qualitative' || (goal.sources !== undefined && allowsAny(goal.sources));
}

function allowsAny({ manual, pulse }: HabitSources): boolean {
  return manual || pulse !== 'off';
}

const FED_BY_NOTHING: HabitSources = { manual: false, pulse: 'off' };

/** How a goal is fed: as it says, else the usual way. Nothing feeds a sentence. */
export function sourcesOf(goal: Goal): HabitSources {
  return isHabit(goal) ? (goal.sources ?? DEFAULT_SOURCES) : FED_BY_NOTHING;
}

/** Whether what a note says may do anything for this goal. */
export function hearsNotes(goal: Goal): boolean {
  return sourcesOf(goal).pulse !== 'off';
}

/**
 * Whether a goal is from before goals could be habits: it carries nothing that
 * only a habit has. What that changes is in `goals.ts`, and it is one thing:
 * what counted toward it before still may, until something is said about it.
 */
export function isOlder(goal: Goal): boolean {
  const { name, aliases, importance, days, measure, outcome, sources, startDay, cadence, limit } = goal;
  const added = [name, aliases, importance, days, measure, outcome, sources, startDay, cadence?.unit, limit?.unit, limit?.cap];
  return added.every(part => part === undefined) && cadence?.per !== 'month' && limit?.per !== 'month';
}

// ============================================================================
// When it asks
// ============================================================================

/**
 * Whether a goal is asked on a local day at all, by its own schedule.
 *
 * Not before the day it starts, and only on its weekdays: the ones it names,
 * and the ones its hours name where it has hours of its own. Any other day is a
 * day off, and no context had to say so.
 */
export function askedOn(goal: Goal, day: string): boolean {
  if (goal.startDay !== undefined && day < goal.startDay) return false;
  const weekday = isoWeekday(day);
  if (goal.days !== undefined && goal.days.length > 0 && !goal.days.includes(weekday)) return false;
  return goal.window === undefined || windowOnWeekday(goal.window, weekday);
}

/** The ISO weekdays a goal is asked on, Monday first. */
export function askedWeekdays({ days = [], window }: Pick<Goal, 'days' | 'window'>): number[] {
  return [1, 2, 3, 4, 5, 6, 7].filter(
    weekday => (days.length === 0 || days.includes(weekday)) && (window === undefined || windowOnWeekday(window, weekday))
  );
}

/**
 * The days on which the owner has suspended what a goal asks.
 *
 * Only an `ease` does that, only where it names the goal's own area (or the
 * whole day), and only on a day whose whole asking it covers: the goal's own
 * hours where it has some, and all of the day where it has none. A morning set
 * aside does not excuse something that could be done that evening. Protecting
 * one area, or leaning toward it, excuses nothing in another.
 *
 * A context the owner ended did cover the days before it was ended, so those
 * stay excused, and one that fades stops excusing when it does.
 */
export function easedDays(goal: Goal, profile: Profile, zone: string): (day: string) => boolean {
  const from = goal.window?.startMin ?? 0;
  const until = goal.window?.endMin ?? MINUTES_PER_DAY;
  const eases = profile.contexts.flatMap(context => {
    const { effect, areas, window, startMs, endMs, endedAtMs } = context;
    if (effect !== 'ease' || (areas.length > 0 && !areas.includes(goal.area))) return [];
    if (window !== undefined && !(window.startMin <= from && window.endMin >= until)) return [];
    const fades = openContextLastDay(context, profile.preferences, zone);
    const ends = Math.min(
      endMs ?? Number.POSITIVE_INFINITY,
      endedAtMs ?? Number.POSITIVE_INFINITY,
      fades === null ? Number.POSITIVE_INFINITY : startOfDayMs(addDays(fades, 1), zone)
    );
    if (!(startMs < ends)) return [];
    const lastDay = Number.isFinite(ends) ? localDay(ends - 1, zone) : null;
    return [{ startMs, ends, window, firstDay: localDay(startMs, zone), lastDay }];
  });
  if (eases.length === 0) return () => false;

  return day =>
    eases.some(ease => {
      if (day < ease.firstDay || (ease.lastDay !== null && day > ease.lastDay)) return false;
      if (ease.window !== undefined && !windowOnWeekday(ease.window, isoWeekday(day))) return false;
      return ease.startMs <= instantAtMinute(day, from, zone) && instantAtMinute(day, until, zone) <= ease.ends;
    });
}

// ============================================================================
// Everything said, a day at a time
// ============================================================================

/** A day as it is shown, and what the counting needs to know besides. */
export type DayRecord = {
  shown: HabitDay;
  /** The goal's own schedule asks for it. */
  asked: boolean;
  /** The owner has suspended it that day. */
  eased: boolean;
  /** What the day came to in the goal's own unit, leaving out what somebody guessed. */
  firm: number;
  /** Whether that is known to be the whole of the day's. */
  whole: boolean;
};

/** One goal and everything said about it, read a day at a time and each day once. */
export type Habit = {
  goal: Goal;
  ask: Ask;
  title: string;
  /** Set on the one that is the work morning and not a goal. */
  lens?: WorkMorning;
  /** The local days something was said about, oldest first, none of them ahead. */
  spoken: readonly string[];
  on: (day: string) => DayRecord;
};

export type HabitBook = {
  today: string;
  zone: string;
  weekStart: number;
  /** The work morning where there is one, then the profile's goals in their order, the sentences among them. */
  habits: readonly Habit[];
  of: (goalId: string) => Habit | undefined;
};

export type HabitInput = { nowMs: number; profile: Profile; observations?: readonly Observation[] };

/**
 * The last book made for a profile. Each surface asks for the same one within
 * a moment of the others, and it stays the same book for as long as the
 * profile, the observations and the day do.
 */
const BOOKS = new WeakMap<Profile, { observations: HabitInput['observations']; book: HabitBook }>();

/** Everything said about every goal, ready to be asked about any day. */
export function readHabits({ nowMs, profile, observations }: HabitInput): HabitBook {
  const zone = usableZone(profile.preferences.timeZone);
  const today = localDay(nowMs, zone);
  const known = BOOKS.get(profile);
  if (known !== undefined && known.observations === observations && known.book.today === today) return known.book;

  const about = new Map<string, Observation[]>();
  for (const observation of observations ?? []) {
    // A day that is not one belongs in no month and no run.
    if (!Number.isFinite(daysBetween(observation.day, today))) continue;
    const said = about.get(observation.goalId);
    if (said === undefined) about.set(observation.goalId, [observation]);
    else said.push(observation);
  }
  const { workMorning } = profile.preferences;
  const lens = isMorningOn(workMorning) ? workMorning : undefined;
  const habits = [
    ...(lens === undefined ? [] : [readHabit(morningGoal(lens), about.get(WORK_MORNING_ID) ?? [], profile, zone, today, lens)]),
    ...profile.goals
      .filter(goal => goal.id !== WORK_MORNING_ID)
      .map(goal => readHabit(goal, about.get(goal.id) ?? [], profile, zone, today)),
  ];
  const byId = new Map(habits.map(habit => [habit.goal.id, habit]));
  const book: HabitBook = {
    today,
    zone,
    weekStart: usableWeekStart(profile.preferences.weekStart),
    habits,
    of: goalId => byId.get(goalId),
  };
  BOOKS.set(profile, { observations, book });
  return book;
}

function readHabit(
  goal: Goal,
  observations: readonly Observation[],
  profile: Profile,
  zone: string,
  today: string,
  lens?: WorkMorning
): Habit {
  const ask = askOf(goal);
  const byDay = new Map<string, Observation[]>();
  for (const observation of distinct(observations)) {
    const said = byDay.get(observation.day);
    if (said === undefined) byDay.set(observation.day, [observation]);
    else said.push(observation);
  }

  const isEased = easedDays(goal, profile, zone);
  const records = new Map<string, DayRecord>();
  return {
    goal,
    ask,
    title: habitTitle(goal),
    ...(lens === undefined ? {} : { lens }),
    spoken: [...byDay.keys()].filter(day => day <= today).sort(compareCodeUnits),
    on: day => {
      const known = records.get(day);
      if (known !== undefined) return known;
      const at = { day, today, zone, asked: askedOn(goal, day), eased: isEased(day) };
      const said = byDay.get(day) ?? [];
      const record = lens === undefined ? readDay(goal, ask, said, at) : readMorning(lens, said, at);
      records.set(day, record);
      return record;
    },
  };
}

/** One of each assertion, newest first. The same id twice is one assertion, and the later telling of it stands. */
function distinct(observations: readonly Observation[]): Observation[] {
  const byId = new Map<string, Observation>();
  for (const observation of observations) {
    const held = byId.get(observation.id);
    if (held === undefined || compareAssertions(observation, held) < 0) byId.set(observation.id, observation);
  }
  return [...byId.values()].sort(compareAssertions);
}

/** What separates two words said at one instant: the owner's hand first, and then the calmer word. */
const SOURCE_RANK: Readonly<Record<Observation['source'], number>> = { manual: 0, pulse: 1, legacy: 2, connected: 3 };
const STATE_RANK: Readonly<Record<Observation['state'], number>> = { done: 0, excused: 1, missed: 2 };

/** Newest first, in an order every device agrees on. */
function compareAssertions(a: Observation, b: Observation): number {
  return (
    newestFirst(a.assertedAtMs, b.assertedAtMs) ||
    SOURCE_RANK[a.source] - SOURCE_RANK[b.source] ||
    STATE_RANK[a.state] - STATE_RANK[b.state] ||
    compareCodeUnits(a.id, b.id) ||
    // Two tellings of one assertion at one instant: their own content settles
    // it, so that which was listed first never does.
    compareCodeUnits(JSON.stringify(a), JSON.stringify(b))
  );
}

// ============================================================================
// One goal, one day
// ============================================================================

type OnThatDay = { day: string; today: string; zone: string; asked: boolean; eased: boolean };

/** The one status of one local day, by the rules at the top of this file. `said` is newest first. */
function readDay(goal: Goal, ask: Ask, said: readonly Observation[], at: OnThatDay): DayRecord {
  const { day, today, zone, asked, eased } = at;
  const unit = habitUnit(goal);
  let amount: DayAmount | null = null;

  const be = (status: DayStatus, behind: readonly Observation[] = [], more: Partial<HabitDay> = {}): DayRecord => ({
    shown: {
      day,
      status,
      times: 0,
      ...(amount === null || unit === null ? {} : { amount: { value: amount.value, unit, quality: amount.quality } }),
      sources: behind.map(one => noteOf(one, zone, ask.kind === 'ceiling')),
      checkedByHand: behind.some(one => one.source === 'manual' && (one.state === 'done' || ask.kind === 'ceiling')),
      ...more,
    },
    asked,
    eased,
    firm: amount?.firm ?? 0,
    whole: amount?.whole ?? false,
  });

  // Nothing has happened on a day that has not come, whatever is filed under
  // it. It is read when it comes.
  if (day > today) return be('future');
  const off = !asked || eased;
  if (said.length === 0) return be(off ? 'excused' : 'unknown');

  const { word, behind } = lastWord(said);
  // Nobody falls short of what was not asked. A ceiling's "none" is no falling
  // short, and is worth keeping on any day.
  const short: DayStatus = off && ask.kind !== 'ceiling' ? 'excused' : 'missed';
  if (word === 'excused') return be('excused', behind);
  if (word === 'missed') return be(short, behind);

  const groups = occurrences(behind);
  amount = unit === null ? null : amountOn(groups, unit);
  const counted = timesIn(groups);
  const done = () => be('confirmed', behind, { times: Math.max(1, counted) });
  // Checked, or reported with no figure: the owner's word that it was done.
  // One with a figure in some other unit says that something happened and not
  // how it compares, and is neither this nor an amount.
  const plain = unit === null ? behind : behind.filter(one => one.amount === undefined);

  const measure = ask.kind === 'target' || ask.kind === 'ceiling' ? ask.measure : null;
  if (measure !== null) {
    const answer = amount === null ? 'open' : judge(measure, amount);
    if (answer === 'reaches') return done();
    if (answer === 'short') {
      const figures = behind.filter(one => one.amount?.unit === unit);
      // A circle checked after the figure was given is the owner saying it will do.
      if (plain.length > 0 && compareAssertions(plain[0], figures[0]) < 0) return done();
      return be(short, figures);
    }
    if (plain.length > 0) return done();
    if (amount === null) return be('unknown', behind);
    const of = measure.atLeast === undefined ? {} : { of: measure.atLeast };
    return be('unknown', behind, { partial: { have: amount.value, ...of, unit: measure.unit } });
  }

  // Two walks asked for and one reported. Nobody said the other was not taken.
  const several = ask.kind === 'target' && ask.per === 'day' && ask.unit === UNIT_TIMES ? ask.count : 1;
  if (counted < several && !plain.some(one => one.times === undefined)) {
    return be('unknown', behind, { partial: { have: counted, of: several, unit: UNIT_TIMES } });
  }
  // A ceiling's "none", given as a figure.
  if (ask.kind === 'ceiling' && amount !== null && amount.whole && amount.value === 0) return be('missed', behind);
  return done();
}

/** One morning, from the reports of it. A second one of the same thing adds nothing. */
function readMorning(lens: WorkMorning, said: readonly Observation[], { day, today, zone, asked, eased }: OnThatDay): DayRecord {
  const { have, of, isWhole } = partsCovered(lens, said.map(one => one.part));
  const behind = said.filter(one => one.part === WHOLE_MORNING || lens.parts.some(part => part.id === one.part));
  const off = !asked || eased;
  const status: DayStatus = day > today ? 'future' : isWhole ? 'confirmed' : off ? 'excused' : 'unknown';
  const shown: HabitDay = {
    day,
    status,
    times: status === 'confirmed' ? 1 : 0,
    ...(status === 'unknown' && have > 0 ? { partial: { have, of, unit: PARTS } } : {}),
    sources:
      status === 'future'
        ? []
        : behind.map(one => ({
            ...noteOf(one, zone, false),
            ...(one.source === 'manual' ? { label: coveredWords(lens, one.part) } : {}),
          })),
    checkedByHand: status !== 'future' && behind.some(one => one.source === 'manual' && one.part === WHOLE_MORNING),
  };
  return { shown, asked, eased, firm: 0, whole: false };
}

/** The word that decides a day, and everything that says the same and was not overruled. */
function lastWord(said: readonly Observation[]): { word: Observation['state']; behind: Observation[] } {
  const owners = said.filter(one => one.source !== 'connected');
  const deciding = owners.length > 0 ? owners : said;
  const word = deciding[0].state;
  const contrary = deciding.find(one => one.state !== word);
  return {
    word,
    // What a connected source measured agrees or it does not. The owner having
    // said otherwise in between, and thought better of it, takes nothing away.
    behind: said.filter(
      one =>
        one.state === word &&
        (one.source === 'connected' || contrary === undefined || compareAssertions(one, contrary) < 0)
    ),
  };
}

/** Groups what describes one occurrence, by explicit link only: the event both name, or one naming the other. */
function occurrences(said: readonly Observation[]): Observation[][] {
  let groups: { names: Set<string>; members: Observation[] }[] = [];
  for (const one of said) {
    const names = [one.id, one.sourceRef, one.sameAs].filter(name => name !== undefined);
    const joined = groups.filter(group => names.some(name => group.names.has(name)));
    const rest = groups.filter(group => !joined.includes(group));
    groups = [
      ...rest,
      {
        names: new Set([...joined.flatMap(group => [...group.names]), ...names]),
        members: [...joined.flatMap(group => group.members), one],
      },
    ];
  }
  return groups.map(group => group.members);
}

/**
 * How many occurrences the sources of a day give a number for. One that speaks
 * for the day gives none: it is one of them, and never one more.
 */
function timesIn(groups: readonly Observation[][]): number {
  return groups.reduce((sum, group) => sum + Math.max(...group.map(one => one.times ?? 0)), 0);
}

function noteOf(observation: Observation, zone: string, isCeiling: boolean): HabitSourceNote {
  const { source, id, sourceRef, wording, assertedAtMs } = observation;
  return {
    source,
    observationId: id,
    ...(sourceRef === undefined ? {} : { sourceRef }),
    label: sourceLabel(observation, zone, isCeiling),
    ...(wording === undefined ? {} : { wording }),
    atMs: assertedAtMs,
  };
}

// ============================================================================
// Amounts
// ============================================================================

/** One figure, and whether it speaks for the whole of its day. */
type Figure = { value: number; quality: NonNullable<Observation['amount']>['quality']; whole: boolean; atMs: number };
type DayAmount = { value: number; quality: Figure['quality']; firm: number; whole: boolean };

/** The best-known figure for one occurrence first: put right, then stated, then guessed. */
const QUALITY_RANK: Readonly<Record<Figure['quality'], number>> = { corrected: 0, stated: 1, estimated: 2 };

/**
 * A figure in the unit asked about. One given as the day's total is the whole
 * of it, and so is one the owner put right without saying which part it was.
 */
function figureOf({ amount, sameAs, assertedAtMs }: Observation, unit: Unit): Figure[] {
  if (amount?.unit !== unit) return [];
  const whole = amount.total === true || (amount.quality === 'corrected' && sameAs === undefined);
  return [{ value: amount.value, quality: amount.quality, whole, atMs: assertedAtMs }];
}

/**
 * What a day came to in one unit, or null when nothing gave a figure in it.
 *
 * Parts are added up. A figure for the whole day already holds every part said
 * before it, and what is said after it comes on top: the way the food ledger
 * reads a correction.
 */
function amountOn(groups: readonly Observation[][], unit: Unit): DayAmount | null {
  const figures = groups
    .flatMap(group =>
      group
        .flatMap(one => figureOf(one, unit))
        .sort((a, b) => QUALITY_RANK[a.quality] - QUALITY_RANK[b.quality] || newestFirst(a.atMs, b.atMs))
        .slice(0, 1)
    )
    .sort((a, b) => newestFirst(b.atMs, a.atMs) || a.value - b.value);
  if (figures.length === 0) return null;

  const isFirm = (figure: Figure) => figure.quality !== 'estimated';
  const sum = (some: readonly Figure[]) => some.reduce((value, figure) => value + figure.value, 0);
  const at = figures.map(figure => figure.whole).lastIndexOf(true);
  const shown = at === -1 ? figures : figures.slice(at);
  const whole = at !== -1 && isFirm(figures[at]);
  return {
    value: sum(shown),
    quality: shown.every(isFirm) ? (shown.some(figure => figure.quality === 'corrected') ? 'corrected' : 'stated') : 'estimated',
    // A guess at the whole day takes nothing from the parts that were really given.
    firm: sum((whole ? shown : figures).filter(isFirm)),
    whole,
  };
}

/**
 * Whether a day's amount answers what was asked of it.
 *
 * Going over a most is known from a part of the day, and staying under it only
 * from the whole. Reaching a least is known from a part, and falling short of
 * it only from the whole.
 */
function judge({ atLeast, atMost }: DayMeasure, { firm, whole }: DayAmount): 'reaches' | 'short' | 'open' {
  if (atMost !== undefined && firm > atMost) return 'short';
  if (atLeast !== undefined && firm < atLeast) return whole ? 'short' : 'open';
  return atMost === undefined || whole ? 'reaches' : 'open';
}
