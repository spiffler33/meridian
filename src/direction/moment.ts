/**
 * A moment: everything the direction, the lights and the explanations read,
 * worked out once from the input and the one instant it carries.
 *
 * Nothing here decides anything. It resolves the local day, the days behind
 * it, what is known, what is fixed ahead and which influences are in force, so
 * that every later step asks the same questions of the same answers.
 */

import { activeContexts } from './contexts';
import type { ActiveContext } from './contexts';
import { readHabits } from './habits';
import type { Habit, HabitBook } from './habits';
import { readHorizon } from './horizon';
import type { Horizon } from './horizon';
import { compareNewestFirst, completions, normaliseCommitments, normaliseEvidence } from './normalise';
import type { Fact, Report } from './normalise';
import { MINUTES_PER_DAY, addDays, instantAtMinute, isoWeekday, localDay, minuteOfDay, startOfDayMs, usableZone } from './time';
import { DEFAULT_AREA_LABELS } from './types';
import type { Area, Commitment, Evidence, Preferences, Profile, ProjectionInput } from './types';

/** The lights look at seven local days including today; the longer view at twenty-eight. */
export const WEEK_DAYS = 7;
export const MONTH_DAYS = 28;

/** A fact on the local day it belongs to. */
export type DatedFact = Fact & { day: string };
export type DatedReport = Report & { day: string };

export type Moment = {
  nowMs: number;
  zone: string;
  today: string;
  /** ISO weekday of today. */
  weekday: number;
  /** Wall-clock minutes into today. */
  minute: number;
  dayStartMs: number;
  /** Exclusive: the next local midnight. */
  dayEndMs: number;
  /** Twenty-eight local days ending today, oldest first. */
  month: string[];
  /** The last seven of them. */
  week: string[];
  profile: Profile;
  preferences: Preferences;
  /** Occurrences on those days, newest first. Plans among them, marked as plans. */
  facts: DatedFact[];
  /** Everything said about every goal, a day at a time, however long ago. */
  habits: HabitBook;
  /** The owner's explicit reports in the last seven days, newest first. */
  reports: DatedReport[];
  /** One of each, in their stable order. Every reader filters this and none re-sorts it. */
  commitments: Commitment[];
  /** Contexts in force right now, strongest first. */
  contexts: ActiveContext[];
  horizon: Horizon;
};

export function readMoment(input: ProjectionInput): Moment {
  const { nowMs, profile } = input;
  const { preferences } = profile;
  const zone = usableZone(preferences.timeZone);
  const today = localDay(nowMs, zone);

  const month = Array.from({ length: MONTH_DAYS }, (_, index) => addDays(today, index - MONTH_DAYS + 1));
  const week = month.slice(-WEEK_DAYS);
  // One more than the days: the last is where today ends. Bucketing against
  // these is what keeps a 23-hour day a day.
  const edges = [...month, addDays(today, 1)].map(day => startOfDayMs(day, zone));
  const dayStartMs = edges[MONTH_DAYS - 1];
  const dayEndMs = edges[MONTH_DAYS];
  const dayOf = (instantMs: number): string | null => {
    if (instantMs >= dayEndMs) return null;
    for (let index = MONTH_DAYS - 1; index >= 0; index -= 1) {
      if (instantMs >= edges[index]) return month[index];
    }
    return null;
  };

  const commitments = normaliseCommitments(input.commitments, zone);
  const planned: Evidence[] = input.calendar.events.map(event => ({
    ref: event.ref,
    areas: event.areas,
    observedAt: event.startMs,
    kind: 'planned',
    label: event.title,
  }));
  const known = normaliseEvidence([...input.evidence, ...completions(commitments), ...planned], nowMs, edges[0]);
  const habits = readHabits(input);

  return {
    nowMs,
    zone,
    today,
    weekday: isoWeekday(today),
    minute: minuteOfDay(nowMs, zone),
    dayStartMs,
    dayEndMs,
    month,
    week,
    profile,
    preferences,
    facts: withHabits(dated(known.facts, dayOf), habits, month[0]),
    habits,
    reports: dated(known.reports, dayOf).filter(report => report.day >= week[0]),
    commitments,
    contexts: activeContexts(profile, nowMs),
    horizon: readHorizon(input.calendar, nowMs, { key: today, startMs: dayStartMs, endMs: dayEndMs }),
  };
}

