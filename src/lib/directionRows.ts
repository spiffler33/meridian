/**
 * Direction rows — the journal shapes of Meridian 2027's six entities.
 *
 * These are what `fields` holds on an upsert, exactly as it sits in the
 * journal. They are deliberately plainer than the domain types in
 * `direction/types.ts`: instants are ISO strings like every other timestamp in
 * the journal (the domain works in epoch ms), an absent optional is an
 * explicit `null` so field-level last-writer-wins can clear it, and nothing is
 * nested deeper than it has to be, because each top-level field is the unit
 * two devices merge by.
 *
 * camelCase, like `pulse` — these entities grew here and were never Postgres
 * rows.
 *
 * Every reader validates field by field and never throws: a hand-edited
 * journal, or a future build's richer shape, reads as "that field is absent",
 * not as a crash on the path that paints the day.
 */

import { AREAS, isArea } from '../direction/types';
import type { Area, DayWindow, Goal, Provenance, Stance } from '../direction/types';
import { deviceTimeZone, dayKey } from './calendar';
import { ENTITY, recordsOf } from './entities';
import { zoneFormat } from './intlParts';

/** The fixed id of the `directionPrefs` singleton. Never derived or resolved. */
export const DIRECTION_PREFS_ID = 'direction';

/** A machine label → the areas it supports. See `AreaMappings` in the domain types. */
export type AreaMapRow = Record<string, Area[]>;

export type DirectionPrefsRow = {
  id: string;
  /** IANA zone, or null to follow the device. */
  timeZone: string | null;
  /** Only the labels the owner changed. */
  labels: Partial<Record<Area, string>>;
  mapDomains: AreaMapRow;
  mapActivities: AreaMapRow;
  mapCalendars: AreaMapRow;
  mapHabits: AreaMapRow;
  /** Null when the owner has not set one up. */
  workMorning: {
    enabled: boolean;
    window: DayWindow;
    parts: { id: string; label: string }[];
  } | null;
  /** Null = the documented default (`DEFAULT_OPEN_CONTEXT_FADE_DAYS`). */
  openContextFadeDays: number | null;
};

export type GoalRow = {
  id: string;
  area: Area;
  kind: 'commitment' | 'wish' | 'limit';
  text: string;
  cadence: { count: number; per: 'day' | 'week' } | null;
  limit: { max: number; per: 'day' | 'week' } | null;
  window: DayWindow | null;
  counts: { activities?: string[]; habits?: string[]; domains?: string[] } | null;
  intentionYear: number | null;
  active: boolean;
  source: 'direction' | 'pulse' | 'import' | 'exchange' | 'demo';
  sourceRef: string | null;
  /** ISO instant: created, or last explicitly affirmed. */
  at: string;
};

export type ContextRow = {
  id: string;
  label: string;
  heading: string | null;
  /** ISO instant, inclusive. */
  startAt: string;
  /** ISO instant, EXCLUSIVE. Null = open-ended. */
  endAt: string | null;
  zone: string;
  /** Local dates as chosen. `endDay` is the last INCLUDED day. */
  startDay: string;
  endDay: string | null;
  areas: Area[];
  window: DayWindow | null;
  effect: 'protect' | 'emphasise' | 'ease';
  strength: 'soft' | 'commitment';
  pinned: boolean;
  /** ISO instant of the last explicit affirmation. */
  affirmedAt: string;
  /** ISO instant the owner ended it, or null. */
  endedAt: string | null;
  source: 'direction' | 'pulse' | 'import' | 'exchange' | 'demo';
  sourceRef: string | null;
  createdAt: string;
};

/**
 * Areas attached to another record, keyed by that record's ref.
 *
 * `dueAt` and `estimateMin` are the ONLY place a commitment's hard due time
 * and its minutes are recorded. A Tower item's `expects_by` date and `effort`
 * category are neither, and never become one.
 */
export type AreaLinkRow = {
  /** The linked record's ref: `tower:<id>`, `pulse:<id>`, `cal:<id>`, `exchange:<origin>:<id>`. */
  id: string;
  areas: Area[];
  /**
   * Whether areas were ever recorded here. Derived by the reader, never stored.
   *
   * An empty list the owner recorded is an answer — "none of these" — and must
   * outrank the mapping tables. A link that only carries a due time has said
   * nothing about areas, and must not. `areas: []` alone cannot tell them apart.
   */
  hasAreas: boolean;
  /** ISO instant, or null. */
  dueAt: string | null;
  estimateMin: number | null;
  pinned: boolean;
  /** ISO instant of the last edit. */
  at: string;
};

