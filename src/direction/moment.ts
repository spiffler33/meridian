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
import { readHorizon } from './horizon';
import type { Horizon } from './horizon';
import { compareNewestFirst, completions, normaliseCommitments, normaliseEvidence } from './normalise';
import type { Fact, Report } from './normalise';
import { addDays, isoWeekday, localDay, minuteOfDay, startOfDayMs, usableZone } from './time';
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
    facts: dated(known.facts, dayOf),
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

/** What the owner calls an area. A blank label falls back to the name it came with. */
export function labelOf(preferences: Preferences, area: Area): string {
  const label = preferences.labels[area]?.trim() ?? '';
  return label.length > 0 ? label : DEFAULT_AREA_LABELS[area];
}

/** Facts about an area on or after a local day, plans left out. */
export function observedIn(moment: Moment, area: Area, fromDay: string): DatedFact[] {
  return moment.facts.filter(fact => fact.kind !== 'planned' && fact.day >= fromDay && fact.areas.includes(area));
}
