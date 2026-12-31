/**
 * Synthetic input for the direction logic. Every name, time and title here is
 * invented, and nothing in the app imports this file: it exists for tests and
 * for anyone who needs to put a known moment in front of the scene.
 *
 * The builders fill in the plain case and take what a scenario is about. The
 * two scenarios at the end are the ones the acceptance walkthrough opens with.
 */

import { addDays, endOfThroughDay, startOfDayMs } from './time';
import { DEFAULT_AREA_LABELS, DEFAULT_OPEN_CONTEXT_FADE_DAYS } from './types';
import type {
  Area,
  CalendarAnchor,
  CalendarInput,
  Commitment,
  Context,
  Evidence,
  Goal,
  LastCommand,
  Preferences,
  Profile,
  ProjectionInput,
} from './types';

export const SINGAPORE = 'Asia/Singapore';

/** An instant in Singapore: `sgt('2027-01-12 14:15')`. */
export function sgt(wall: string): number {
  const [day, time = '00:00'] = wall.split(' ');
  return Date.parse(`${day}T${time.length === 5 ? `${time}:00` : time}+08:00`);
}

// ============================================================================
// Builders
// ============================================================================

export function preferences(overrides: Partial<Preferences> = {}): Preferences {
  return {
    timeZone: SINGAPORE,
    labels: { ...DEFAULT_AREA_LABELS },
    mappings: { domains: {}, activities: {}, calendars: {}, habits: {} },
    workMorning: null,
    openContextFadeDays: DEFAULT_OPEN_CONTEXT_FADE_DAYS,
    ...overrides,
  };
}

export function profile(overrides: Partial<Profile> = {}): Profile {
  return { preferences: preferences(), goals: [], contexts: [], ...overrides };
}

/** A calendar that is current and covers the fixtures' whole month, with what is given on it. */
export function calendar(events: CalendarAnchor[] = [], overrides: Partial<CalendarInput> = {}): CalendarInput {
  return { status: 'current', events, allDay: [], ...overrides };
}

export function noCalendar(reason: CalendarInput['reason'] = 'not-connected'): CalendarInput {
  return { status: 'unavailable', reason, events: [], allDay: [] };
}

export function event(
  title: string,
  start: string,
  end: string,
  areas: Area[] = [],
  overrides: Partial<CalendarAnchor> = {}
): CalendarAnchor {
  return {
    ref: `cal:${slug(title)}`,
    title,
    startMs: sgt(start),
    endMs: sgt(end),
    areas,
    calendar: 'fixture',
    ...overrides,
  };
}

export function commitment(title: string, overrides: Partial<Commitment> = {}): Commitment {
  return {
    ref: `tower:${slug(title)}`,
    title,
    areas: [],
    status: 'open',
    pinned: false,
    isEvent: false,
    rev: 'r1',
    ...overrides,
  };
}

/** A note the owner made, by default: reported, in the areas given. */
export function fact(id: string, when: string, areas: Area[], overrides: Partial<Evidence> = {}): Evidence {
  return { ref: `pulse:${id}`, areas, observedAt: sgt(when), kind: 'reported', label: id, ...overrides };
}

/** An explicit report: a stance on some areas, or a mark on the work morning. */
export function report(id: string, when: string, areas: Area[], overrides: Partial<Evidence> = {}): Evidence {
  return { ref: `report:${id}`, areas, observedAt: sgt(when), kind: 'reported', ...overrides };
}

export function goal(text: string, area: Area, overrides: Partial<Goal> = {}): Goal {
  return {
    id: slug(text),
    area,
    kind: 'wish',
    text,
    active: true,
    scope: 'device',
    provenance: { source: 'direction', atMs: sgt('2026-12-20 09:00') },
    ...overrides,
  };
}

/**
 * A context running from the start of one local day through another, inclusive.
 * With no `throughDay` it is open-ended.
 */
export function context(
  label: string,
  startDay: string,
  throughDay: string | null,
  overrides: Partial<Context> = {}
): Context {
  const startMs = startOfDayMs(startDay, SINGAPORE);
  return {
    id: slug(label),
    label,
    startMs,
    ...(throughDay === null ? {} : { endMs: endOfThroughDay(throughDay, SINGAPORE), endDay: throughDay }),
    zone: SINGAPORE,
    startDay,
    areas: [],
    effect: 'protect',
    strength: 'soft',
    pinned: false,
    affirmedAtMs: startMs,
    scope: 'device',
    provenance: { source: 'direction', atMs: startMs },
    ...overrides,
  };
}

/** The input for a moment: a fresh profile and no calendar until a scenario says otherwise. */
export function input(now: string | number, overrides: Partial<ProjectionInput> = {}): ProjectionInput {
  return {
    nowMs: typeof now === 'number' ? now : sgt(now),
    profile: profile(),
    evidence: [],
    commitments: [],
    calendar: noCalendar(),
    lastCommand: null,
    ...overrides,
  };
}

/** What completing a commitment leaves behind: the item as done, and the command that did it. */
export function completed(item: Commitment, when: string): { item: Commitment; command: LastCommand } {
  const atMs = sgt(when);
  const revAfter = `${item.rev}+done`;
  return {
    item: { ...item, status: 'done', doneAtMs: atMs, rev: revAfter },
    command: {
      id: `command:${item.ref}`,
      kind: 'complete',
      ref: item.ref,
      title: item.title,
      areas: item.areas,
      atMs,
      prior: { status: item.status, rev: item.rev },
      revAfter,
    },
  };
}

/** The same items in a different order, the same way every time. */
export function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed;
  for (let i = out.length - 1; i > 0; i -= 1) {
    state = (state * 48271) % 2147483647;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function daysBefore(day: string, count: number): string {
  return addDays(day, -count);
}

function slug(text: string): string {
  return text.toLowerCase().split(' ').join('-');
}

// ============================================================================
// The walkthrough
// ============================================================================

/** Friday 1 January 2027, 08:15. A break with guests through Monday, and nothing due. */
export function winterBreakMorning(): ProjectionInput {
  return input('2027-01-01 08:15', {
    profile: profile({
      contexts: [context('Winter break', '2026-12-31', '2027-01-04', { heading: 'Time together', areas: ['family'] })],
    }),
    calendar: calendar(),
  });
}

/** Tuesday 12 January 2027, 14:15. A sign-off due by 17:00, twenty minutes, and three things on the calendar. */
export function signOffAfternoon(): ProjectionInput {
  return input('2027-01-12 14:15', {
    commitments: [
      commitment('Project sign-off', { areas: ['build'], dueMs: sgt('2027-01-12 17:00'), estimateMin: 20 }),
    ],
    calendar: calendar([
      event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']),
      event('Team call', '2027-01-12 17:30', '2027-01-12 18:00', ['work']),
      event('Home', '2027-01-12 19:00', '2027-01-12 20:00', ['family']),
    ]),
  });
}
