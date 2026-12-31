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

/**
 * Whether a commitment is due by the end of today, overdue included.
 *
 * Something to show up to is different: once its moment or its day has gone by
 * it is over, not late, and it stops asking for anything.
 */
export function isDue(moment: Moment, item: Commitment): boolean {
  if (item.dueMs !== undefined) return item.dueMs < moment.dayEndMs && (!item.isEvent || item.dueMs > moment.nowMs);
  if (item.dueDay === undefined) return false;
  return item.isEvent ? item.dueDay === moment.today : item.dueDay <= moment.today;
}

/** Due today or overdue against an instant the owner recorded, rather than a day. */
export function isDueAtATime(moment: Moment, item: Commitment): boolean {
  return item.dueMs !== undefined && isDue(moment, item);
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
 * Three pairs are left alone. Both already late: no choice between them saves
 * a due time. Neither due today: it is not about now. And exactly one of them
 * pinned: the owner has already said which comes first, which is also how a
 * conflict is settled once and does not come back a minute later.
 */
export function collision(moment: Moment): [Commitment, Commitment] | null {
  const timed = moment.commitments.filter(
    item => item.status === 'open' && !item.isEvent && item.dueMs !== undefined && item.estimateMin !== undefined
  );

  for (let i = 0; i < timed.length; i += 1) {
    for (let j = i + 1; j < timed.length; j += 1) {
      const [a, b] = [timed[i], timed[j]];
      if (a.pinned !== b.pinned) continue;
      const earlier = Math.min(a.dueMs ?? 0, b.dueMs ?? 0);
      const later = Math.max(a.dueMs ?? 0, b.dueMs ?? 0);
      if (earlier >= moment.dayEndMs || later <= moment.nowMs) continue;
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

/** `Due by 17:00`, `Due today`, `Was due on 8 January`. Undefined when no due was recorded. */
export function dueLabel(moment: Moment, item: Commitment): string | undefined {
  const { nowMs, today, zone } = moment;
  if (item.dueMs === undefined) {
    if (item.dueDay === undefined) return undefined;
    const when = dayWords(item.dueDay, today);
    if (item.isEvent) return capitalise(when);
    return `${item.dueDay < today ? 'Was due' : 'Due'} ${when}`;
  }

  const day = localDay(item.dueMs, zone);
  const time = clockLabel(item.dueMs, zone);
  const ahead = item.dueMs > nowMs;
  // A time that has gone by on another day is only a date by now.
  if (!ahead && day !== today) return `${item.isEvent ? 'Was' : 'Was due'} ${dayWords(day, today)}`;
  const at = day === today ? time : `${time} ${dayWords(day, today)}`;
  if (item.isEvent) return `At ${at}`;
  return ahead ? `Due by ${at}` : `Was due at ${at}`;
}

/** One side of a conflict: `90 min by 17:00`. */
export function demandLabel(moment: Moment, item: Commitment): string {
  const estimate = estimateLabel(item.estimateMin ?? 0);
  const due = midSentence(dueLabel(moment, item) ?? '');
  const ahead = item.dueMs !== undefined && item.dueMs > moment.nowMs;
  return ahead ? `${estimate} ${due.slice('due '.length)}` : `${estimate}, ${due}`;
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
