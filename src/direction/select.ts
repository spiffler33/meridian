/**
 * The decision: one direction for this moment.
 *
 * Asked in this order, and the first that answers is the answer (PLAN §5):
 *
 *   1. two commitments that cannot both be met, or two fixed times that
 *      collide — one short choice, never a silent priority;
 *   2. a real commitment that bears on now;
 *   3. a context whose time this is;
 *   4. the work morning, where the owner has set one up;
 *   5. whatever is already in progress;
 *   6. a gentle steer from a context or goal, in time known to be open;
 *   7. openness, where the calendar can vouch for it;
 *   8. today's date, and nothing invented around it.
 *
 * What it never does: rank areas by how little was logged, turn a limit into
 * something to reach, carry yesterday forward, or say the time is free on the
 * word of a calendar that cannot be read.
 */

import {
  collision,
  commitmentDetail,
  demandLabel,
  dueLabel,
  fitOf,
  isDueAtATime,
  isDueToday,
  needMs,
  surfacing,
} from './commitments';
import { headingOf, isEased } from './contexts';
import type { ActiveContext } from './contexts';
import { compareGoals, goalRef, inForce, isCounted, isSettledToday, metBy } from './goals';
import { roomMs } from './horizon';
import { morningCoverage, standingStance } from './lights';
import type { DatedReport, Moment } from './moment';
import { labelOf } from './moment';
import { inAreaOrder } from './normalise';
import { joinFacts, shorten, titleOf } from './text';
import { MINUTE_MS, clockLabel, instantAtMinute, windowCovers } from './time';
import type { Area, Commitment, Direction, Goal } from './types';

/** What a conflict is called. The two things in it are its choices, named in full. */
const CONFLICT_TITLE = 'Two things at once';

/** The neutral frame. It says the date and nothing else. */
function onlyTheDate(): Direction {
  return { kind: 'unknown', title: 'Today', areas: [], reasonRefs: [] };
}

/**
 * The least room before the next anchor for a goal to be suggested at all.
 *
 * A tuning choice, and not a claim about how long anything takes: a broad
 * heading that arrives twelve minutes before a call is noise. Under this the
 * sky simply says how long is open.
 */
const STEER_ROOM_MS = 30 * MINUTE_MS;

/**
 * The hours in which a goal with no window of its own may be suggested.
 *
 * A tuning choice. Late at night an unmet wish in the sky is a reproach
 * whatever it says, and a quiet evening is a good result in its own right. A
 * goal that names its own hours is taken at its word.
 */
const STEER_FROM_MIN = 6 * 60;
const STEER_UNTIL_MIN = 22 * 60;

/** How much of a commitment's title rides in the line under a context's heading. */
const NAMED_BESIDE_HEADING = 32;

export function chooseDirection(moment: Moment, justCompleted: boolean): Direction {
  return (
    collidingCommitments(moment) ??
    collidingFixedTimes(moment) ??
    commitmentNow(moment) ??
    contextNow(moment) ??
    workMorningNow(moment) ??
    inProgress(moment) ??
    // An explicit act has just made this room. It is shown as room, not filled
    // with the next suggestion while the undo for it is still on offer.
    (justCompleted ? null : steer(moment)) ??
    openness(moment)
  );
}

// ============================================================================
// 1. Conflict
// ============================================================================

function collidingCommitments(moment: Moment): Direction | null {
  const held = moment.contexts.find(holdsNow);
  const pair = collision(moment, item => comesThrough(moment, held, item));
  if (pair === null) return null;
  return { ...choiceBetween(commitmentChoice(pair[0]), commitmentChoice(pair[1])), detail: demandLabel(moment, pair) };
}

/**
 * A context recorded as a commitment is fixed: nothing outranks it, so what it
 * cannot share the time with has to be chosen between. That is another fixed
 * context for wholly different areas, or something due that cannot be done
 * once this one lets go. As with commitments, a pin on one of the two is the
 * choice already made.
 */
function collidingFixedTimes(moment: Moment): Direction | null {
  const all = moment.contexts.filter(active => holdsNow(active) && active.context.strength === 'commitment');
  const fixed = all.some(active => active.context.pinned) ? all.filter(active => active.context.pinned) : all;
  for (const [index, a] of fixed.entries()) {
    const b = fixed.slice(index + 1).find(other => !a.areas.some(area => other.areas.includes(area)));
    if (b !== undefined) return choiceBetween(contextChoice(a), contextChoice(b));
  }

  const [held] = fixed;
  if (held === undefined) return null;
  const due = surfacing(moment).find(
    item => isDueAtATime(moment, item) && item.pinned === held.context.pinned && !fitsAfterwards(moment, held, item)
  );
  if (due === undefined) return null;
  return { ...choiceBetween(commitmentChoice(due), contextChoice(held)), detail: commitmentDetail(moment, due) };
}

