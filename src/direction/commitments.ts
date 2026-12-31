/**
 * Commitments — which real obligations bear on now, in what order, and
 * whether they fit.
 *
 * All of it is arithmetic on what the owner recorded: a due instant, a due
 * day, minutes. A commitment with no estimate has no arithmetic, and none is
 * invented for it: it surfaces as itself and nothing is said about whether
 * there is time.
 */

import { hasStretch, roomMs } from './horizon';
import type { Moment } from './moment';
import { capitalise, dateLabel, estimateLabel, joinFacts, midSentence, shorten, titleOf } from './text';
import { MINUTE_MS, addDays, clockLabel, localDay } from './time';
import type { Anchor, Commitment } from './types';

/** How much of another thing's title a caption carries when it has to name it. */
const NAMED_IN_CAPTION = 24;

/** Whether the due time, or the due day, has gone by. */
export function isPast(moment: Moment, item: Commitment): boolean {
  if (item.dueMs !== undefined) return item.dueMs <= moment.nowMs;
  return item.dueDay !== undefined && item.dueDay < moment.today;
}

/**
 * Whether something to show up to is behind us. It is over then, not late: it
 * stops asking for anything, pinned or not, because nothing could finish it.
 */
function isOver(moment: Moment, item: Commitment): boolean {
  return item.isEvent && isPast(moment, item);
}

/**
 * Whether a commitment is due by the end of today, overdue included. One due
 * at midnight tonight is: it has to be done today. An event at midnight is
 * tomorrow's.
 */
export function isDue(moment: Moment, item: Commitment): boolean {
  if (isOver(moment, item)) return false;
  if (item.dueMs !== undefined) return item.isEvent ? item.dueMs < moment.dayEndMs : item.dueMs <= moment.dayEndMs;
  return item.dueDay !== undefined && item.dueDay <= moment.today;
}

/** Due today or overdue against an instant the owner recorded, rather than a day. */
export function isDueAtATime(moment: Moment, item: Commitment): boolean {
  return item.dueMs !== undefined && isDue(moment, item);
}

/** Due at a time on today's date, gone by or not. The one reason to interrupt protected time. */
export function isDueToday(moment: Moment, item: Commitment): boolean {
  return isDueAtATime(moment, item) && (item.dueMs ?? 0) >= moment.dayStartMs;
}

/**
 * The open commitments that may be the direction, first one first.
 *
 * Pinned; or due at a time today or before; or due on today's date with no
 * time on it. A day-only date that has gone by does not bring its item back
 * here — after ten days away that would be a backlog — but its light still
 * says so (`isDue`). Waiting, held and done never appear.
 */
export function surfacing(moment: Moment): Commitment[] {
  return moment.commitments.filter(
    item =>
      item.status === 'open' &&
      !isOver(moment, item) &&
      (item.pinned || isDueAtATime(moment, item) || (item.dueMs === undefined && item.dueDay === moment.today))
  );
}

// ============================================================================
// Conflict
// ============================================================================

/**
 * Two commitments that cannot both be done before they are due, or null.
 *
 * Both need an explicit due instant and an explicit estimate; without them
 * there is no arithmetic and so no conflict. The test is the most generous one
 * there is — every minute between now and the later due that no listed event
 * takes, as if either job could be put down and picked up — so what it finds
 * really does not fit.
 *
 * Two pairs are left alone. Both already late: no choice between them saves a
 * due time. Neither due today: it is not about now.
 *
 * A pin is the choice already made. While something due now is pinned, only
 * another pinned commitment can be in question with it: that is what lets a
 * conflict be settled once, and what stops three things that cannot all fit
 * from being asked about in turn, for ever.
 *
 * `eligible` leaves out what may not surface now at all, such as an old
 * commitment that protected time is holding back.
 */
export function collision(moment: Moment, eligible: (item: Commitment) => boolean): [Commitment, Commitment] | null {
  const timed = moment.commitments.filter(
    item =>
      item.status === 'open' && !item.isEvent && item.dueMs !== undefined && item.estimateMin !== undefined && eligible(item)
  );
  const chosen = timed.some(item => item.pinned && isDue(moment, item));
  const contenders = chosen ? timed.filter(item => item.pinned) : timed;

  for (let i = 0; i < contenders.length; i += 1) {
    for (let j = i + 1; j < contenders.length; j += 1) {
      const [a, b] = [contenders[i], contenders[j]];
      const earlier = Math.min(a.dueMs ?? 0, b.dueMs ?? 0);
      const later = Math.max(a.dueMs ?? 0, b.dueMs ?? 0);
      if (a.pinned !== b.pinned || earlier > moment.dayEndMs || later <= moment.nowMs) continue;
      if (needMs(a) + needMs(b) > roomMs(moment.nowMs, later, moment.horizon.taken)) return [a, b];
    }
  }
  return null;
}

export function needMs(item: Commitment): number {
  return (item.estimateMin ?? 0) * MINUTE_MS;
}

// ============================================================================
// Fit
// ============================================================================

