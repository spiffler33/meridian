/**
 * How each light stands, worked out from its own goals and nothing else.
 *
 *     brightness = 0.30 + 0.70 × the weighted mean of what its goals come to
 *
 * with the neutral 0.65 where nothing in the area is weighed. These numbers are
 * for drawing with. They are never shown, never stored, and never put beside
 * another area's: there is no way in this file to compare two lights, and the
 * direction (`select.ts`) never reads it.
 *
 * ## What one goal comes to
 *
 * A number from 0 to 1, and 0.5 while nothing is known. It is walked forward a
 * day at a time, and only what was said about a day can move it:
 *
 *  - **daily** — of the last few days it was asked for that somebody spoke of,
 *    how many were done. A day nobody spoke of is not among them, on either
 *    side: it is not a miss, and it is not a day it was done;
 *  - **so many a week or a month** — what the last seven days, or the rolling
 *    month, hold, over what was asked. Enough is 1 and more than enough is 1.
 *    The days that say nothing might have held the rest, so this moves a goal up
 *    as soon as it is the better news, and down only when even they could not
 *    have made it up;
 *  - **a daily ceiling** — the same as daily, over the days known to have kept
 *    to it or gone over;
 *  - **a weekly or monthly ceiling** — the real period. Gone over is 0 until it
 *    ends. Kept so far is 1, and takes an express "none" with every day before
 *    it accounted for. Using some of what is allowed moves nothing;
 *  - **an outcome** — done is done, and nothing further is due on it.
 *
 * Three promises follow, and the tests hold each of them for records made at
 * random: another check never lowers a light, another "no" never raises one,
 * and silence only ever brings one back toward the middle. The first two have
 * one known exception, met about once in a thousand random records and a few
 * hundredths wide: a goal fading from a height can pass just under where the
 * same goal would stand had it only lately climbed part of the way.
 *
 * ## Silence
 *
 * Nobody writing anything down says nothing about what was done. So once another
 * report was due and did not come, what was last known is kept for three of the
 * days the goal is asked on, and by the fourteenth it is back at neutral. It is
 * not due while the days in view still hold what the goal stands at, which is
 * what keeps a monthly habit from fading before its month is out. A suspended
 * day is not a day here at all. Its clock is stopped.
 *
 * All of that is display. It writes nothing, confirms nothing and adds nothing
 * to a run.
 */

import { compareCodeUnits } from '../lib/order';
import { LIGHT_BANDS } from '../now/viewModel';
import { inForce } from './goals';
import {
  BRIGHTNESS_FLOOR,
  BRIGHTNESS_NEUTRAL,
  CARRY_DAYS,
  CONTRIBUTION_NEUTRAL,
  DEFAULT_IMPORTANCE,
  IMPORTANCE_WEIGHT,
  NEUTRAL_BY_DAY,
  isQuantity,
} from './habitTypes';
import type { Contribution, LightLevel } from './habitTypes';
import type { Ask, DayRecord, Habit, HabitBook } from './habits';
import { lightOf } from './lights';
import { WEEK_DAYS, observedIn } from './moment';
import type { Moment } from './moment';
import { addMonths, eachDay, monthOf, periodOf, rollingMonthDays } from './periods';
import { isAccounted, keptOn, neededIn, tallyOf, unitsOn } from './runs';
import { addDays } from './time';
import { AREAS } from './types';
import type { Area, Goal, LightState, Preferences } from './types';

/** How many of the days a daily habit was asked for and spoken of are looked at, and how far back for them. */
const RECENT_DAYS = 7;
const RECENT_WITHIN = NEUTRAL_BY_DAY;
/** The longest a rolling month can be. */
const LONGEST_MONTH = 31;
/** Nothing further back than this can still be felt: a habit asked once a week has had fifty chances since. */
const FURTHEST_BACK_DAYS = 366;
/** Far enough back to find the last seven days of a habit that is asked once a week. */
const ENGAGED_WITHIN_DAYS = 8 * WEEK_DAYS;
/** Closer to neutral than this is neutral. */
const NEGLIGIBLE = 1e-9;

// ============================================================================
// Five lights
// ============================================================================

