/**
 * Reading something from outside.
 *
 * Two things reach this app from beyond it: a settings file the owner imports,
 * and an envelope from an assistant. Both are text somebody else composed, and
 * both are read here — by type, by range, by an allowlist of fields — before
 * any other module sees a single value.
 *
 * This file is deliberately at the bottom of the graph. It imports the five
 * area names and the zone formatter, and no storage: the relay in `worker/`
 * checks the same envelope with the same code, and a relay has no business
 * carrying a database.
 *
 * No pattern matching anywhere. Every check asks "is this exactly that", and a
 * value that is nearly right is not right.
 */

import { AREAS } from '../direction/types';
import type { Area, DayWindow } from '../direction/types';
import { zoneFormat } from '../lib/intlParts';

const DAY_LENGTH = 10;
const DAYS_PER_WEEK = 7;
const MINUTES_PER_DAY = 1440;

/** The longest an ISO instant with an offset and a fraction can be. */
const INSTANT_LENGTH = 35;

/** Reported at most this many at a time. Past it, the thing is not nearly right. */
const MAX_ISSUES = 25;

export type Fields = Readonly<Record<string, unknown>>;

export function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One of a closed set, or undefined. */
export function oneOf<T extends string>(value: unknown, options: readonly T[]): T | undefined {
  return options.find((option) => option === value);
}

/**
 * Exactly a calendar date, `YYYY-MM-DD`.
 *
 * By round trip rather than by a pattern, for the reason `entities.ts` gives
 * over its own copy: `Date.parse` rolls `2026-02-30` into March, and only
 * formatting the answer back out catches that.
 */
export function isLocalDay(value: unknown): value is string {
  if (typeof value !== 'string' || value.length !== DAY_LENGTH) return false;
  const wall = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(wall) && new Date(wall).toISOString().slice(0, DAY_LENGTH) === value;
}

/**
 * A zone this runtime can compute a local day in.
 *
 * Asked of `Intl` itself, because it is the thing that throws: a record naming
 * a zone this browser has never heard of would otherwise take down every view
 * that asks what day it is.
 */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  try {
    zoneFormat(value);
    return true;
  } catch {
    return false;
  }
}

/** The valid areas in a list: known ones only, once each, in display order. */
export function canonicalAreas(value: unknown): Area[] {
  if (!Array.isArray(value)) return [];
  return AREAS.filter((area) => value.includes(area));
}

/**
 * An instant that says which instant it is, as canonical ISO, or null.
 *
 * `Date.parse` alone is far too kind. It takes a date with no time as UTC, a
 * time with no zone as whatever zone this machine happens to be in, and in most
 * engines a fair amount of English. A due time an assistant sends has to mean
 * the same moment on the phone and on the laptop, so its zone must be written
 * on it.
 */
export function toInstant(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > INSTANT_LENGTH) return null;
  if (!isLocalDay(value.slice(0, DAY_LENGTH)) || value[DAY_LENGTH] !== 'T') return null;
  const clock = value.slice(DAY_LENGTH + 1);
  const offset = clock.at(-6);
  if (clock[2] !== ':' || !(clock.endsWith('Z') || offset === '+' || offset === '-')) return null;
  const at = Date.parse(value);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/** One line of ordinary characters: nothing that could be a document, or hide in one. */
function isOneLine(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) return false;
  }
  return true;
}

/** Joins a key onto a path: `goals[0]` and `text` make `goals[0].text`. */
export function within(path: string, key: string): string {
  return path.length === 0 ? key : `${path}.${key}`;
}

/** Every value defined, narrowed; or undefined when any one of them failed to read. */
export function complete<T extends Record<string, unknown>>(
  parts: T
): { [K in keyof T]: Exclude<T[K], undefined> } | undefined {
  for (const value of Object.values(parts)) if (value === undefined) return undefined;
  return parts as { [K in keyof T]: Exclude<T[K], undefined> };
}

/** One thing wrong. `path` is empty when it is the whole of what was read. */
export type Issue = { path: string; message: string };

/**
 * What to do with a field nobody asked for.
 *
 *  - `report` — list its path and carry on. A settings file from a later build
 *    is still mostly readable, and the owner is told what was left behind.
 *  - `refuse` — an error. An envelope is a contract with a machine, and an
 *    extra field is either a mistake or something being carried that should not
 *    be: a mail body, an amount, a guest list.
 */
export type UnknownFields = 'report' | 'refuse';

/**
 * One pass over something from outside, collecting everything wrong with it.
 *
 * Each reader answers the value, or `undefined` having recorded why not. The
 * caller carries on to find the next problem, so the owner hears about all of
 * them at once, and uses nothing unless there were none.
 *
 * A message names the rule and never the value. What was written may be
 * private, and an error is the one string that ends up in a console.
 */
export class Reading {
  readonly errors: Issue[] = [];
  readonly ignored: string[] = [];
  private readonly unknown: UnknownFields;

  constructor(unknown: UnknownFields) {
    this.unknown = unknown;
  }

  fail(path: string, message: string): undefined {
    if (this.errors.length < MAX_ISSUES) this.errors.push({ path, message });
    return undefined;
  }