/**
 * How an estimate sits against the clock and the next anchor.
 *  - `fits`   — done before that anchor starts, and before it is due;
 *  - `late`   — longer than the time left before it is due, calendar aside;
 *  - `before` — it runs into the anchor;
 *  - `after`  — not before the anchor, but in one stretch once it ends;
 *  - `missed` — the anchor is under way, and what is left after it is too short.
 */
export type Fit =
  | { kind: 'fits' }
  | { kind: 'late' }
  | { kind: 'before' | 'after' | 'missed'; anchor: Anchor };

/**
 * Null when there is nothing to compare: no explicit estimate, or a calendar
 * that cannot be trusted about the only stretch that would do.
 */
export function fitOf(moment: Moment, item: Commitment): Fit | null {
  if (item.estimateMin === undefined || item.isEvent) return null;
  const { nowMs, horizon } = moment;
  const need = needMs(item);
  const due = item.dueMs !== undefined && item.dueMs > nowMs ? item.dueMs : undefined;
  if (due !== undefined && nowMs + need > due) return { kind: 'late' };

  const { anchor } = horizon;
  if (anchor === undefined || anchor.startMs >= nowMs + need) return { kind: 'fits' };
  // "There is room after it" is a claim about an empty stretch, so it needs a
  // calendar that can be believed about one.
  const free = hasStretch(anchor.endMs ?? anchor.startMs, due ?? moment.dayEndMs, need, horizon.taken);
  if (free && horizon.reliable) return { kind: 'after', anchor };
  if (!horizon.ongoing) return { kind: 'before', anchor };
  return free ? null : { kind: 'missed', anchor };
}

// ============================================================================
// In words
// ============================================================================

/** What is explicitly known, in one line: `20 min · Due by 17:00`. */
export function commitmentDetail(moment: Moment, item: Commitment): string | undefined {
  const estimate = item.estimateMin === undefined || item.isEvent ? undefined : estimateLabel(item.estimateMin);
  return joinFacts([estimate, dueLabel(moment, item), tradeOff(moment, item)]);
}

/**
 * `Due by 17:00`, `Due today`, `Was due on 8 January`; for something to show up
 * to, `At 18:00` or `Today`. Undefined when no due was recorded.
 */
export function dueLabel(moment: Moment, item: Commitment): string | undefined {
  const { today, zone } = moment;
  const past = isPast(moment, item);
  if (item.dueMs === undefined) {
    if (item.dueDay === undefined) return undefined;
    const when = dayWords(item.dueDay, today);
    if (item.isEvent) return past ? `Was ${when}` : capitalise(when);
    return `${past ? 'Was due' : 'Due'} ${when}`;
  }

  const day = localDay(item.dueMs, zone);
  // A time that has gone by on another day is only a date by now.
  if (past && day !== today) return `${item.isEvent ? 'Was' : 'Was due'} ${dayWords(day, today)}`;
  const at = timeWords(moment, item.dueMs);
  if (item.isEvent) return past ? `Was at ${at}` : `At ${at}`;
  return past ? `Was due at ${at}` : `Due by ${at}`;
}

/** A clock time, with its day when that is not today: `17:00`, `09:00 tomorrow`. */
export function timeWords(moment: Moment, instantMs: number): string {
  const day = localDay(instantMs, moment.zone);
  const time = clockLabel(instantMs, moment.zone);
  return day === moment.today ? time : `${time} ${dayWords(day, moment.today)}`;
}

/** What two commitments ask of the same time: `90 min and 60 min · Both due by 17:00`. */
export function demandLabel(moment: Moment, pair: readonly [Commitment, Commitment]): string | undefined {
  const [a, b] = pair;
  const estimate = (item: Commitment) => estimateLabel(item.estimateMin ?? 0);
  if (a.dueMs !== undefined && a.dueMs === b.dueMs) {
    return joinFacts([`${estimate(a)} and ${estimate(b)}`, `Both due by ${timeWords(moment, a.dueMs)}`]);
  }
  return joinFacts(
    pair.map(item =>
      isPast(moment, item)
        ? `${estimate(item)}, ${midSentence(dueLabel(moment, item) ?? '')}`
        : `${estimate(item)} by ${timeWords(moment, item.dueMs ?? moment.nowMs)}`
    )
  );
}

function dayWords(day: string, today: string): string {
  if (day === today) return 'today';
  if (day === addDays(today, 1)) return 'tomorrow';
  if (day === addDays(today, -1)) return 'yesterday';
  return `on ${dateLabel(day)}`;
}

function tradeOff(moment: Moment, item: Commitment): string | undefined {
  const fit = fitOf(moment, item);
  if (fit === null || fit.kind === 'fits') return undefined;
  if (fit.kind === 'late') return 'Will not fit before then';
  const title = shorten(titleOf(fit.anchor), NAMED_IN_CAPTION);
  switch (fit.kind) {
    case 'after':
      return `Fits after ${title}`;
    case 'before':
      return `Will not fit before ${title}`;
    case 'missed':
      return `Will not fit after ${title}`;
  }
}