type Choice = { ref: string; title: string; areas: readonly Area[] };

function commitmentChoice(item: Commitment): Choice {
  return { ref: item.ref, title: titleOf(item), areas: item.areas };
}

function contextChoice(active: ActiveContext): Choice {
  return { ref: active.ref, title: headingOf(active.context) ?? active.context.label, areas: active.context.areas };
}

function choiceBetween(a: Choice, b: Choice): Direction {
  return {
    kind: 'conflict',
    title: CONFLICT_TITLE,
    areas: inAreaOrder([...a.areas, ...b.areas]),
    reasonRefs: [a.ref, b.ref],
    choices: [a, b].map(({ ref, title }) => ({ ref, title })),
  };
}

/**
 * Whether something due can still be done once a fixed context lets go; or,
 * for something to show up to, whether it is not until then.
 *
 * True as well when the question has no arithmetic — no estimate — or no
 * longer has a point, because the due time has already passed.
 */
function fitsAfterwards(moment: Moment, held: ActiveContext, item: Commitment): boolean {
  if (item.dueMs === undefined || item.dueMs <= moment.nowMs) return true;
  const released = releasedAt(moment, held);
  if (item.isEvent) return item.dueMs >= released;
  return item.estimateMin === undefined || roomMs(released, item.dueMs, moment.horizon.taken) >= needMs(item);
}

/** When a context in force stops holding this stretch of today. */
function releasedAt(moment: Moment, { context }: ActiveContext): number {
  const window = context.window;
  const windowEnd = window === undefined ? moment.dayEndMs : instantAtMinute(moment.today, window.endMin, moment.zone);
  return Math.min(windowEnd, context.endMs ?? Number.POSITIVE_INFINITY);
}

// ============================================================================
// 2. A real commitment
// ============================================================================

/**
 * The commitment that bears on now, if one does.
 *
 * Inside time a context protects, only something due at a time today comes
 * through, and only until it is done. A date or a pin can wait, and what was
 * already late when the break began is no more urgent for it. A fixed context
 * lets nothing through but what the owner has pinned over it. Whatever is held
 * back is still named beneath the heading (`contextNow`).
 */
function commitmentNow(moment: Moment): Direction | null {
  const held = moment.contexts.find(holdsNow);
  const item = surfacing(moment).find(candidate => comesThrough(moment, held, candidate));
  if (item === undefined) return null;
  // The anchor is part of the ground only where an estimate was compared with it.
  const fit = fitOf(moment, item);
  const beside = fit === null || fit.kind === 'late' ? undefined : moment.horizon.anchor;
  return {
    kind: 'commitment',
    title: titleOf(item),
    detail: commitmentDetail(moment, item),
    areas: item.areas,
    reasonRefs: beside === undefined ? [item.ref] : [item.ref, beside.ref],
    ...(item.isEvent ? {} : { actionRef: item.ref }),
  };
}

function comesThrough(moment: Moment, held: ActiveContext | undefined, item: Commitment): boolean {
  if (held === undefined) return true;
  if (!isDueToday(moment, item)) return false;
  return held.context.strength === 'soft' || (item.pinned && !held.context.pinned);
}

// ============================================================================
// 3. A context
// ============================================================================

/** Protected time is held for what the owner said it was for. */
function holdsNow(active: ActiveContext): boolean {
  return active.context.effect === 'protect';
}

/**
 * The strongest context whose time this is.
 *
 * Protected time always is. A lean toward something is its own time only when
 * the owner gave it hours, and then only while nothing is in progress; a lean
 * with no hours waits for an open moment (`steer`).
 */
function contextNow(moment: Moment): Direction | null {
  const speaks = (active: ActiveContext) =>
    headingOf(active.context) !== null &&
    (holdsNow(active) ||
      (active.context.effect === 'emphasise' && active.context.window !== undefined && !moment.horizon.busy));
  const active = moment.contexts.find(speaks);
  if (active === undefined) return null;

  const waiting = moment.contexts.some(holdsNow) ? surfacing(moment)[0] : undefined;
  return fromContext(active, waiting === undefined ? undefined : { ref: waiting.ref, line: besideHeading(moment, waiting) });
}