  /** An object, with every field outside `known` dealt with. `null` accepts any key. */
  object(value: unknown, path: string, known: readonly string[] | null): Fields | undefined {
    if (!isFields(value)) return this.fail(path, 'must be an object');
    let sound = true;
    for (const key of known === null ? [] : Object.keys(value)) {
      if (known?.includes(key)) continue;
      if (this.unknown === 'report') {
        this.ignored.push(within(path, key));
      } else {
        this.fail(within(path, key), 'is not a field this can carry');
        sound = false;
      }
    }
    return sound ? value : undefined;
  }

  text(value: unknown, path: string, max: number): string | undefined {
    if (typeof value !== 'string') return this.fail(path, 'must be text');
    const words = value.trim();
    if (words.length === 0) return this.fail(path, 'must not be blank');
    return words.length > max ? this.fail(path, `must be at most ${max} characters`) : words;
  }

  /** Text that is one line: a title, a label, a question. Never a message somebody wrote. */
  line(value: unknown, path: string, max: number): string | undefined {
    const words = this.text(value, path, max);
    return words === undefined || isOneLine(words) ? words : this.fail(path, 'must be a single line');
  }

  /** An identifier made only of `alphabet`. For names this app will compare and join. */
  token(value: unknown, path: string, max: number, alphabet: string): string | undefined {
    if (typeof value !== 'string' || value.length === 0) return this.fail(path, 'must be an identifier');
    if (value.length > max) return this.fail(path, `must be at most ${max} characters`);
    for (const character of value) {
      if (!alphabet.includes(character)) return this.fail(path, 'has a character an identifier cannot hold');
    }
    return value;
  }

  whole(value: unknown, path: string, min: number, max: number): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
      ? value
      : this.fail(path, `must be a whole number from ${min} to ${max}`);
  }

  flag(value: unknown, path: string, fallback: boolean): boolean | undefined {
    if (value === undefined) return fallback;
    return typeof value === 'boolean' ? value : this.fail(path, 'must be true or false');
  }

  choice<T extends string>(value: unknown, path: string, options: readonly T[]): T | undefined {
    return oneOf(value, options) ?? this.fail(path, `must be one of ${options.join(', ')}`);
  }

  day(value: unknown, path: string): string | undefined {
    return isLocalDay(value) ? value : this.fail(path, 'must be a calendar date, YYYY-MM-DD');
  }

  /** An instant between two years, in canonical ISO. */
  instant(value: unknown, path: string): string | undefined {
    const at = toInstant(value);
    if (at === null) return this.fail(path, 'must be a date and time with its zone, like 2027-01-12T17:00:00+08:00');
    return at >= '2000' && at < '2100' ? at : this.fail(path, 'is outside this century');
  }

  zone(value: unknown, path: string): string | undefined {
    return isTimeZone(value) ? value : this.fail(path, 'must be a time zone this device knows, like Asia/Singapore');
  }

  list<T>(
    value: unknown,
    path: string,
    max: number,
    each: (item: unknown, path: string) => T | undefined
  ): T[] | undefined {
    if (!Array.isArray(value)) return this.fail(path, 'must be a list');
    if (value.length > max) return this.fail(path, `must hold at most ${max}`);
    const items: T[] = [];
    value.forEach((item, at) => {
      const read = each(item, `${path}[${at}]`);
      if (read !== undefined) items.push(read);
    });
    return items.length === value.length ? items : undefined;
  }

  areas(value: unknown, path: string): Area[] | undefined {
    const named = this.list(value, path, AREAS.length, (item, at) => this.choice(item, at, AREAS));
    return named === undefined ? undefined : canonicalAreas(named);
  }

  window(value: unknown, path: string): DayWindow | undefined {
    const fields = this.object(value, path, ['startMin', 'endMin', 'days']);
    if (fields === undefined) return undefined;
    const startMin = this.whole(fields.startMin, within(path, 'startMin'), 0, MINUTES_PER_DAY);
    const endMin = this.whole(fields.endMin, within(path, 'endMin'), 0, MINUTES_PER_DAY);
    if (startMin !== undefined && endMin !== undefined && endMin <= startMin) {
      return this.fail(path, 'must end after it starts; a stretch past midnight is two windows');
    }
    if (fields.days === undefined) {
      return startMin === undefined || endMin === undefined ? undefined : { startMin, endMin };
    }
    const at = within(path, 'days');
    const days = this.list(fields.days, at, DAYS_PER_WEEK, (item, where) => this.whole(item, where, 1, DAYS_PER_WEEK));
    if (days?.length === 0) return this.fail(at, 'names no day; leave it out for every day');
    if (startMin === undefined || endMin === undefined || days === undefined) return undefined;
    return { startMin, endMin, days: [...new Set(days)].sort((a, b) => a - b) };
  }

  /** `null` and absent both mean "none"; anything else must read. */
  optional<T>(value: unknown, read: (value: unknown) => T | undefined): T | null | undefined {
    return value === undefined || value === null ? null : read(value);
  }

  /** The ids in a list must tell its records apart, or the next one could not know which is which. */
  distinct(records: readonly { id: string }[], path: string): void {
    const seen = new Set<string>();
    records.forEach(({ id }, at) => {
      if (seen.has(id)) this.fail(`${path}[${at}].id`, 'is used twice');
      seen.add(id);
    });
  }
}
