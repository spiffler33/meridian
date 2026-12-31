/**
 * Dates and lengths in words, for text that leaves a component already final.
 *
 * Fixed names rather than a locale. A summary is read by somebody else's
 * machine, a preview is compared in a test, and neither should change because
 * a browser was set up differently.
 */

import type { Area } from '../direction/types';
import { dayKey, timeLabel } from '../lib/calendar';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `Tue 12 Jan 2027`. A date is that date everywhere, so no zone is asked for. */
export function dayWords(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  return `${WEEKDAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}`;
}

/** `Tue 12 Jan 2027, 17:00`, in the zone asked about. */
export function instantWords(instant: string, timeZone: string): string {
  return `${dayWords(dayKey(Date.parse(instant), timeZone))}, ${timeLabel(instant, timeZone)}`;
}

/** `16:00–17:00` on one day; both dates spelled out when it runs past midnight. */
export function spanWords(startAt: string, endAt: string, timeZone: string): string {
  const sameDay = dayKey(Date.parse(startAt), timeZone) === dayKey(Date.parse(endAt), timeZone);
  const end = sameDay ? timeLabel(endAt, timeZone) : instantWords(endAt, timeZone);
  return `${instantWords(startAt, timeZone)}–${end}`;
}

/** `20 min`, `1 h`, `1 h 30 min`. */
export function minutesWords(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function areaNames(areas: readonly Area[], names: Readonly<Record<Area, string>>): string {
  return areas.map((area) => names[area]).join(', ');
}