function fromContext(active: ActiveContext, beside?: { ref: string; line: string | undefined }): Direction {
  const { context } = active;
  const title = headingOf(context) ?? context.label;
  const label = context.label.trim();
  return {
    kind: 'intention',
    title,
    detail: beside?.line ?? (label.length > 0 && label !== title ? label : undefined),
    areas: context.areas,
    reasonRefs: beside === undefined ? [active.ref] : [active.ref, beside.ref],
  };
}

/** `Due today · File the seed list` — what protected time is holding back, said once and quietly. */
function besideHeading(moment: Moment, item: Commitment): string | undefined {
  return joinFacts([dueLabel(moment, item) ?? 'Pinned', shorten(titleOf(item), NAMED_BESIDE_HEADING)]);
}

// ============================================================================
// 4. The work morning
// ============================================================================

/**
 * The optional lens over a working morning: one broad heading and the parts
 * nothing has covered yet. Outside its window it says nothing — before it
 * opens, on other days, and after the cutoff, when an uncovered morning is
 * simply over.
 */
function workMorningNow(moment: Moment): Direction | null {
  const lens = moment.preferences.workMorning;
  if (lens === null || !lens.enabled) return null;
  if (!windowCovers(lens.window, moment.weekday, moment.minute)) return null;
  if (isEased(moment.contexts, 'work')) return null;
  if (moment.contexts.some(active => holdsNow(active) && !active.context.areas.includes('work'))) return null;

  const morning = morningCoverage(moment);
  if (morning.covered) return null;
  return {
    kind: 'intention',
    title: labelOf(moment.preferences, 'work'),
    detail: joinFacts(morning.open.map(part => part.label.trim())),
    areas: ['work'],
    reasonRefs: morning.refs,
  };
}

// ============================================================================
// 5. Already in progress
// ============================================================================

/**
 * Something on the calendar is under way, so the moment is neither open nor
 * free for a suggestion. The sky says what it is and when it ends, which the
 * pill does not. It offers nothing to complete: a calendar entry is a plan,
 * and only the owner can say they were there.
 */
function inProgress(moment: Moment): Direction | null {
  const { anchor, busy, ongoing, reliable } = moment.horizon;
  if (!busy) return null;
  if (!ongoing || !reliable || anchor?.endMs === undefined) return onlyTheDate();
  return {
    kind: 'intention',
    title: titleOf(anchor),
    detail: `Until ${clockLabel(anchor.endMs, moment.zone)}`,
    areas: anchor.areas,
    reasonRefs: [anchor.ref],
  };
}

// ============================================================================
// 6. A gentle steer
// ============================================================================

/**
 * A broad direction for time that is known to be open, or null to leave it so.
 *
 * Only what the owner put into words: a context's own heading first, then a
 * commitment or wish that is unmet or that something else they said points at,
 * then a context that leans somewhere without saying more. Which light is
 * lowest is never asked: how each is drawn (`levels.ts`) is not read here at all.
 */
function steer(moment: Moment): Direction | null {
  if (!moment.horizon.reliable) return null;
  const leaning = moment.contexts.filter(active => active.context.effect === 'emphasise');
  const spoken = moment.contexts.find(
    active => active.context.effect !== 'protect' && (active.context.heading?.trim() ?? '').length > 0
  );
  if (spoken !== undefined) return fromContext(spoken);

  const goal = nextGoal(moment, leaning);
  if (goal !== undefined) {
    const { anchor } = moment.horizon;
    // What pointed at it is part of the ground: the asking, or the leaning.
    const because = askedFor(moment, goal.area)?.ref ?? leaning.find(active => active.areas.includes(goal.area))?.ref;
    return {
      kind: 'intention',
      title: goal.text.trim(),
      detail: anchor === undefined ? undefined : openUntil(moment, anchor.startMs),
      areas: [goal.area],
      reasonRefs: [goalRef(goal.id), because, anchor?.ref].filter(ref => ref !== undefined),
    };
  }

  const lean = leaning.find(active => headingOf(active.context) !== null);
  return lean === undefined ? null : fromContext(lean);
}

/**
 * The goal to suggest, or none.
 *
 * Between several, what the owner has said decides: an area they asked
 * attention for, then one a context leans toward, then a goal whose own hours
 * these are, then a commitment before a wish, then the one affirmed last.
 */