export type AreaReportRow = {
  id: string;
  areas: Area[];
  /** Null on a report that is only a work-morning mark. */
  stance: Stance | null;
  /** A `MorningPart` id, `all`, or null on a report that is only a stance. */
  morningPart: string | null;
  /** The local day it is about, `YYYY-MM-DD`. */
  day: string;
  /** ISO instant it was made. */
  at: string;
  /** The owner's own words, when they gave any. Never parsed. */
  note: string | null;
  /** The record it came from, e.g. the pulse it was said in. */
  sourceRef: string | null;
};

/** What an accepted inbound item was, and what became of it. */
export type ExchangeRow = {
  /** `<origin>:<originId>` */
  id: string;
  origin: string;
  originId: string;
  /** The highest source revision this device has acted on. */
  revision: number;
  type: string;
  status: 'applied' | 'dismissed' | 'cancelled';
  /** ISO instant the item says it is about. */
  occurredAt: string | null;
  zone: string | null;
  expiresAt: string | null;
  correlationId: string | null;
  /** The validated, minimal payload as applied. Never raw assistant text beyond the typed fields. */
  payload: Record<string, unknown>;
  /** ISO instant this device decided. */
  decidedAt: string;
  /** For an applied deadline the owner then completed: ISO instant, else null. */
  doneAt: string | null;
};

// ============================================================================
// Machine formats
// ============================================================================

/*
 * Exact checks of formats a machine writes. Each one answers "is this exactly
 * that thing", and none of them reads language: a value that is nearly right
 * is not right.
 */

const DAY_LENGTH = 10;
const MINUTES_PER_DAY = 1440;
const DAYS_PER_WEEK = 7;

/** The longest a soft context may be asked to linger. A year is already "never fades". */
const MAX_FADE_DAYS = 366;

/** No cadence or limit a person means is larger than this per day or week. */
const MAX_RATE = 1000;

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
 * Asked of `Intl` itself, because it is the thing that throws: a journal line
 * naming a zone this browser has never heard of would otherwise take down
 * every view that asks what day it is.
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

/** The valid areas in a stored list: known ones only, once each, in display order. */
export function canonicalAreas(value: unknown): Area[] {
  if (!Array.isArray(value)) return [];
  return AREAS.filter((area) => value.includes(area));
}