export function levelsOf(moment: Moment): Record<Area, LightLevel> {
  const levels = AREAS.map(area => [area, levelOf(moment, area)] as const);
  return Object.fromEntries(levels) as Record<Area, LightLevel>;
}

export function levelOf(moment: Moment, area: Area): LightLevel {
  const { habits, preferences } = moment;
  // By id, so that the order a profile happens to keep its goals in can never
  // reach the sum, not even in its last digit.
  const weighed = habits.habits
    .filter(habit => isWeighed(habit, area, habits.today))
    .sort((a, b) => compareCodeUnits(a.goal.id, b.goal.id));
  const contributions = weighed
    .map((habit): Contribution => ({ goalId: habit.goal.id, weight: weightOf(habit.goal, preferences), ...standingOf(habit, habits) }))
    .filter(({ weight }) => weight > 0);
  const caps = weighed.flatMap(habit => capNow(habit, habits));
  return {
    brightness: brightnessOf(contributions, caps),
    height: heightOf(moment, area, weighed),
    weighted: contributions.length > 0,
    contributions,
  };
}

/**
 * A goal that is asked now and says what enough would be. One that does not is
 * the owner's own sentence, or something counted only when it happens: there is
 * nothing to hold it against, so it is never weighed.
 */
function isWeighed({ goal, ask }: Habit, area: Area, today: string): boolean {
  if (goal.area !== area || ask.kind === 'qualitative' || !inForce(goal, today)) return false;
  return goal.startDay === undefined || goal.startDay <= today;
}

/** What a goal counts for beside the others in its own area. */
function weightOf({ importance = DEFAULT_IMPORTANCE }: Goal, { weights }: Preferences): number {
  const weight = weights?.[importance] ?? IMPORTANCE_WEIGHT[importance];
  return Number.isFinite(weight) ? Math.max(0, weight) : IMPORTANCE_WEIGHT[importance];
}

/**
 * The formula at the top of this file. Safe for anything it is handed: nothing
 * weighed is neutral, and no cap can take a light below its floor.
 */
export function brightnessOf(contributions: readonly Pick<Contribution, 'weight' | 'value'>[], caps: readonly number[] = []): number {
  const known = contributions.filter(({ weight, value }) => Number.isFinite(weight) && weight > 0 && Number.isFinite(value));
  const whole = known.reduce((sum, { weight }) => sum + weight, 0);
  const mean = known.reduce((sum, { weight, value }) => sum + weight * between(0, value, 1), 0) / whole;
  // The same formula, measured from the middle, so that neutral comes out as
  // exactly what an area with nothing to weigh is given.
  const lit = whole > 0 ? BRIGHTNESS_NEUTRAL + (1 - BRIGHTNESS_FLOOR) * (mean - CONTRIBUTION_NEUTRAL) : BRIGHTNESS_NEUTRAL;
  return between(BRIGHTNESS_FLOOR, Math.min(lit, ...caps.filter(Number.isFinite)), 1);
}

function between(least: number, value: number, most: number): number {
  return Math.min(Math.max(value, least), most);
}

/** The cap a broken ceiling puts on its own light, where the owner set one, for as long as the period it was broken in lasts. */
function capNow(habit: Habit, { today, weekStart }: HabitBook): number[] {
  const { ask } = habit;
  if (ask.kind !== 'ceiling' || ask.cap === null) return [];
  const { from } = periodOf(ask.per, today, weekStart);
  return tallyOf(habit, { from, to: today }, today).units > ask.max ? [ask.cap] : [];
}

// ============================================================================
// Where one goal stands
// ============================================================================

/** What a goal comes to, and how many of its days have gone by since that was last known. */
type Standing = { value: number; quiet: number };

/** The least and the most that what is known on a day allows. Silence allows anything. */
type Bounds = { least: number; most: number };
const ANYTHING: Bounds = { least: 0, most: 1 };

const UNKNOWN: Standing = { value: CONTRIBUTION_NEUTRAL, quiet: 0 };

/** What is left of a standing after the silence that followed it. */
function faded({ value, quiet }: Standing): number {
  return CONTRIBUTION_NEUTRAL + (value - CONTRIBUTION_NEUTRAL) * keptAfter(quiet);
}

