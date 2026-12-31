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
import { dateLabel, estimateLabel, joinFacts, shorten } from './text';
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
 *  - `fits`    — done before the next anchor starts, and before it is due;
 *  - `after`   — not before that anchor, but in one stretch once it ends;
 *  - `crowded` — not before that anchor and, as listed, not after it either;
 *  - `late`    — longer than the time left before it is due, calendar aside.
 */
export type Fit =
  | { kind: 'fits' }
  | { kind: 'late' }
  | { kind: 'after'; anchor: Anchor }
  | { kind: 'crowded'; anchor: Anchor };

/** Null without an explicit estimate: there is nothing to compare. */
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
  return { kind: horizon.reliable && free ? 'after' : 'crowded', anchor };
}

// ============================================================================
// In words
// ============================================================================

/** What to call a commitment. A blank title is still a real obligation, so it is shown as one. */
export function titleOf(item: { title: string }): string {
  const title = item.title.trim();
  return title.length > 0 ? title : 'Untitled';
}

/** What is explicitly known, in one line: `20 min · Due by 17:00`. */
export function commitmentDetail(moment: Moment, item: Commitment): string | undefined {
  const estimate = item.estimateMin === undefined || item.isEvent ? undefined : estimateLabel(item.estimateMin);
  return joinFacts([estimate, dueLabel(moment, item), tradeOff(moment, item)]);
}

/** `Due by 17:00`, `Due today`, `Was due 8 January`. Undefined when no due was recorded. */
export function dueLabel(moment: Moment, item: Commitment): string | undefined {
  const { nowMs, today, zone } = moment;
  if (item.dueMs === undefined) {
    if (item.dueDay === undefined) return undefined;
    if (item.isEvent) return item.dueDay === today ? 'Today' : dateLabel(item.dueDay);
    if (item.dueDay === today) return 'Due today';
    return `${item.dueDay < today ? 'Was due' : 'Due'} ${dayWords(item.dueDay, today)}`;
  }

  const day = localDay(item.dueMs, zone);
  const time = clockLabel(item.dueMs, zone);
  if (item.isEvent) return day === today ? `At ${time}` : `${time}, ${dayWords(day, today)}`;
  if (item.dueMs > nowMs) return day === today ? `Due by ${time}` : `Due by ${time}, ${dayWords(day, today)}`;
  return day === today ? `Was due ${time}` : `Was due ${dayWords(day, today)}`;
}

/** One side of a conflict: `90 min by 17:00`. */
export function demandLabel(moment: Moment, item: Commitment): string {
  const due = dueLabel(moment, item) ?? '';
  const ahead = item.dueMs !== undefined && item.dueMs > moment.nowMs;
  const estimate = estimateLabel(item.estimateMin ?? 0);
  if (!ahead) return `${estimate}, ${due.slice(0, 1).toLowerCase()}${due.slice(1)}`;
  const day = localDay(item.dueMs ?? 0, moment.zone);
  const time = clockLabel(item.dueMs ?? 0, moment.zone);
  return day === moment.today ? `${estimate} by ${time}` : `${estimate} by ${time}, ${dayWords(day, moment.today)}`;
}

function dayWords(day: string, today: string): string {
  if (day === addDays(today, 1)) return 'tomorrow';
  if (day === addDays(today, -1)) return 'yesterday';
  return dateLabel(day);
}

function tradeOff(moment: Moment, item: Commitment): string | undefined {
  const fit = fitOf(moment, item);
  if (fit === null || fit.kind === 'fits') return undefined;
  if (fit.kind === 'late') return 'Will not fit before then';
  const title = shorten(fit.anchor.title, NAMED_IN_CAPTION);
  if (fit.kind === 'after') return `Fits after ${title}`;
  return moment.horizon.ongoing ? `Will not fit after ${title}` : `Will not fit before ${title}`;
}
