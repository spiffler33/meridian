/**
 * Contexts — which of the owner's influences are in force at an instant, and
 * which speaks first when several are.
 *
 * There is no season picker here and no mode. Any number of contexts can be in
 * force together, each only inside its own scope — its dates, its part of the
 * day, its areas — and each is judged alone, so ending one can never disturb
 * another.
 *
 * Two rules carry the promises made to the owner:
 *
 *  - **A dated context is never expired early.** It runs to its own exclusive
 *    end instant or until the owner ends it, however long ago it was affirmed.
 *  - **An open-ended wish fades.** "Go gently for a while" was true when it was
 *    said and nobody comes back to switch it off, so a soft context with no
 *    end has its full influence through `openContextFadeDays` local days after
 *    it was last affirmed (or after it starts, if that is later) and none from
 *    the next midnight on. A step and not a slope, deliberately: a half-strength
 *    influence would change the sky for a reason nobody could point at. One
 *    with `strength: 'commitment'` is not a wish and does not fade.
 */

import { compareCodeUnits } from '../lib/order';
import { dayLabel, joinFacts } from './text';
import { addDays, daysBetween, isoWeekday, localDay, minuteLabel, minuteOfDay, usableZone, windowCovers, windowMinutesPerWeek } from './time';
import { AREAS, DEFAULT_OPEN_CONTEXT_FADE_DAYS } from './types';
import type { Area, Context, Preferences, Profile } from './types';

/** One context in force at the instant asked about. */
export type ActiveContext = {
  context: Context;
  /** Its inspectable ref, `context:<id>`, as `reasonRefs` and explanations carry it. */
  ref: string;
  /** The areas it touches, spelled out: all five when it names none. */
  areas: readonly Area[];
  /** Why it is in force, in plain words: "through Monday, 4 January". */
  why: string;
};

export function contextRef(id: string): string {
  return `context:${id}`;
}

/**
 * The contexts in force at an instant, strongest first, with why.
 *
 * In force means all of: started, not past its end, not ended by the owner,
 * not faded, and inside its own window in the zone the owner is in now. The
 * dates were fixed where they were chosen; "in the evening" travels.
 */
export function activeContexts(profile: Profile, nowMs: number): ActiveContext[] {
  const zone = usableZone(profile.preferences.timeZone);
  const today = localDay(nowMs, zone);
  const weekday = isoWeekday(today);
  const minute = minuteOfDay(nowMs, zone);

  const byId = new Map<string, Context>();
  for (const context of profile.contexts) {
    if (!runsAt(context, profile.preferences, nowMs, today, zone)) continue;
    if (!windowCovers(context.window, weekday, minute)) continue;
    const held = byId.get(context.id);
    if (held === undefined || compareInfluence(context, held) < 0) byId.set(context.id, context);
  }

  return [...byId.values()].sort(compareInfluence).map(context => ({
    context,
    ref: contextRef(context.id),
    areas: context.areas.length === 0 ? AREAS : AREAS.filter(area => context.areas.includes(area)),
    why: whyInForce(context, profile.preferences, zone),
  }));
}

/** Whether a context's dates include an instant, whatever the time of day. */
export function runsAt(
  context: Context,
  preferences: Preferences,
  nowMs: number,
  today: string,
  zone: string
): boolean {
  // The presence of `endedAtMs` is the whole test. Comparing it with the clock
  // would let a context the owner has just ended on a phone running fast keep
  // its hold on the laptop.
  if (context.endedAtMs !== undefined) return false;
  if (context.startMs > nowMs) return false;
  if (context.endMs !== undefined) return nowMs < context.endMs;
  const last = openContextLastDay(context, preferences, zone);
  return last === null || today <= last;
}

/**
 * The last local day an open-ended wish still has influence — the review
 * horizon Direction shows beside it — or null for a context that does not
 * fade: a dated one, or a commitment.
 */
export function openContextLastDay(context: Context, preferences: Preferences, zone: string): string | null {
  if (context.endMs !== undefined || context.strength === 'commitment') return null;
  const recorded = preferences.openContextFadeDays;
  const days = Number.isFinite(recorded) && recorded >= 0 ? Math.floor(recorded) : DEFAULT_OPEN_CONTEXT_FADE_DAYS;
  // Counted from its start when that is later: a wish recorded today for the
  // twentieth must not have faded before it begins.
  return addDays(localDay(Math.max(context.affirmedAtMs, context.startMs), usableZone(zone)), days);
}

/**
 * Strongest first: fixed before soft, then the owner's pin, then the more
 * specific — the narrower window, then the smaller set of areas — then the one
 * affirmed most recently, then the id.
 */
export function compareInfluence(a: Context, b: Context): number {
  if (a.strength !== b.strength) return a.strength === 'commitment' ? -1 : 1;
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  const byWindow = windowMinutesPerWeek(a.window) - windowMinutesPerWeek(b.window);
  if (byWindow !== 0) return byWindow;
  const byAreas = breadth(a) - breadth(b);
  if (byAreas !== 0) return byAreas;
  if (a.affirmedAtMs !== b.affirmedAtMs) return b.affirmedAtMs - a.affirmedAtMs;
  return compareCodeUnits(a.id, b.id);
}

function breadth(context: Context): number {
  return context.areas.length === 0 ? AREAS.length : new Set(context.areas).size;
}

/** Whether a context asks for less of an area right now. No nudge and no "attention" gets past one. */
export function isEased(contexts: readonly ActiveContext[], area: Area): boolean {
  return contexts.some(active => active.context.effect === 'ease' && active.areas.includes(area));
}

/** The direction a context gives, in the owner's words, or null when they left none. */
export function headingOf(context: Context): string | null {
  const heading = context.heading?.trim() ?? '';
  if (heading.length > 0) return heading;
  const label = context.label.trim();
  return label.length > 0 ? label : null;
}

function whyInForce(context: Context, preferences: Preferences, zone: string): string {
  const window = context.window;
  const hours = window === undefined ? undefined : `${minuteLabel(window.startMin)} to ${minuteLabel(window.endMin)}`;
  return joinFacts([hours, runsThrough(context, preferences, zone)]) ?? '';
}

function runsThrough(context: Context, preferences: Preferences, zone: string): string {
  const through = throughDay(context);
  if (through !== null) return `through ${dayLabel(through)}`;
  const last = openContextLastDay(context, preferences, zone);
  return last === null ? 'until you end it' : `no end date, fades after ${dayLabel(last)}`;
}

/**
 * The last included day of a dated context: the one the owner chose, or the
 * day its last instant falls on in the zone it was chosen in.
 */
export function throughDay(context: Context): string | null {
  if (context.endMs === undefined) return null;
  return context.endDay ?? localDay(context.endMs - 1, usableZone(context.zone));
}

/** Whole local days since a context was last affirmed. Zero on the day itself. */
export function daysSinceAffirmed(context: Context, today: string, zone: string): number {
  return Math.max(0, daysBetween(localDay(context.affirmedAtMs, usableZone(zone)), today));
}