function keptAfter(quiet: number): number {
  return between(0, (NEUTRAL_BY_DAY - quiet) / (NEUTRAL_BY_DAY - CARRY_DAYS), 1);
}

/**
 * A standing, moved no further than what is known calls for.
 *
 * News that takes a goal away from the middle starts its clock again. News that
 * only brings it nearer does not: a second session this week is no reason to go
 * on showing last month's three for longer, and a clock started again there
 * would hold down a goal that silence alone would by now have let go.
 */
function moved(standing: Standing, { least, most }: Bounds): Standing {
  const at = faded(standing);
  const to = Math.max(Math.min(at, most), least);
  if (to === at) return standing;
  const was = at - CONTRIBUTION_NEUTRAL;
  const is = to - CONTRIBUTION_NEUTRAL;
  const nearer = was * is >= 0 && Math.abs(is) < Math.abs(was);
  return nearer ? { value: CONTRIBUTION_NEUTRAL + is / keptAfter(standing.quiet), quiet: standing.quiet } : { value: to, quiet: 0 };
}

/** Whether what is known still holds a goal where it stands, so that nothing more was due. */
function isHeld(standing: Standing, { least, most }: Bounds): boolean {
  const at = faded(standing);
  if (Math.abs(at - CONTRIBUTION_NEUTRAL) < NEGLIGIBLE) return true;
  return at > CONTRIBUTION_NEUTRAL ? least >= at - NEGLIGIBLE : most <= at + NEGLIGIBLE;
}

/** What one goal comes to today, and what that rests on. */
export function standingOf(habit: Habit, book: HabitBook): Pick<Contribution, 'value' | 'basis'> {
  const { today } = book;
  const [first] = habit.spoken;
  if (first === undefined) return { value: CONTRIBUTION_NEUTRAL, basis: 'neutral' };

  const furthest = addDays(today, -FURTHEST_BACK_DAYS);
  const from = openingDay(habit, first > furthest ? first : furthest, book);
  const days = eachDay({ from, to: today })
    .map(day => habit.on(day))
    // Suspended, the clock is stopped. Something done all the same is still done.
    .filter(record => !record.eased || record.shown.status === 'confirmed');
  const boundsOn = boundsFor(habit, days, book);

  let standing = UNKNOWN;
  /** Silent days since anything at all was said, whatever it did to the standing. */
  let unheard = NEUTRAL_BY_DAY;
  days.forEach((record, at) => {
    const bounds = boundsOn(at);
    standing = moved(standing, bounds);
    // Borne out again, it is as good as new: the clock runs from the last day
    // what is known still held a goal where it stands.
    if (isHeld(standing, bounds)) standing = { value: faded(standing), quiet: 0 };
    const { day, status } = record.shown;
    if (status === 'confirmed' || status === 'missed') unheard = 0;
    // A day is silent once it is over. Today may still say something.
    if (!record.asked || day >= today) return;
    if (status === 'unknown') unheard += 1;
    // A day that says the opposite of where a goal stands, and is not enough to
    // move it, is no better a reason to go on standing there than silence is.
    const isContrary =
      (status === 'missed' && standing.value > CONTRIBUTION_NEUTRAL) ||
      (status === 'confirmed' && standing.value < CONTRIBUTION_NEUTRAL);
    if (status !== 'unknown' && !isContrary) return;
    if (isDue(habit, standing) && !isHeld(standing, bounds)) standing = { ...standing, quiet: standing.quiet + 1 };
  });

  const value = between(0, faded(standing), 1);
  const isNeutral = Math.abs(value - CONTRIBUTION_NEUTRAL) < NEGLIGIBLE;
  if (isNeutral && (unheard >= NEUTRAL_BY_DAY || standing.quiet >= NEUTRAL_BY_DAY)) return { value, basis: 'neutral' };
  return { value, basis: standing.quiet === 0 ? 'observed' : standing.quiet <= CARRY_DAYS ? 'carried' : 'drifting' };
}

/** Once an outcome is reached nothing more is due on it. Everything else is asked again. */
function isDue({ ask, goal }: Habit, { value }: Standing): boolean {
  return !(ask.kind === 'outcome' && goal.days === undefined && value > CONTRIBUTION_NEUTRAL);
}