/** Those that fall on one of the days in view, with the day each belongs to, newest first. */
function dated<T extends { ref: string; observedAt: number }>(
  items: readonly T[],
  dayOf: (instantMs: number) => string | null
): (T & { day: string })[] {
  return items
    .flatMap(item => {
      const day = dayOf(item.observedAt);
      return day === null ? [] : [{ ...item, day }];
    })
    .sort(compareNewestFirst);
}

/**
 * What is known, with what was said about habits in it: one fact for each goal
 * and day somebody spoke of, in that goal's own area.
 *
 * Unless it is there already. A note and the check it stands behind are one
 * walk, so a day whose own source is among the facts in that area adds nothing.
 * And a note about other days is not also something that happened on the day it
 * was said: "walked on Monday and Tuesday", said on Wednesday, is two walks.
 */
function withHabits(facts: readonly DatedFact[], book: HabitBook, fromDay: string): DatedFact[] {
  const spoken = book.habits.flatMap(habit =>
    habit.spoken
      .filter(day => day >= fromDay)
      .map(day => ({ habit, day, shown: habit.on(day).shown }))
      .filter(({ shown }) => shown.sources.length > 0 && shown.status !== 'excused')
  );
  if (spoken.length === 0) return [...facts];

  /** The days each record speaks of, by the area it says it in. */
  const about = new Map<string, Set<string>>();
  for (const { habit, day, shown } of spoken) {
    for (const { sourceRef } of shown.sources) {
      if (sourceRef === undefined) continue;
      const key = aboutKey(sourceRef, habit.goal.area);
      about.set(key, (about.get(key) ?? new Set()).add(day));
    }
  }
  const placed = facts.map(fact => {
    if (fact.kind === 'planned') return fact;
    const areas = fact.areas.filter(area => about.get(aboutKey(fact.ref, area))?.has(fact.day) ?? true);
    return areas.length === fact.areas.length ? fact : { ...fact, areas };
  });

  const byRef = new Map(placed.map(fact => [fact.ref, fact]));
  const added = spoken.flatMap(({ habit, day, shown }) => {
    const isThere = shown.sources.some(({ sourceRef }) => {
      const fact = sourceRef === undefined ? undefined : byRef.get(sourceRef);
      return fact !== undefined && fact.kind !== 'planned' && fact.day === day && fact.areas.includes(habit.goal.area);
    });
    return isThere ? [] : [factFrom(habit, day, book.zone)];
  });
  return [...placed, ...added].sort(compareNewestFirst);
}

/** One record in one area. An area's key is the app's own word and holds no space, so no two of these can meet. */
function aboutKey(ref: string, area: Area): string {
  return `${area} ${ref}`;
}

/** One day of one habit, as the lights and the explanations read everything else. */
function factFrom({ goal, ask, title, on }: Habit, day: string, zone: string): DatedFact {
  const { status, sources } = on(day).shown;
  // Something the owner did here outranks what was worked out from their words.
  const source = sources.find(one => one.source !== 'pulse') ?? sources[0];
  const isCeiling = ask.kind === 'ceiling';
  const not = status === 'missed' ? (isCeiling ? ', none' : ', not done') : '';
  const saidThatDay = Number.isFinite(source.atMs) && localDay(source.atMs, zone) === day;
  return {
    ref: `observation:${source.observationId}`,
    kind: source.source === 'pulse' ? 'reported' : 'confirmed',
    // When it was said, where that was the same day, and else the middle of the day it is about.
    observedAt: saidThatDay ? source.atMs : instantAtMinute(day, MINUTES_PER_DAY / 2, zone),
    areas: [goal.area],
    label: `${title}${not}`,
    tags: [],
    // What a ceiling counts is never something done toward anything.
    activity: status !== 'missed' && !isCeiling,
    looseCorrection: false,
    goalId: goal.id,
    day,
  };
}

/** What the owner calls an area. A blank label falls back to the name it came with. */
export function labelOf(preferences: Preferences, area: Area): string {
  const label = preferences.labels[area]?.trim() ?? '';
  return label.length > 0 ? label : DEFAULT_AREA_LABELS[area];
}

/** Facts about an area on or after a local day, plans left out. */
export function observedIn(moment: Moment, area: Area, fromDay: string): DatedFact[] {
  return moment.facts.filter(fact => fact.kind !== 'planned' && fact.day >= fromDay && fact.areas.includes(area));
}
