/**
 * What the owner recorded about when a Tower item is due, as Tower says it.
 *
 * Read from the item's `areaLink`, which is the only place a due time and an
 * estimate exist. An expected-by date and an effort category are neither: they
 * are printed beside this by the row itself, and are not looked at here.
 */

import { clockLabel, localDay } from '../../direction';
import type { AreaLinkRow } from '../../lib/directionRows';
import { daysBetween, formatDay } from '../direction/days';

/** The list of what the owner has said they will do. `#view=tower` lands on it. */
export const COMMITMENTS_LAYER = 'sheet:commitments';
/** What is not on that list any more: put by, or done. */
export const OLDER_LAYER = 'sheet:older-commitments';

/** The layer a commitment sheet is: one id, and the item it is about, so a reload still knows. */
const LAYER = 'sheet:tower:commit:';

export function commitLayer(itemId: string): string {
  return `${LAYER}${itemId}`;
}

/** The item whose sheet is open, or null when none is. */
export function committing(layers: readonly string[]): string | null {
  const open = layers.find(id => id.startsWith(LAYER));
  return open === undefined ? null : open.slice(LAYER.length);
}

/** The ref a Tower item's link hangs on. */
export function towerRef(itemId: string): string {
  return `tower:${itemId}`;
}

/** What the affordance says when there is nothing to read back. */
export const NOTHING_RECORDED = 'when?';

/** How far off a day can be before its weekday and month could belong to another year. */
const HALF_A_YEAR = 183;

/** `Thu 14 Jan`, put together piece by piece so that no engine adds a comma of its own. */
function shortDay(day: string, today: string): string {
  const far = Math.abs(daysBetween(today, day)) > HALF_A_YEAR;
  const pieces: Intl.DateTimeFormatOptions[] = [{ weekday: 'short' }, { day: 'numeric' }, { month: 'short' }];
  if (far) pieces.push({ year: 'numeric' });
  return pieces.map(piece => formatDay(day, piece)).join(' ');
}

/**
 * `due 17:00 · 20 min`, `due Thu 14 Jan, 09:00`, `20 min`, or `when?`.
 *
 * A time that has gone by is read back as the plain fact it is. Nothing here
 * says late.
 */
export function commitmentWords(
  link: Pick<AreaLinkRow, 'dueAt' | 'estimateMin'> | undefined,
  zone: string,
  today: string
): string {
  const parts: string[] = [];
  if (link !== undefined && link.dueAt !== null) {
    const dueMs = Date.parse(link.dueAt);
    const day = localDay(dueMs, zone);
    const time = clockLabel(dueMs, zone);
    parts.push(day === today ? `due ${time}` : `due ${shortDay(day, today)}, ${time}`);
  }
  if (link !== undefined && link.estimateMin !== null) parts.push(`${link.estimateMin} min`);
  return parts.length === 0 ? NOTHING_RECORDED : parts.join(' · ');
}