function nextGoal(moment: Moment, leaning: readonly ActiveContext[]): Goal | undefined {
  // They said they are resting. For the rest of the day the app has nothing to add.
  if (moment.reports.some(report => report.stance === 'rest' && report.day === moment.today)) return undefined;

  /** What the owner has said that points at this goal now, most telling first. */
  const pointers = (goal: Goal) => [
    askedFor(moment, goal.area) !== undefined,
    leaning.some(active => active.areas.includes(goal.area)),
    goal.window !== undefined,
  ];
  // A goal with a number speaks while the number is unmet. One without cannot
  // be unmet, and would stand in the sky every open hour with no way to be
  // done, so it speaks only when something else they said points at it.
  // On a day whose work morning is covered the time was earned back, and a
  // number still open is no reason to fill it. What the owner pointed at still is.
  const isReleased = morningCoverage(moment).covered;
  const hasGround = (goal: Goal) => {
    const isPointedAt = pointers(goal).includes(true);
    return isCounted(goal) ? metBy(moment, goal) === null && (isPointedAt || !isReleased) : isPointedAt;
  };

  return moment.profile.goals
    .filter(goal => maySuggest(moment, goal) && hasGround(goal))
    .map(goal => ({ goal, rank: [...pointers(goal), goal.kind === 'commitment'].map(said => (said ? 0 : 1)) }))
    .sort((a, b) => {
      const at = a.rank.findIndex((value, index) => value !== b.rank[index]);
      return at === -1 ? compareGoals(a.goal, b.goal) : a.rank[at] - b.rank[at];
    })[0]?.goal;
}

function maySuggest(moment: Moment, goal: Goal): boolean {
  if (goal.kind === 'limit' || !inForce(goal, moment.today)) return false;
  if (isEased(moment.contexts, goal.area) || !hasRoomFor(moment, goal.area)) return false;
  // Once today is enough for today, however far the week has got.
  if (isSettledToday(moment, goal)) return false;
  return rightTimeFor(moment, goal) && !hasTimeAhead(moment, goal.area);
}

/** The owner's standing request for attention to an area, if their latest word on it is one. */
function askedFor(moment: Moment, area: Area): DatedReport | undefined {
  const { stance, reports } = standingStance(moment, area);
  return stance === 'need' && reports[0]?.stance === 'attention' ? reports[0] : undefined;
}

/**
 * Whether the owner's latest word on an area leaves room for a suggestion.
 * "Enough" and "rest" do not. Neither does strain: the answer to "work is a
 * strain" is not more work, and the light already carries it.
 */
function hasRoomFor(moment: Moment, area: Area): boolean {
  const { stance } = standingStance(moment, area);
  return stance === null || stance === 'eased' || askedFor(moment, area) !== undefined;
}

/**
 * Whether something in an area is already planned for later today. It proves
 * nothing about the goal, but the day has made its room for it and another
 * word about it would only be pressure.
 */
function hasTimeAhead(moment: Moment, area: Area): boolean {
  return moment.facts.some(
    fact =>
      fact.kind === 'planned' && fact.day === moment.today && fact.observedAt > moment.nowMs && fact.areas.includes(area)
  );
}

function rightTimeFor(moment: Moment, goal: Goal): boolean {
  if (goal.window !== undefined) return windowCovers(goal.window, moment.weekday, moment.minute);
  // The owner has said when work is asked about. Outside that, and once it is
  // covered, a work goal does not start asking in its place.
  if (goal.area === 'work' && moment.preferences.workMorning?.enabled === true) return false;
  if (moment.minute < STEER_FROM_MIN || moment.minute >= STEER_UNTIL_MIN) return false;
  const { anchor } = moment.horizon;
  return anchor === undefined || anchor.startMs - moment.nowMs >= STEER_ROOM_MS;
}

// ============================================================================
// 7 and 8. Openness, or only the date
// ============================================================================

function openness(moment: Moment): Direction {
  const { anchor, empty, reliable } = moment.horizon;
  if (!reliable) return onlyTheDate();
  // What released the time, where something did: a covered work morning.
  const released = morningCoverage(moment);
  const refs = released.covered && inWorkMorning(moment) ? released.refs : [];
  if (anchor === undefined) {
    return {
      kind: 'open',
      title: 'Open',
      detail: empty ? undefined : 'Nothing else on the calendar today',
      areas: [],
      reasonRefs: refs,
    };
  }
  return { kind: 'open', title: openUntil(moment, anchor.startMs), areas: [], reasonRefs: [anchor.ref, ...refs] };
}

function inWorkMorning(moment: Moment): boolean {
  const lens = moment.preferences.workMorning;
  return lens !== null && lens.enabled && windowCovers(lens.window, moment.weekday, moment.minute);
}

function openUntil(moment: Moment, atMs: number): string {
  return `Open until ${clockLabel(atMs, moment.zone)}`;
}