/**
 * Where to start walking: at the first thing said. Or before it, where what it
 * counts toward had already begun — the week a ceiling was running in, and the
 * days that were in view when it was said.
 */
function openingDay({ ask }: Habit, first: string, { weekStart }: HabitBook): string {
  if (ask.kind === 'ceiling') return periodOf(ask.per, first, weekStart).from;
  return ask.kind === 'target' && ask.per !== 'day' ? addDays(first, -LONGEST_MONTH) : first;
}

function boundsFor(habit: Habit, days: readonly DayRecord[], book: HabitBook): (at: number) => Bounds {
  const { ask, goal } = habit;
  switch (ask.kind) {
    case 'target':
      return ask.per === 'day' ? recentDays(days, plainVerdict) : rollingWindow(habit, days);
    case 'ceiling':
      return ask.per === 'day'
        ? recentDays(days, record => {
            const kept = keptOn(ask, record);
            return kept === null ? null : kept === 'met';
          })
        : realPeriod(ask, days, book);
    case 'outcome':
      return goal.days === undefined ? lastWordOn(days) : recentDays(days, plainVerdict);
    case 'qualitative':
      return () => ANYTHING;
  }
}

/** Done, not done, or nothing said. */
function plainVerdict({ shown }: DayRecord): boolean | null {
  return shown.status === 'confirmed' ? true : shown.status === 'missed' ? false : null;
}

function lastWordOn(days: readonly DayRecord[]): (at: number) => Bounds {
  return at => {
    const done = plainVerdict(days[at]);
    return done === null ? ANYTHING : done ? { least: 1, most: 1 } : { least: 0, most: 0 };
  };
}

/**
 * Daily: of the last few days asked for and spoken of, the share that were
 * good. A good day can only lift a goal to that, and a bad one only lower it.
 */
function recentDays(days: readonly DayRecord[], verdictOn: (record: DayRecord) => boolean | null): (at: number) => Bounds {
  const verdicts = days.map(verdictOn);
  // Counted in the days it was asked for. A day off that it was done on is one of them.
  let opportunities = 0;
  const places = days.map((record, at) => {
    if (record.asked || verdicts[at] !== null) opportunities += 1;
    return opportunities;
  });
  return at => {
    const good = verdicts[at];
    if (good === null) return ANYTHING;
    const recent: boolean[] = [];
    for (let back = at; back >= 0 && recent.length < RECENT_DAYS && places[at] - places[back] < RECENT_WITHIN; back -= 1) {
      const verdict = verdicts[back];
      if (verdict !== null) recent.push(verdict);
    }
    const share = recent.filter(Boolean).length / recent.length;
    return good ? { least: share, most: 1 } : { least: 0, most: share };
  };
}

/**
 * So many a week or a month, over the days behind today: seven of them, or a
 * rolling calendar month. A suspended day takes up none of the window.
 *
 * At least what was recorded, and at most that and everything the silent days
 * could still have held.
 */
function rollingWindow(habit: Habit, days: readonly DayRecord[]): (at: number) => Bounds {
  const { ask, goal } = habit;
  if (ask.kind !== 'target') return () => ANYTHING;
  const needed = neededIn(habit);
  const units = runningSum(days.map(record => unitsOn(ask, record)));
  // A goal begun on Tuesday has not had its week by Wednesday. The days before
  // it began could not hold anything, and are not held against it either.
  const begun = goal.startDay ?? '';
  const silent = runningSum(
    days.map(({ asked, shown }) => ((asked && shown.status === 'unknown') || (shown.day < begun && shown.status === 'excused') ? 1 : 0))
  );
  return at => {
    const length = ask.per === 'week' ? WEEK_DAYS : rollingMonthDays(days[at].shown.day);
    const held = units(at, length);
    // Further back than anybody has said anything, there is nothing but silence.
    const unspoken = silent(at, length) + Math.max(0, length - (at + 1));
    const could = isQuantity(ask.unit) ? (unspoken > 0 ? needed : 0) : unspoken;
    return { least: Math.min(1, held / needed), most: Math.min(1, (held + could) / needed) };
  };
}

