/**
 * Local days and times of day, as Direction handles them.
 *
 * A local day is a label, `YYYY-MM-DD`, not an instant: nothing here turns one
 * into the other, and nothing here has a clock. Counting is done on the
 * calendar in UTC, where no day is ever 23 or 25 hours long, so a daylight
 * saving change between two dates cannot lose one of them.
 */

const UTC_DAY_MS = 86_400_000;

/** A date's place on the calendar, or NaN for text that is not one. */
function dayIndex(day: string): number {
  const at = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(at)) return NaN;
  // The round trip is what makes this strict: it refuses 30 February and any
  // other spelling of a date that is not the canonical one.
  return new Date(at).toISOString().slice(0, 10) === day ? at / UTC_DAY_MS : NaN;
}

export function isDay(value: string): boolean {
  return Number.isFinite(dayIndex(value));
}

/** How many dates `to` is after `from`. Negative when it is before; NaN when either is not a date. */
export function daysBetween(from: string, to: string): number {
  return dayIndex(to) - dayIndex(from);
}

export function addDaysTo(day: string, count: number): string {
  const index = dayIndex(day);
  if (!Number.isFinite(index)) return day;
  return new Date((index + count) * UTC_DAY_MS).toISOString().slice(0, 10);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function weekdayOf(day: string): number {
  // 1970-01-01, index 0, was a Thursday.
  return ((((dayIndex(day) + 3) % 7) + 7) % 7) + 1;
}

export function yearOf(day: string): number {
  return Number(day.slice(0, 4));
}

/** `Intl` formatting of a date label. UTC in, UTC out: no zone can move it a day. */
export function formatDay(day: string, options: Intl.DateTimeFormatOptions): string {
  const index = dayIndex(day);
  if (!Number.isFinite(index)) return day;
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(index * UTC_DAY_MS));
}

// ============================================================================
// Times of day — minutes from local midnight
// ============================================================================

export const MINUTES_IN_DAY = 1440;

/** `540` → `09:00`. The end of the day reads `00:00`, which is how a time input spells midnight. */
export function timeOfMinutes(minutes: number): string {
  const inDay = minutes % MINUTES_IN_DAY;
  const hours = Math.floor(inDay / 60);
  return `${String(hours).padStart(2, '0')}:${String(inDay % 60).padStart(2, '0')}`;
}

/** What a native time input holds → minutes, or null when it holds nothing. */
export function minutesOfTime(value: string): number | null {
  const [hours, minutes] = value.split(':').map(Number);
  if (value === '' || !Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** The same, for the end of a window: midnight there is the end of the day, not its beginning. */
export function endMinutesOfTime(value: string): number | null {
  const minutes = minutesOfTime(value);
  return minutes === 0 ? MINUTES_IN_DAY : minutes;
}