function isWhole(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * A window inside a local day, or null when it is not one.
 *
 * `days` is dropped when it names no real weekday: absent means every day, and
 * a window that applies on no day at all is not something the app ever writes.
 */
export function toDayWindow(value: unknown): DayWindow | null {
  if (!isFields(value)) return null;
  const { startMin, endMin, days } = value;
  if (!isWhole(startMin, 0, MINUTES_PER_DAY) || !isWhole(endMin, 0, MINUTES_PER_DAY)) return null;
  if (endMin <= startMin) return null;
  const window: DayWindow = { startMin, endMin };
  if (Array.isArray(days)) {
    const kept: number[] = [];
    for (let day = 1; day <= DAYS_PER_WEEK; day += 1) if (days.includes(day)) kept.push(day);
    if (kept.length > 0) window.days = kept;
  }
  return window;
}

/** How long a soft open context lingers, in whole local days, or null when unusable. */
export function toFadeDays(value: unknown): number | null {
  return isWhole(value, 1, MAX_FADE_DAYS) ? value : null;
}

/** The receipt id for an item from an external origin. The natural key, so a replay lands on it. */
export function exchangeRowId(origin: string, originId: string): string {
  return `${origin}:${originId}`;
}

// ============================================================================
// Field readers
// ============================================================================

/** A record's fields are whatever the journal said they were: check each one. */
export type Fields = Readonly<Record<string, unknown>>;

/** Stands in for a missing timestamp, exactly as `entities.ts` does it. */
const EPOCH_FLOOR = new Date(0).toISOString();

/* The closed sets. Exported because a value is checked against the same set on its way in. */
export const PER: readonly ('day' | 'week')[] = ['day', 'week'];
export const GOAL_KINDS: readonly GoalRow['kind'][] = ['commitment', 'wish', 'limit'];
export const SOURCES: readonly Provenance['source'][] = ['direction', 'pulse', 'import', 'exchange', 'demo'];
export const EFFECTS: readonly ContextRow['effect'][] = ['protect', 'emphasise', 'ease'];
export const STRENGTHS: readonly ContextRow['strength'][] = ['soft', 'commitment'];
export const STANCES: readonly Stance[] = ['ease', 'strain', 'attention', 'enough', 'rest'];
const EXCHANGE_STATUSES: readonly ExchangeRow['status'][] = ['applied', 'dismissed', 'cancelled'];

export function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One of a closed set, or undefined. */
export function oneOf<T extends string>(value: unknown, options: readonly T[]): T | undefined {
  return options.find((option) => option === value);
}

function text(fields: Fields, key: string): string | null {
  const value = fields[key];
  return typeof value === 'string' ? value : null;
}

/** An ISO instant that parses, or null. */
function instant(fields: Fields, key: string): string | null {
  const value = fields[key];
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * A label → areas table, entry by entry.
 *
 * `Object.fromEntries` and never `table[key] = …`: the keys are labels a
 * machine produced, one of them may one day be `__proto__`, and assigning that
 * rewrites the table's prototype instead of adding a row.
 *
 * An entry whose value is an empty list survives. For an activity it is an
 * answer: this one supports nothing, whatever its domain says.
 */
function areaMap(value: unknown): AreaMapRow {
  if (!isFields(value)) return {};
  const entries: Array<[string, Area[]]> = [];
  for (const [label, areas] of Object.entries(value)) {
    if (Array.isArray(areas)) entries.push([label, canonicalAreas(areas)]);
  }
  return Object.fromEntries(entries);
}

function labelMap(value: unknown): Partial<Record<Area, string>> {
  if (!isFields(value)) return {};
  const labels: Partial<Record<Area, string>> = {};
  for (const [area, label] of Object.entries(value)) {
    if (isArea(area) && typeof label === 'string' && label.trim().length > 0) labels[area] = label;
  }
  return labels;
}

function workMorningOf(value: unknown): DirectionPrefsRow['workMorning'] {
  if (!isFields(value)) return null;
  // No window is no lens: there is nothing to say when it applies.
  const window = toDayWindow(value.window);
  if (window === null) return null;
  const parts: { id: string; label: string }[] = [];
  for (const part of Array.isArray(value.parts) ? value.parts : []) {
    if (!isFields(part)) continue;
    const { id, label } = part;
    if (typeof id !== 'string' || id.length === 0 || typeof label !== 'string') continue;
    if (parts.some((known) => known.id === id)) continue;
    parts.push({ id, label });
  }
  return { enabled: value.enabled === true, window, parts };
}

/** "At least this many." Whole and at least one: at least nothing is not a cadence. */
export function toCadence(value: unknown): GoalRow['cadence'] {
  if (!isFields(value)) return null;
  const per = oneOf(value.per, PER);
  return per === undefined || !isWhole(value.count, 1, MAX_RATE) ? null : { count: value.count, per };
}

/** "At most this many." Zero is a real ceiling. */
export function toLimit(value: unknown): GoalRow['limit'] {
  if (!isFields(value)) return null;
  const per = oneOf(value.per, PER);
  return per === undefined || !isWhole(value.max, 0, MAX_RATE) ? null : { max: value.max, per };
}

/** Which machine tags count toward a goal. All lists empty is the same as none given. */
export function toCounts(value: unknown): GoalRow['counts'] {
  if (!isFields(value)) return null;
  const counts: NonNullable<Goal['counts']> = {};
  const activities = strings(value.activities);
  const habits = strings(value.habits);
  const domains = strings(value.domains);
  if (activities.length > 0) counts.activities = activities;
  if (habits.length > 0) counts.habits = habits;
  if (domains.length > 0) counts.domains = domains;
  return Object.keys(counts).length > 0 ? counts : null;
}

// ============================================================================
// Record -> row
// ============================================================================

/*
 * Each of these is used twice: by the journal readers below, and by the
 * device-only tier in `services/direction.ts`, which stores the same records
 * under a `meta` key. One set of rules, so a profile means the same thing
 * wherever it is kept.
 */

/**
 * The preference fields a record actually carries, validated.
 *
 * Absent and malformed both come back absent; an explicit `null` comes back as
 * `null`. That difference is what lets the device tier override one field and
 * say nothing about the rest.
 */
export function prefsFieldsOf(record: Fields): Partial<Omit<DirectionPrefsRow, 'id'>> {
  const fields: Partial<Omit<DirectionPrefsRow, 'id'>> = {};
  if (record.timeZone === null) fields.timeZone = null;
  else if (isTimeZone(record.timeZone)) fields.timeZone = record.timeZone;
  if (isFields(record.labels)) fields.labels = labelMap(record.labels);
  if (isFields(record.mapDomains)) fields.mapDomains = areaMap(record.mapDomains);
  if (isFields(record.mapActivities)) fields.mapActivities = areaMap(record.mapActivities);
  if (isFields(record.mapCalendars)) fields.mapCalendars = areaMap(record.mapCalendars);
  if (isFields(record.mapHabits)) fields.mapHabits = areaMap(record.mapHabits);
  if (record.workMorning === null) {
    fields.workMorning = null;
  } else {
    const lens = workMorningOf(record.workMorning);
    if (lens !== null) fields.workMorning = lens;
  }
  if (record.openContextFadeDays === null) {
    fields.openContextFadeDays = null;
  } else {
    const days = toFadeDays(record.openContextFadeDays);
    if (days !== null) fields.openContextFadeDays = days;
  }
  return fields;
}

export function toDirectionPrefsRow(id: string, record: Fields): DirectionPrefsRow {
  return {
    id,
    timeZone: null,
    labels: {},
    mapDomains: {},
    mapActivities: {},
    mapCalendars: {},
    mapHabits: {},
    workMorning: null,
    openContextFadeDays: null,
    ...prefsFieldsOf(record),
  };
}

/**
 * A goal, or null when the record is not one.
 *
 * Area, kind and text are essential. `kind` most of all: a limit whose kind
 * was lost and read as a wish would be shown as something to do more of, which
 * is the one mistake a limit must never make. It is also what an edit landing
 * after a delete leaves behind — a record holding one field and no goal.
 */
export function toGoalRow(id: string, record: Fields): GoalRow | null {
  const area = record.area;
  const kind = oneOf(record.kind, GOAL_KINDS);
  const words = text(record, 'text');
  if (!isArea(area) || kind === undefined || words === null) return null;
  return {
    id,
    area,
    kind,
    text: words,
    cadence: toCadence(record.cadence),
    limit: toLimit(record.limit),
    window: toDayWindow(record.window),
    counts: toCounts(record.counts),
    intentionYear: isWhole(record.intentionYear, 1, 9999) ? record.intentionYear : null,
    active: record.active !== false,
    source: oneOf(record.source, SOURCES) ?? 'direction',
    sourceRef: text(record, 'sourceRef'),
    at: instant(record, 'at') ?? EPOCH_FLOOR,
  };
}

/**
 * A context, or null when the record is not one.
 *
 * Label, start and effect are essential: an influence nobody can name, place
 * in time, or say the direction of influences nothing. The local dates are for
 * display, so one that is missing is read back off the instant it was computed
 * from rather than losing the whole record.
 *
 * `strength` falls to `soft`. A lost field must never promote a wish into a
 * fixed commitment that can conflict with a real one.
 */
export function toContextRow(id: string, record: Fields): ContextRow | null {
  const label = text(record, 'label');
  const startAt = instant(record, 'startAt');
  const effect = oneOf(record.effect, EFFECTS);
  if (label === null || startAt === null || effect === undefined) return null;

  const zone = isTimeZone(record.zone) ? record.zone : deviceTimeZone();
  const endAt = instant(record, 'endAt');
  const createdAt = instant(record, 'createdAt') ?? startAt;
  return {
    id,
    label,
    heading: text(record, 'heading'),
    startAt,
    endAt,
    zone,
    startDay: isLocalDay(record.startDay) ? record.startDay : dayKey(Date.parse(startAt), zone),
    endDay: endAt === null ? null : isLocalDay(record.endDay) ? record.endDay : dayKey(Date.parse(endAt) - 1, zone),
    areas: canonicalAreas(record.areas),
    window: toDayWindow(record.window),
    effect,
    strength: oneOf(record.strength, STRENGTHS) ?? 'soft',
    pinned: record.pinned === true,
    affirmedAt: instant(record, 'affirmedAt') ?? createdAt,
    endedAt: instant(record, 'endedAt'),
    source: oneOf(record.source, SOURCES) ?? 'direction',
    sourceRef: text(record, 'sourceRef'),
    createdAt,
  };
}

/** Nothing on a link is essential: one that only pins, or only dates, is a whole link. */
export function toAreaLinkRow(id: string, record: Fields): AreaLinkRow {
  const minutes = record.estimateMin;
  return {
    id,
    areas: canonicalAreas(record.areas),
    hasAreas: Array.isArray(record.areas),
    dueAt: instant(record, 'dueAt'),
    estimateMin: typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 ? minutes : null,
    pinned: record.pinned === true,
    at: instant(record, 'at') ?? EPOCH_FLOOR,
  };
}

/** A report, or null when it names no day or says nothing about one. */
export function toAreaReportRow(id: string, record: Fields): AreaReportRow | null {
  const stance = oneOf(record.stance, STANCES) ?? null;
  const part = text(record, 'morningPart');
  const morningPart = part !== null && part.length > 0 ? part : null;
  if (!isLocalDay(record.day) || (stance === null && morningPart === null)) return null;
  return {
    id,
    areas: canonicalAreas(record.areas),
    stance,
    morningPart,
    day: record.day,
    at: instant(record, 'at') ?? EPOCH_FLOOR,
    note: text(record, 'note'),
    sourceRef: text(record, 'sourceRef'),
  };
}

/**
 * A receipt, or null when it cannot do the one thing a receipt is for.
 *
 * The id must BE `<origin>:<originId>`. A replay is recognised by looking that
 * id up, so a receipt filed under any other name would let the same item in
 * twice while appearing to be on record.
 */
export function toExchangeRow(id: string, record: Fields): ExchangeRow | null {
  const origin = text(record, 'origin');
  const originId = text(record, 'originId');
  const type = text(record, 'type');
  const status = oneOf(record.status, EXCHANGE_STATUSES);
  const revision = record.revision;
  if (origin === null || originId === null || type === null || status === undefined) return null;
  if (typeof revision !== 'number' || !Number.isFinite(revision)) return null;
  if (exchangeRowId(origin, originId) !== id) return null;
  return {
    id,
    origin,
    originId,
    revision,
    type,
    status,
    occurredAt: instant(record, 'occurredAt'),
    zone: isTimeZone(record.zone) ? record.zone : null,
    expiresAt: instant(record, 'expiresAt'),
    correlationId: text(record, 'correlationId'),
    payload: isFields(record.payload) ? { ...record.payload } : {},
    decidedAt: instant(record, 'decidedAt') ?? EPOCH_FLOOR,
    doneAt: instant(record, 'doneAt'),
  };
}

// ============================================================================
// Journal readers
// ============================================================================

/** Every record of one entity that maps to a row, the unreadable ones skipped. */
function rowsOf<T>(entity: string, map: (id: string, record: Fields) => T | null): T[] {
  const records = recordsOf(entity);
  const rows: T[] = [];
  for (const id of Object.keys(records)) {
    const row = map(id, records[id]);
    if (row !== null) rows.push(row);
  }
  return rows;
}

/** The preferences this journal holds, or null when none were ever saved to it. */
export function readDirectionPrefsRow(): DirectionPrefsRow | null {
  const record = recordsOf(ENTITY.directionPrefs)[DIRECTION_PREFS_ID];
  return record ? toDirectionPrefsRow(DIRECTION_PREFS_ID, record) : null;
}

export function readGoalRows(): GoalRow[] {
  return rowsOf(ENTITY.goal, toGoalRow);
}

export function readContextRows(): ContextRow[] {
  return rowsOf(ENTITY.context, toContextRow);
}

export function readAreaLinkRows(): AreaLinkRow[] {
  return rowsOf(ENTITY.areaLink, toAreaLinkRow);
}

export function readAreaReportRows(): AreaReportRow[] {
  return rowsOf(ENTITY.areaReport, toAreaReportRow);
}

export function readExchangeRows(): ExchangeRow[] {
  return rowsOf(ENTITY.exchange, toExchangeRow);
}