/** The sum of the last so many entries up to and including one of them. */
function runningSum(entries: readonly number[]): (at: number, length: number) => number {
  const sums = [0];
  for (const entry of entries) sums.push(sums[sums.length - 1] + entry);
  return (at, length) => sums[at + 1] - sums[Math.max(0, at + 1 - length)];
}

/** A weekly or monthly ceiling, over the real period each day is in. */
function realPeriod(ask: Extract<Ask, { kind: 'ceiling' }>, days: readonly DayRecord[], { weekStart, today }: HabitBook): (at: number) => Bounds {
  let opened = '';
  let used = 0;
  let unbroken = true;
  const bounds = days.map((record): Bounds => {
    const { day, status } = record.shown;
    const { from } = periodOf(ask.per, day, weekStart);
    if (from !== opened) {
      opened = from;
      used = 0;
      unbroken = true;
    }
    if (!record.asked || record.eased) return ANYTHING;
    used += unitsOn(ask, record);
    if (used > ask.max) return { least: 0, most: 0 };
    const accounted = isAccounted(ask, record);
    if (!accounted && day < today) unbroken = false;
    const none = status === 'missed' || (accounted && isQuantity(ask.unit));
    return unbroken && none ? { least: 1, most: 1 } : ANYTHING;
  });
  return at => bounds[at];
}

// ============================================================================
// Height
// ============================================================================

/** Where the approved drawing stands a state, as a share of the way from the shortest light to the tallest. */
function bandOf(state: LightState): number {
  const { unknown, enough } = LIGHT_BANDS;
  return (LIGHT_BANDS[state] - unknown) / (enough - unknown);
}

/**
 * How tall a light stands: what has been done lately, up to enough and no
 * further.
 *
 * It starts where its state has always stood it, which is the whole answer for
 * an area with nothing that says what enough would be. Goals lift it from there
 * as they come along. What a ceiling counts never does, and neither does an
 * hour or an occurrence past enough.
 */
function heightOf(moment: Moment, area: Area, weighed: readonly Habit[]): number {
  const toward = weighed.filter(({ ask }) => ask.kind !== 'ceiling');
  const weights = toward.map(({ goal }) => weightOf(goal, moment.preferences));
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  const reached = toward.reduce((sum, habit, at) => sum + weights[at] * engagementOf(habit, moment.habits), 0);
  return between(0, Math.max(whole > 0 ? reached / whole : 0, stateHeight(moment, area)), 1);
}

function stateHeight(moment: Moment, area: Area): number {
  const { state } = lightOf(moment, area);
  // A habit said not to have been done, and what a ceiling counted, are on the
  // record and are nothing done. Alone, they raise nothing.
  const isOnlySaid = observedIn(moment, area, moment.week[0]).every(fact => fact.goalId !== undefined && !fact.activity);
  return state === 'some' && isOnlySaid ? 0 : bandOf(state);
}

/** How much of enough one goal has had lately, counting only what was recorded. */
function engagementOf(habit: Habit, { today }: HabitBook): number {
  const { ask, on, goal } = habit;
  const recent = (from: string) => eachDay({ from, to: today }).map(on);
  if (ask.kind === 'target' && ask.per !== 'day') {
    const length = ask.per === 'week' ? WEEK_DAYS : rollingMonthDays(today);
    const days = recent(addDays(today, 1 - length));
    return Math.min(1, days.reduce((sum, record) => sum + unitsOn(ask, record), 0) / neededIn(habit));
  }
  if (ask.kind === 'outcome' && goal.days === undefined) {
    return recent(`${addMonths(monthOf(today), -1)}-01`).some(({ shown }) => shown.status === 'confirmed') ? 1 : 0;
  }
  // The last seven days it was asked for, and today once something is said of it.
  const last = recent(addDays(today, -ENGAGED_WITHIN_DAYS))
    .filter(({ asked, eased, shown }) => {
      if (shown.status === 'confirmed') return true;
      return asked && !eased && (shown.day < today || shown.status !== 'unknown');
    })
    .slice(-RECENT_DAYS);
  return last.length === 0 ? 0 : last.filter(({ shown }) => shown.status === 'confirmed').length / last.length;
}
