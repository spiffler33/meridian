/**
 * The words and numbers Now prints — formatting, and nothing that decides.
 *
 * One definition of each shape, because the same interval appears on the pill,
 * on an agenda row and inside a caption, and three spellings of one number
 * read as three numbers.
 *
 * Titles, labels and notes pass through here as opaque strings. They are
 * measured and cut; they are never read.
 */

import { partsOf } from '../lib/intlParts';
import { MINUTE_MS } from './time';

/** Joins what is known, in one line. Nothing known is no line. */
export function joinFacts(parts: readonly (string | undefined)[]): string | undefined {
  const known = parts.filter((part): part is string => part !== undefined && part.length > 0);
  return known.length === 0 ? undefined : known.join(' · ');
}

/** `a`, `a and b`, `a, b and c`. */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export function capitalise(text: string): string {
  const [first, ...rest] = graphemes(text);
  return first === undefined ? text : first.toUpperCase() + rest.join('');
}

/** What to call a thing. A blank title is still a real thing on the list, so it is shown as one. */
export function titleOf(item: { title: string }): string {
  const title = item.title.trim();
  return title.length > 0 ? title : 'Untitled';
}

/** The start of a line, taken into the middle of a sentence: `Due by 17:00` → `due by 17:00`. */
export function midSentence(line: string): string {
  return line.slice(0, 1).toLowerCase() + line.slice(1);
}

/** A number with its noun: `1 day`, `3 days`. */
export function plural(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

const SMALL_NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'] as const;

/** A count as a sentence says it: `three`, `ten`, `11`. */
export function inWords(count: number): string {
  return SMALL_NUMBERS[count] ?? String(count);
}

const QUANTITY_FORMAT = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });

/** A quantity with its separators and at most one decimal: `2,200`, `7.5`. */
export function quantityLabel(value: number): string {
  return QUANTITY_FORMAT.format(value);
}

// ============================================================================
// Dates
// ============================================================================

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/**
 * `Tuesday, 12 January`, from a local day's key.
 *
 * The day has already been resolved in the owner's zone, so it is formatted as
 * the plain date it is. Built from the parts by name: what order a locale would
 * have put them in, and whether it adds a comma, is not left to the engine.
 */
export function dayLabel(day: string): string {
  const at = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(at)) return day;
  const parts = DAY_FORMAT.formatToParts(new Date(at));
  return `${partsOf(parts, 'weekday')}, ${partsOf(parts, 'day')} ${partsOf(parts, 'month')}`;
}

/** `12 January`, for a sentence that does not need the weekday. */
export function dateLabel(day: string): string {
  const at = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(at)) return day;
  const parts = DAY_FORMAT.formatToParts(new Date(at));
  return `${partsOf(parts, 'day')} ${partsOf(parts, 'month')}`;
}

/** `January`, from a month's key. */
export function monthLabel(month: string): string {
  const at = Date.parse(`${month}-01T00:00:00Z`);
  return Number.isFinite(at) ? (partsOf(DAY_FORMAT.formatToParts(new Date(at)), 'month') ?? month) : month;
}

// ============================================================================
// Durations and intervals
// ============================================================================

/**
 * Whole minutes from now until an instant, as the clock on the wall has it.
 *
 * Rounded up, so that for the whole of 14:15 a 16:00 event is 1h 45m away —
 * the difference between the two times on the screen — and the number moves
 * exactly when the minute does. It is zero only once the instant has come: for
 * the whole of 15:59 a 16:00 event is a minute away, because "now" beside a
 * clock that says 15:59 reads as one of the two being wrong.
 */
function minutesUntil(nowMs: number, atMs: number): number {
  return Math.max(0, Math.ceil((atMs - nowMs) / MINUTE_MS));
}

/** `in 1m`, `in 45m`, `in 1h 45m`, `in 2h`, and `now` from the moment it begins. */
export function intervalLabel(nowMs: number, atMs: number): string {
  const minutes = minutesUntil(nowMs, atMs);
  return minutes === 0 ? 'now' : `in ${compactMinutes(minutes)}`;
}

/** The same interval, said aloud: `in 1 hour 45 minutes`. */
export function intervalSpoken(nowMs: number, atMs: number): string {
  const minutes = minutesUntil(nowMs, atMs);
  return minutes === 0 ? 'now' : `in ${spokenMinutes(minutes)}`;
}

/** `45m`, `1h 45m`, `2h`. */
export function compactMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/** `45 minutes`, `1 hour 45 minutes`, `2 hours`. */
export function spokenMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return plural(rest, 'minute');
  return rest === 0 ? plural(hours, 'hour') : `${plural(hours, 'hour')} ${plural(rest, 'minute')}`;
}

/**
 * An estimate as the owner recorded it: `20 min`, `90 min`. From two hours up
 * the minutes stop reading as a length and it becomes `2h`, `2h 30m`.
 */
export function estimateLabel(minutes: number): string {
  return minutes < 120 ? `${minutes} min` : compactMinutes(minutes);
}

// ============================================================================
// Shortening
// ============================================================================

let segmenter: Intl.Segmenter | null = null;

/**
 * A string as the characters a reader sees. A family emoji or an accented
 * letter is one of them however many code units it takes, and a cut must never
 * fall inside one. An engine without `Segmenter` falls back to code points.
 */
export function graphemes(text: string): string[] {
  if (typeof Intl.Segmenter !== 'function') return Array.from(text);
  segmenter ??= new Intl.Segmenter('en', { granularity: 'grapheme' });
  return Array.from(segmenter.segment(text), part => part.segment);
}

/**
 * Cut to at most `max` visible characters, ellipsis included.
 *
 * It falls back to the last gap between words when that keeps at least half of
 * the room, and cuts mid-word when it would not — a single long word is still
 * worth showing most of. By length alone: nothing about what the words say.
 */
export function shorten(text: string, max: number): string {
  const whole = text.trim();
  const units = graphemes(whole);
  if (units.length <= max) return whole;

  let keep = max - 1;
  if (!isGap(units[keep])) {
    let gap = keep - 1;
    while (gap > 0 && !isGap(units[gap])) gap -= 1;
    if (gap >= max / 2) keep = gap;
  }
  return `${units.slice(0, keep).join('').trimEnd()}…`;
}

function isGap(unit: string): boolean {
  return unit.trim().length === 0;
}
