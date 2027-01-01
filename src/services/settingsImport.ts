/**
 * Private settings — the owner's own configuration, brought in from a file.
 *
 * The repository is public and the owner's life is not, so what an area is
 * called, when a morning is protected and what "enough" means live in a file
 * the owner keeps and hands to the app. The format is documented in
 * docs/meridian-2027/SETTINGS_FORMAT.md, beside a fictional example.
 *
 * Four rules shape this module:
 *
 *   - **Nothing is believed until it is checked.** Every value is parsed by
 *     type and range, and a wrong one is an error that names its path. The
 *     message says what the rule is and never what the value was.
 *   - **Unknown is reported, not kept.** A field this build does not know is
 *     listed back by path and goes no further. There is no field that carries
 *     code, an address to fetch, a secret or an action, so there is nothing an
 *     imported file can make the app do.
 *   - **Preview, then apply exactly the preview.** One planner produces both
 *     the rows shown and the writes made, so what lands is what was read.
 *   - **It adds and updates; it never deletes.** A goal missing from the file is
 *     a goal the file says nothing about.
 *
 * An import goes to one tier (see `direction.ts`). Into `device`, not one event
 * is written and nothing leaves the phone. Into `journal`, everything lands in
 * a single commit, and a record that was private until now moves across —
 * because choosing that destination, with that row on screen, is the explicit
 * save the private tier waits for.
 */

import { DEFAULT_SOURCES, IMPORTANCE_WORDS, UNIT_DAYS, UNIT_TIMES, isQuantity } from '../direction/habitTypes';
import type { HabitFields, HabitSources, Importance } from '../direction/habitTypes';
import { isHabit } from '../direction/habits';
import { WORK_MORNING_ID } from '../direction/morning';
import { DEFAULT_WEEK_START } from '../direction/periods';
import { DEFAULT_AREA_LABELS, DEFAULT_OPEN_CONTEXT_FADE_DAYS, AREAS, isArea } from '../direction/types';
import type { Area, AreaMappings, Context, DayWindow, Goal, Scope } from '../direction/types';
import { canonicalAreas, complete, isFields, Reading, within } from '../exchange/reading';
import type { Fields, Issue } from '../exchange/reading';
import { deviceTimeZone } from '../lib/calendar';
import { deleteMeta, getMeta, setMeta } from '../lib/db';
import {
  EFFECTS,
  goalFieldsOf,
  GOAL_KINDS,
  IMPORTANCES,
  isCap,
  MAX_ALIASES,
  MAX_AMOUNT,
  MAX_FADE_DAYS,
  MAX_MORNING_PARTS,
  MAX_NAME,
  MAX_RATE,
  MAX_RECORD_ID,
  MAX_UNIT,
  MAX_WEIGHT,
  MAX_WORDS,
  MAX_YEAR,
  MIN_YEAR,
  PER,
  prefsFieldsOf,
  PULSE_FEEDS,
  STRENGTHS,
  toContextRow,
  toGoalRow,
} from '../lib/directionRows';
import type { ContextRow, DirectionPrefsRow, GoalRow } from '../lib/directionRows';
import { hydrate, newId, recordsOf, ENTITY } from '../lib/entities';
import type { EventDraft } from '../lib/entities';
import { compareCodeUnits } from '../lib/order';
import {
  amendProfile,
  changedFields,
  ENTITY_OF,
  fieldsOf,
  holderOf,
  nextContextRow,
  nextGoalRow,
  overlaidPrefs,
  ownValue,
  prefsDraft,
  readDeviceTier,
  recordFieldsOf,
  sameValue,
  TABLES,
  toGoal,
  withKey,
  withoutRecord,
  withRecord,
} from './direction';
import type { GoalInput, PrefsFields, ProfileTier, RecordKind, Tiers } from './direction';

// ============================================================================
// The format
// ============================================================================

export const SETTINGS_FORMAT = 'meridian.settings';
export const SETTINGS_VERSION = 1;

/** Longer than any settings a person writes, short enough to refuse a wrong file unread. */
export const SETTINGS_MAX_CHARS = 100_000;

const MAX_ENTRIES = 500;
const MAX_RECORDS = 200;

export type SettingsGoal = {
  id: string;
  area: Area;
  kind: Goal['kind'];
  text: string;
  cadence: NonNullable<GoalInput['cadence']> | null;
  limit: NonNullable<GoalInput['limit']> | null;
  window: DayWindow | null;
  counts: NonNullable<Goal['counts']> | null;
  intentionYear: number | null;
  active: boolean;
} & SettingsHabit;

/**
 * What makes a goal a habit. Unlike the fields above, one left out is one the
 * file says nothing about: a file from before these existed must not take them
 * off a goal by not having heard of them. `null` takes one off.
 */
type SettingsHabit = Pick<GoalInput, keyof HabitFields>;

export type SettingsContext = {
  id: string;
  label: string;
  heading: string | null;
  startDay: string;
  /** The last included day. */
  endDay: string | null;
  /** Left out of the file, it is the zone the context already has, else the profile's. */
  zone?: string;
  areas: Area[];
  window: DayWindow | null;
  effect: Context['effect'];
  strength: Context['strength'];
  pinned: boolean;
};

/** A settings file after checking: known fields only, canonical, every optional answered. */
export type SettingsFile = {
  format: typeof SETTINGS_FORMAT;
  version: typeof SETTINGS_VERSION;
  timeZone?: string;
  labels?: Partial<Record<Area, string>>;
  mappings?: Partial<AreaMappings>;
  workMorning?: DirectionPrefsRow['workMorning'];
  openContextFadeDays?: number;
  weekStart?: number;
  weights?: Partial<Record<Importance, number>> | null;
  goals?: SettingsGoal[];
  contexts?: SettingsContext[];
};

/** One thing wrong with a file. `path` is empty when it is the file itself. */
export type SettingsIssue = Issue;

export type SettingsParse =
  /** `ignored`: the paths of fields this build does not know. Never stored, never acted on. */
  | { ok: true; settings: SettingsFile; ignored: string[] }
  | { ok: false; errors: SettingsIssue[]; ignored: string[] };

// ============================================================================
// Reading a file
// ============================================================================

/** A number of something: whole for days and occurrences, and any amount over none for a quantity. */
function readNumber(reading: Reading, value: unknown, path: string, unit: string | null | undefined, min: number): number | undefined {
  if (!isQuantity(unit)) return reading.whole(value, path, min, MAX_RATE);
  const isSound = typeof value === 'number' && Number.isFinite(value) && value <= MAX_AMOUNT && (min === 0 ? value >= 0 : value > 0);
  return isSound ? value : reading.fail(path, `must be a number ${min === 0 ? 'from' : 'above'} 0, up to ${MAX_AMOUNT}`);
}

/** Left out is left out, which is not the same as `null`: the one says nothing and the other says none. */
function unlessAbsent<T>(value: unknown, read: (value: unknown) => T | undefined): T | null | undefined {
  return value === undefined || value === null ? value : read(value);
}

/** What a cadence and a limit both hold: how many, over what, and of what. */
function readRate(reading: Reading, fields: Fields, path: string, key: 'count' | 'max') {
  const unit = unlessAbsent(fields.unit, (v) => reading.text(v, within(path, 'unit'), MAX_UNIT));
  const number = readNumber(reading, fields[key], within(path, key), unit, key === 'max' ? 0 : 1);
  const per = reading.choice(fields.per, within(path, 'per'), PER);
  return number === undefined || per === undefined ? undefined : { number, per, ...(unit === undefined ? {} : { unit }) };
}

function readCadence(reading: Reading, value: unknown, path: string): SettingsGoal['cadence'] | undefined {
  const fields = reading.object(value, path, ['count', 'per', 'unit']);
  const rate = fields && readRate(reading, fields, path, 'count');
  if (rate === undefined) return undefined;
  const { number: count, ...rest } = rate;
  return { count, ...rest };
}

function readLimit(reading: Reading, value: unknown, path: string): SettingsGoal['limit'] | undefined {
  const fields = reading.object(value, path, ['max', 'per', 'unit', 'cap']);
  const rate = fields && readRate(reading, fields, path, 'max');
  if (fields === undefined || rate === undefined) return undefined;
  const cap = unlessAbsent(fields.cap, (v) => (isCap(v) ? v : reading.fail(within(path, 'cap'), 'must be a number from 0.3 to 1')));
  const { number: max, ...rest } = rate;
  return { max, ...rest, ...(cap === undefined ? {} : { cap }) };
}

function readMeasure(reading: Reading, value: unknown, path: string): HabitFields['measure'] | undefined {
  const fields = reading.object(value, path, ['unit', 'atLeast', 'atMost']);
  if (fields === undefined) return undefined;
  const unit = reading.text(fields.unit, within(path, 'unit'), MAX_UNIT);
  if (unit === undefined) return undefined;
  if (!isQuantity(unit)) return reading.fail(within(path, 'unit'), 'must be an amount of something; days and times belong in a cadence');
  const atLeast = unlessAbsent(fields.atLeast, (v) => readNumber(reading, v, within(path, 'atLeast'), unit, 1)) ?? undefined;
  const atMost = unlessAbsent(fields.atMost, (v) => readNumber(reading, v, within(path, 'atMost'), unit, 0)) ?? undefined;
  if (atLeast === undefined && atMost === undefined) return reading.fail(path, 'must say atLeast, atMost or both');
  if (atLeast !== undefined && atMost !== undefined && atLeast > atMost) return reading.fail(path, 'asks for more than it allows');
  return { unit, ...(atLeast === undefined ? {} : { atLeast }), ...(atMost === undefined ? {} : { atMost }) };
}

function readSources(reading: Reading, value: unknown, path: string): HabitSources | undefined {
  const fields = reading.object(value, path, ['manual', 'pulse']);
  if (fields === undefined) return undefined;
  // Either one alone says something, and the other is then as it always is.
  if ((fields.manual ?? fields.pulse ?? null) === null) return reading.fail(path, 'must say manual, pulse or both');
  const manual = reading.flag(fields.manual ?? undefined, within(path, 'manual'), DEFAULT_SOURCES.manual);
  const pulse = (fields.pulse ?? null) === null ? DEFAULT_SOURCES.pulse : reading.choice(fields.pulse, within(path, 'pulse'), PULSE_FEEDS);
  return manual === undefined || pulse === undefined ? undefined : { manual, pulse };
}

const HABIT_KEYS: readonly (keyof HabitFields)[] = [
  'name', 'aliases', 'importance', 'days', 'measure', 'outcome', 'sources', 'startDay',
];

/** The habit fields a file mentions, and no others. */
function readHabitFields(reading: Reading, fields: Fields, path: string): SettingsHabit {
  const at = (key: string) => within(path, key);
  const days = (value: unknown) => {
    const named = reading.list(value, at('days'), MAX_DAYS_NAMED, (item, where) => reading.whole(item, where, 1, DAYS_PER_WEEK));
    if (named?.length === 0) return reading.fail(at('days'), 'names no day; leave it out, or give null for every day');
    return named && [...new Set(named)].sort((a, b) => a - b);
  };
  const read: { [K in keyof HabitFields]-?: (value: unknown) => SettingsHabit[K] } = {
    name: (v) => reading.text(v, at('name'), MAX_NAME),
    aliases: (v) => reading.list(v, at('aliases'), MAX_ALIASES, (item, where) => reading.text(item, where, MAX_NAME)),
    importance: (v) => reading.choice(v, at('importance'), IMPORTANCES),
    days,
    measure: (v) => readMeasure(reading, v, at('measure')),
    outcome: (v) => reading.flag(v, at('outcome'), false),
    sources: (v) => readSources(reading, v, at('sources')),
    startDay: (v) => reading.day(v, at('startDay')),
  };
  return Object.fromEntries(
    HABIT_KEYS.filter((key) => fields[key] !== undefined).map((key) => [key, fields[key] === null ? null : read[key](fields[key])])
  );
}

function readCounts(reading: Reading, value: unknown, path: string): SettingsGoal['counts'] | undefined {
  const names = ['activities', 'habits', 'domains'] as const;
  const fields = reading.object(value, path, names);
  if (fields === undefined) return undefined;
  const counts: NonNullable<SettingsGoal['counts']> = {};
  let sound = true;
  for (const name of names) {
    if (fields[name] === undefined) continue;
    const tags = reading.list(fields[name], within(path, name), MAX_ENTRIES, (item, at) => reading.text(item, at, MAX_RECORD_ID));
    if (tags === undefined) sound = false;
    else if (tags.length > 0) counts[name] = tags;
  }
  if (!sound) return undefined;
  return Object.keys(counts).length > 0 ? counts : null;
}

const GOAL_KEYS = ['id', 'area', 'kind', 'text', 'cadence', 'limit', 'window', 'counts', 'intentionYear', 'active', ...HABIT_KEYS];
const DAYS_PER_WEEK = 7;
/** A day named twice is a slip and not a mistake. A list longer than this is not a list of weekdays. */
const MAX_DAYS_NAMED = 31;

function readGoal(reading: Reading, value: unknown, path: string): SettingsGoal | undefined {
  const fields = reading.object(value, path, GOAL_KEYS);
  if (fields === undefined) return undefined;
  const at = (key: string) => within(path, key);
  const kind = reading.choice(fields.kind, at('kind'), GOAL_KINDS);
  const goal = complete({
    id: reading.text(fields.id, at('id'), MAX_RECORD_ID),
    area: reading.choice(fields.area, at('area'), AREAS),
    kind,
    text: reading.text(fields.text, at('text'), MAX_WORDS),
    cadence: reading.optional(fields.cadence, (v) => readCadence(reading, v, at('cadence'))),
    limit: reading.optional(fields.limit, (v) => readLimit(reading, v, at('limit'))),
    window: reading.optional(fields.window, (v) => reading.window(v, at('window'))),
    counts: reading.optional(fields.counts, (v) => readCounts(reading, v, at('counts'))),
    intentionYear: reading.optional(fields.intentionYear, (v) => reading.whole(v, at('intentionYear'), MIN_YEAR, MAX_YEAR)),
    active: reading.flag(fields.active, at('active'), true),
  });
  if (kind === 'limit' && isFields(fields.cadence)) return reading.fail(at('cadence'), 'does not belong on a limit: it is a ceiling, not a target');
  if (kind !== undefined && kind !== 'limit' && isFields(fields.limit)) return reading.fail(at('limit'), 'belongs only on a goal of kind limit');
  if (goal?.id === WORK_MORNING_ID) return reading.fail(at('id'), 'belongs to the work morning; give the goal another');
  const habit = readHabitFields(reading, fields, path);
  return goal === undefined ? undefined : { ...goal, ...habit };
}

const CONTEXT_KEYS = [
  'id', 'label', 'heading', 'startDay', 'endDay', 'zone', 'areas', 'window', 'effect', 'strength', 'pinned',
];

function readContext(reading: Reading, value: unknown, path: string): SettingsContext | undefined {
  const fields = reading.object(value, path, CONTEXT_KEYS);
  if (fields === undefined) return undefined;
  const at = (key: string) => within(path, key);
  const context = complete({
    id: reading.text(fields.id, at('id'), MAX_RECORD_ID),
    label: reading.text(fields.label, at('label'), MAX_NAME),
    heading: reading.optional(fields.heading, (v) => reading.text(v, at('heading'), MAX_NAME)),
    startDay: reading.day(fields.startDay, at('startDay')),
    endDay: reading.optional(fields.endDay, (v) => reading.day(v, at('endDay'))),
    zone: reading.optional(fields.zone, (v) => reading.zone(v, at('zone'))),
    areas: fields.areas === undefined ? [] : reading.areas(fields.areas, at('areas')),
    window: reading.optional(fields.window, (v) => reading.window(v, at('window'))),
    effect: reading.choice(fields.effect, at('effect'), EFFECTS),
    strength: fields.strength === undefined ? 'soft' : reading.choice(fields.strength, at('strength'), STRENGTHS),
    pinned: reading.flag(fields.pinned, at('pinned'), false),
  });
  if (context === undefined) return undefined;
  if (context.endDay !== null && context.endDay < context.startDay) {
    return reading.fail(at('endDay'), 'must not be before startDay');
  }
  const { zone, ...rest } = context;
  return zone === null ? rest : { ...rest, zone };
}

function readWorkMorning(reading: Reading, value: unknown): DirectionPrefsRow['workMorning'] | undefined {
  if (value === null) return null;
  const path = 'workMorning';
  const fields = reading.object(value, path, ['enabled', 'window', 'parts']);
  if (fields === undefined) return undefined;
  const readPart = (item: unknown, where: string) => {
    const part = reading.object(item, where, ['id', 'label']);
    if (part === undefined) return undefined;
    return complete({
      id: reading.text(part.id, within(where, 'id'), MAX_RECORD_ID),
      label: reading.text(part.label, within(where, 'label'), MAX_NAME),
    });
  };
  const lens = complete({
    enabled: reading.flag(fields.enabled, within(path, 'enabled'), true),
    window: reading.window(fields.window, within(path, 'window')),
    parts: fields.parts === undefined ? [] : reading.list(fields.parts, within(path, 'parts'), MAX_MORNING_PARTS, readPart),
  });
  if (lens !== undefined) reading.distinct(lens.parts, within(path, 'parts'));
  return lens;
}

function readMappings(reading: Reading, value: unknown): Partial<AreaMappings> | undefined {
  const names = TABLES.map(([name]) => name);
  const tables = reading.object(value, 'mappings', names);
  if (tables === undefined) return undefined;
  const mappings: Partial<AreaMappings> = {};
  for (const name of names) {
    if (tables[name] === undefined) continue;
    const path = within('mappings', name);
    const table = reading.object(tables[name], path, null);
    if (table === undefined) continue;
    const entries = Object.entries(table);
    if (entries.length > MAX_ENTRIES) {
      reading.fail(path, `must hold at most ${MAX_ENTRIES}`);
      continue;
    }
    const kept: Array<[string, Area[]]> = [];
    for (const [label, areas] of entries) {
      const read = reading.areas(areas, within(path, label));
      if (read !== undefined) kept.push([label, read]);
    }
    mappings[name] = Object.fromEntries(kept);
  }
  return mappings;
}

/** How much each importance counts for, those named. The others keep the app's own. */
function readWeights(reading: Reading, value: unknown): SettingsFile['weights'] {
  const fields = reading.object(value, 'weights', IMPORTANCES);
  if (fields === undefined) return undefined;
  const weights: Partial<Record<Importance, number>> = {};
  for (const importance of IMPORTANCES) {
    const weight = fields[importance];
    if (weight === undefined) continue;
    if (typeof weight === 'number' && weight > 0 && weight <= MAX_WEIGHT) weights[importance] = weight;
    else reading.fail(within('weights', importance), `must be a number above 0, up to ${MAX_WEIGHT}`);
  }
  const isNamed = IMPORTANCES.some((importance) => fields[importance] !== undefined);
  return isNamed ? weights : reading.fail('weights', `must name one of ${IMPORTANCES.join(', ')}`);
}

function readLabels(reading: Reading, value: unknown): Partial<Record<Area, string>> | undefined {
  const fields = reading.object(value, 'labels', AREAS);
  if (fields === undefined) return undefined;
  const labels: Partial<Record<Area, string>> = {};
  for (const area of AREAS) {
    if (fields[area] === undefined) continue;
    const label = reading.text(fields[area], within('labels', area), MAX_NAME);
    if (label !== undefined) labels[area] = label;
  }
  return labels;
}

const TOP_KEYS = [
  'format', 'version', 'timeZone', 'labels', 'mappings', 'workMorning', 'openContextFadeDays', 'weekStart', 'weights', 'goals', 'contexts',
];

/**
 * Read a settings file, or say exactly what is wrong with it.
 *
 * Never throws and never writes. A file that is not one of these at all — the
 * wrong format, a version this build does not know — is refused on that alone,
 * without a list of complaints about fields that were never meant for it.
 */
export function parseSettingsFile(text: string): SettingsParse {
  const refuse = (path: string, message: string): SettingsParse => ({ ok: false, errors: [{ path, message }], ignored: [] });
  if (text.length > SETTINGS_MAX_CHARS) return refuse('', 'is far larger than a settings file');

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return refuse('', 'is not readable JSON');
  }
  if (!isFields(body)) return refuse('', 'is not a settings file');
  if (body.format !== SETTINGS_FORMAT) return refuse('format', `must be "${SETTINGS_FORMAT}"`);
  if (body.version !== SETTINGS_VERSION) return refuse('version', `must be ${SETTINGS_VERSION}, the only version this build reads`);

  const reading = new Reading('report');
  reading.object(body, '', TOP_KEYS);
  const settings: SettingsFile = { format: SETTINGS_FORMAT, version: SETTINGS_VERSION };

  if (body.timeZone !== undefined) {
    const zone = reading.zone(body.timeZone, 'timeZone');
    if (zone !== undefined) settings.timeZone = zone;
  }
  if (body.labels !== undefined) settings.labels = readLabels(reading, body.labels);
  if (body.mappings !== undefined) settings.mappings = readMappings(reading, body.mappings);
  if (body.workMorning !== undefined) settings.workMorning = readWorkMorning(reading, body.workMorning);
  if (body.openContextFadeDays !== undefined) {
    settings.openContextFadeDays = reading.whole(body.openContextFadeDays, 'openContextFadeDays', 1, MAX_FADE_DAYS);
  }
  if (body.weekStart !== undefined) settings.weekStart = reading.whole(body.weekStart, 'weekStart', 1, DAYS_PER_WEEK);
  if (body.weights !== undefined) settings.weights = body.weights === null ? null : readWeights(reading, body.weights);
  if (body.goals !== undefined) {
    settings.goals = reading.list(body.goals, 'goals', MAX_RECORDS, (item, at) => readGoal(reading, item, at));
    reading.distinct(settings.goals ?? [], 'goals');
  }
  if (body.contexts !== undefined) {
    settings.contexts = reading.list(body.contexts, 'contexts', MAX_RECORDS, (item, at) => readContext(reading, item, at));
    reading.distinct(settings.contexts ?? [], 'contexts');
  }

  const { errors, ignored } = reading;
  return errors.length > 0 ? { ok: false, errors, ignored } : { ok: true, settings, ignored };
}

// ============================================================================
// Words for a preview
// ============================================================================

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function clock(minutes: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

function windowWords(window: DayWindow): string {
  const hours = `${clock(window.startMin)}–${clock(window.endMin)}`;
  const days = window.days ?? [];
  return days.length === 0 || days.length === WEEKDAYS.length ? hours : `${hours}, ${dayWords(days)}`;
}

function dayWords(days: readonly number[]): string {
  const run = days.length > 2 && days.every((day, at) => day === days[0] + at);
  const names = days.map((day) => WEEKDAYS[day - 1]);
  return run ? `${names[0]}–${names[names.length - 1]}` : names.join(' ');
}

/** `3 per week`, `3 days per week`, `7.5 hours per week`. */
function rateWords(number: number, { per, unit = UNIT_TIMES }: { per: string; unit?: string }): string {
  const noun = unit === UNIT_TIMES ? '' : ` ${unit === UNIT_DAYS && number === 1 ? 'day' : unit}`;
  return `${number}${noun} per ${per}`;
}

function limitWords(limit: NonNullable<Goal['limit']>): string {
  return `at most ${rateWords(limit.max, limit)}${limit.cap === undefined ? '' : `, holding its light to ${limit.cap} while it is broken`}`;
}

function measureWords({ unit, atLeast, atMost }: NonNullable<HabitFields['measure']>): string {
  const bounds = [atLeast === undefined ? null : `at least ${atLeast}`, atMost === undefined ? null : `at most ${atMost}`];
  return `a day counts with ${bounds.filter((bound) => bound !== null).join(' and ')} ${unit}`;
}

const PULSE_WORDS: Readonly<Record<HabitSources['pulse'], string>> = {
  off: 'notes do nothing',
  ask: 'notes ask first',
  direct: 'notes check it',
};

function weightWords(value: unknown): string {
  const weights = isFields(value) ? IMPORTANCES.filter((name) => value[name] !== undefined) : [];
  // The one place these are read out: the owner's own file, before they say yes to it.
  return weights.length === 0
    ? 'the app’s own'
    : weights.map((name) => `${IMPORTANCE_WORDS[name]} ${String((value as Fields)[name])}`).join(', ');
}

type Names = Readonly<Record<Area, string>>;

function areaWords(areas: readonly Area[], names: Names, none: string): string {
  return areas.length === 0 ? none : areas.map((area) => names[area]).join(', ');
}

function morningWords(lens: NonNullable<DirectionPrefsRow['workMorning']>): string {
  const parts = lens.parts.map((part) => part.label).join(', ');
  return [lens.enabled ? null : 'off', windowWords(lens.window), parts.length > 0 ? parts : null]
    .filter((piece) => piece !== null)
    .join(' · ');
}

/** What a record says, piece by piece: a name for each piece and its words, or null where it has none. */
type Pieces = readonly (readonly [name: string, words: string | null])[];

function goalPieces(goal: Omit<GoalRow, 'id'>, names: Names): Pieces {
  const counts = [...(goal.counts?.activities ?? []), ...(goal.counts?.domains ?? []), ...(goal.counts?.habits ?? [])];
  return [
    ['words', goal.text],
    ['area', names[goal.area]],
    ['kind', goal.kind],
    ['cadence', goal.cadence === null ? null : `at least ${rateWords(goal.cadence.count, goal.cadence)}`],
    ['limit', goal.limit === null ? null : limitWords(goal.limit)],
    ['window', goal.window === null ? null : windowWords(goal.window)],
    ['tags', counts.length === 0 ? null : `counts ${counts.join(', ')}`],
    ['year', goal.intentionYear === null ? null : `intention for ${goal.intentionYear}`],
    ['pause', goal.active ? null : 'paused'],
    ['short name', goal.name === undefined ? null : `called ${goal.name}`],
    ['other names', goal.aliases === undefined ? null : `also ${goal.aliases.join(', ')}`],
    ['stated importance', goal.importance === undefined ? null : IMPORTANCE_WORDS[goal.importance]],
    ['days of its own', goal.days === undefined ? null : `asked ${dayWords(goal.days)}`],
    ['measure', goal.measure === undefined ? null : measureWords(goal.measure)],
    ['outcome', goal.outcome === true ? 'an outcome' : null],
    ['stated sources', goal.sources === undefined ? null : `${goal.sources.manual ? 'a circle to tap' : 'no circle'}, ${PULSE_WORDS[goal.sources.pulse]}`],
    ['start', goal.startDay === undefined ? null : `from ${goal.startDay}`],
  ];
}

function contextPieces(context: Omit<ContextRow, 'id'>, names: Names): Pieces {
  return [
    ['label', context.label],
    ['heading', context.heading],
    ['dates', context.endDay === null ? `from ${context.startDay}, open-ended` : `${context.startDay} to ${context.endDay}`],
    ['zone', context.zone],
    ['areas', areaWords(context.areas, names, 'the whole day')],
    ['window', context.window === null ? null : windowWords(context.window)],
    ['effect', context.effect],
    ['strength', context.strength === 'commitment' ? 'fixed commitment' : 'soft'],
    ['pin', context.pinned ? 'pinned' : null],
  ];
}

const allWords = (pieces: Pieces): string => pieces.flatMap(([, words]) => (words === null ? [] : [words])).join(' · ');

/** Only the pieces that differ, on both sides. "no cadence" beside "at least 3 per week" says what a blank would not. */
function movedWords(before: Pieces, after: Pieces): { before: string; after: string } {
  const moved = before.map(([name, words], at) => [name, words, after[at][1]] as const).filter(([, was, is]) => was !== is);
  return {
    before: moved.map(([name, was]) => was ?? `no ${name}`).join(' · '),
    after: moved.map(([name, , is]) => is ?? `no ${name}`).join(' · '),
  };
}

// ============================================================================
// The plan
// ============================================================================

/**
 * One line of a preview, and the unit of choice.
 *
 * `path` is what `applySettings` takes in `selected`. The strings are final:
 * the screen shows them and decides nothing.
 */
export type SettingsChange = {
  path: string;
  /** What it is: "Name for Work", "Goal · move most days". */
  label: string;
  /** What applies now, or null when nothing does yet. */
  before: string | null;
  after: string;
  /** Why it cannot be applied to the chosen place, when it cannot. */
  blocked?: string;
};

/** One leaf of a preferences row: a whole field, or one entry of a table. */
type Leaf = { tier: Scope; field: string; key: string | null };

/**
 * Exactly what one unit replaces and leaves, on each tier.
 *
 * The same trace drives the write (`after`) and the way back (`before`). On a
 * leaf `undefined` is "not there". On a record `null` is; a record that existed
 * on both sides carries only the fields that moved.
 */
type Trace = {
  path: string;
  leaves: (Leaf & { before: unknown; after: unknown })[];
  records: { tier: Scope; kind: RecordKind; id: string; before: Fields | null; after: Fields | null }[];
};

type Step = { change: SettingsChange; trace: Trace };

function readLeaf(prefs: Fields, leaf: Pick<Leaf, 'field' | 'key'>): unknown {
  const value = ownValue(prefs, leaf.field);
  if (leaf.key === null) return value;
  return isFields(value) ? ownValue(value, leaf.key) : undefined;
}

function writeLeaf(prefs: Fields, leaf: Pick<Leaf, 'field' | 'key'>, value: unknown): Fields {
  if (leaf.key === null) return withKey(prefs, leaf.field, value);
  const table = ownValue(prefs, leaf.field);
  const next = withKey(isFields(table) ? table : {}, leaf.key, value);
  return withKey(prefs, leaf.field, Object.keys(next).length === 0 ? undefined : next);
}

const HERE_ONLY = 'on this device only';
const SAVED = 'saved to the journal';

type PrefUnit = {
  path: string;
  label: string;
  field: string;
  key: string | null;
  value: unknown;
  /** What applies when neither tier says anything. */
  fallback: unknown;
  words: (value: unknown) => string | null;
};

/** One preference: what the chosen tier must say, and the other must stop saying, for the file's value to be the one in force. */
function planPref(unit: PrefUnit, tiers: Tiers, target: Scope): Step | null {
  const { field, key, value, fallback } = unit;
  const saved = readLeaf(prefsFieldsOf(tiers.journal.prefs), unit);
  const here = readLeaf(prefsFieldsOf(tiers.device.prefs), unit);
  // `null` is a field somebody cleared, which is the default and not a value.
  const beneath = saved ?? fallback;
  const inForce = here === undefined ? beneath : (here ?? fallback);
  const settled = sameValue(inForce, value);

  const leaves: Trace['leaves'] = [];
  if (target === 'device') {
    if (settled) return null;
    leaves.push({ tier: 'device', field, key, before: here, after: sameValue(value, beneath) ? undefined : value });
  } else {
    if (settled && here === undefined) return null;
    if (!sameValue(value, beneath)) {
      leaves.push({ tier: 'journal', field, key, before: saved, after: sameValue(value, fallback) ? undefined : value });
    }
    if (here !== undefined) leaves.push({ tier: 'device', field, key, before: here, after: undefined });
  }

  const after = unit.words(value) ?? '';
  const change: SettingsChange = settled
    ? { path: unit.path, label: unit.label, before: `${after} · ${HERE_ONLY}`, after: `${after} · ${SAVED}` }
    : { path: unit.path, label: unit.label, before: inForce === undefined ? null : unit.words(inForce), after };
  return { change, trace: { path: unit.path, leaves, records: [] } };
}

type RecordUnit<Row extends { id: string }> = {
  path: string;
  kind: RecordKind;
  id: string;
  /** The record as the file states it, over whatever is there now. */
  next: (existing: Row | null) => Row;
  read: (id: string, record: Fields) => Row | null;
  pieces: (row: Row) => Pieces;
  label: (row: Row) => string;
};

/** One goal or context: created, updated where it lives, or — when that was asked for — saved out of the private tier. */
function planRecord<Row extends { id: string }>(unit: RecordUnit<Row>, tiers: Tiers, target: Scope): Step | null {
  const { path, kind, id } = unit;
  const holder = holderOf(tiers, kind, id);
  const existing = holder === null ? null : unit.read(id, tiers[holder][kind][id]);
  const next = unit.next(existing);
  const stated = recordFieldsOf(kind, next as unknown as GoalRow | ContextRow);

  if (holder === null || existing === null) {
    return {
      change: { path, label: unit.label(next), before: null, after: allWords(unit.pieces(next)) },
      trace: { path, leaves: [], records: [{ tier: target, kind, id, before: null, after: stated }] },
    };
  }

  const had = recordFieldsOf(kind, existing as unknown as GoalRow | ContextRow);
  const cleared = Object.keys(had).filter((field) => !Object.hasOwn(stated, field));
  const after: Fields = { ...changedFields(stated, had), ...Object.fromEntries(cleared.map((field) => [field, null])) };
  const moved = Object.keys(after).length > 0;
  const words = movedWords(unit.pieces(existing), unit.pieces(next));
  const label = unit.label(existing);

  if (holder === target) {
    if (!moved) return null;
    const before = Object.fromEntries(Object.keys(after).map((field) => [field, had[field] ?? null]));
    return { change: { path, label, ...words }, trace: { path, leaves: [], records: [{ tier: target, kind, id, before, after }] } };
  }
  if (target === 'device') {
    // The journal's copy wins an id both tiers hold, so a private edit to it
    // would be stored and never seen. Said here, rather than discovered later.
    if (!moved) return null;
    const blocked = 'already saved in the journal, which outranks this device; import it there';
    return { change: { path, label, ...words, blocked }, trace: { path, leaves: [], records: [] } };
  }
  return {
    change: {
      path,
      label,
      before: moved ? `${words.before} · ${HERE_ONLY}` : HERE_ONLY,
      after: moved ? `${words.after} · ${SAVED}` : SAVED,
    },
    trace: {
      path,
      leaves: [],
      records: [
        { tier: 'journal', kind, id, before: null, after: stated },
        { tier: 'device', kind, id, before: had, after: null },
      ],
    },
  };
}

const TABLE_WORDS: Readonly<Record<keyof AreaMappings, string>> = {
  domains: 'Domain',
  activities: 'Activity',
  calendars: 'Calendar',
  habits: 'Habit',
};

/** Everything the file would change here, in the order the file is written. */
function planImport(tiers: Tiers, incoming: SettingsFile, target: Scope, nowIso: string): Step[] {
  const current = overlaidPrefs(tiers);
  // By the names the areas will have: a file that renames one says so a row or two above.
  const names: Names = { ...DEFAULT_AREA_LABELS, ...current.labels, ...incoming.labels };
  const prefs: PrefUnit[] = [];

  if (incoming.timeZone !== undefined) {
    prefs.push({
      path: 'timeZone',
      label: 'Time zone',
      field: 'timeZone',
      key: null,
      value: incoming.timeZone,
      fallback: null,
      words: (value) => (typeof value === 'string' ? value : 'follows this device'),
    });
  }
  for (const [area, label] of Object.entries(incoming.labels ?? {})) {
    if (!isArea(area)) continue;
    prefs.push({
      path: `labels.${area}`,
      label: `Name for ${DEFAULT_AREA_LABELS[area]}`,
      field: 'labels',
      key: area,
      value: label,
      fallback: DEFAULT_AREA_LABELS[area],
      words: String,
    });
  }
  for (const [name, field] of TABLES) {
    for (const [label, areas] of Object.entries(incoming.mappings?.[name] ?? {})) {
      prefs.push({
        path: `mappings.${name}.${label}`,
        label: `${TABLE_WORDS[name]} · ${label}`,
        field,
        key: label,
        value: areas,
        fallback: undefined,
        words: (value) => areaWords(canonicalAreas(value), names, 'supports no area'),
      });
    }
  }
  if (incoming.workMorning !== undefined) {
    prefs.push({
      path: 'workMorning',
      label: 'Work morning',
      field: 'workMorning',
      key: null,
      value: incoming.workMorning,
      fallback: null,
      words: (value) => (isFields(value) ? morningWords(value as NonNullable<DirectionPrefsRow['workMorning']>) : 'not set up'),
    });
  }
  if (incoming.openContextFadeDays !== undefined) {
    prefs.push({
      path: 'openContextFadeDays',
      label: 'Open contexts fade after',
      field: 'openContextFadeDays',
      key: null,
      value: incoming.openContextFadeDays,
      fallback: DEFAULT_OPEN_CONTEXT_FADE_DAYS,
      words: (value) => (value === 1 ? '1 day' : `${String(value ?? DEFAULT_OPEN_CONTEXT_FADE_DAYS)} days`),
    });
  }

  if (incoming.weekStart !== undefined) {
    prefs.push({
      path: 'weekStart',
      label: 'Week starts on',
      field: 'weekStart',
      key: null,
      value: incoming.weekStart,
      fallback: DEFAULT_WEEK_START,
      words: (value) => WEEKDAYS[Number(value ?? DEFAULT_WEEK_START) - 1],
    });
  }
  if (incoming.weights !== undefined) {
    prefs.push({
      path: 'weights',
      label: 'What importance counts for',
      field: 'weights',
      key: null,
      value: incoming.weights,
      fallback: null,
      words: weightWords,
    });
  }

  const zone = incoming.timeZone ?? current.timeZone ?? deviceTimeZone();
  const provenance = { source: 'import' as const };
  const steps = [
    ...prefs.map((unit) => planPref(unit, tiers, target)),
    ...(incoming.goals ?? []).map((goal) =>
      planRecord<GoalRow>(
        {
          path: `goals.${goal.id}`,
          kind: 'goals',
          id: goal.id,
          next: (existing) => nextGoalRow(goal.id, existing === null ? { ...goal, provenance } : goal, existing, nowIso),
          read: toGoalRow,
          pieces: (row) => goalPieces(row, names),
          label: (row) => `Goal · ${row.text}`,
        },
        tiers,
        target
      )
    ),
    ...(incoming.contexts ?? []).map((context) =>
      planRecord<ContextRow>(
        {
          path: `contexts.${context.id}`,
          kind: 'contexts',
          id: context.id,
          next: (existing) =>
            nextContextRow(context.id, existing === null ? { ...context, provenance } : context, existing, zone, nowIso),
          read: toContextRow,
          pieces: (row) => contextPieces(row, names),
          label: (row) => `Context · ${row.label}`,
        },
        tiers,
        target
      )
    ),
  ];
  return steps.filter((step): step is Step => step !== null);
}

// ============================================================================
// Carrying a plan out, either way
// ============================================================================

/** What an emptied preference is written as: an empty table, or `null`, which is the journal's "cleared". */
function clearedValue(field: string): unknown {
  return field === 'labels' || TABLES.some(([, table]) => table === field) ? {} : null;
}

/** One side of these traces, as the writes that make both tiers read that way. */
function writesFor(tiers: Tiers, traces: readonly Trace[], side: 'before' | 'after'): { journal: EventDraft[]; device: ProfileTier | null } {
  const was: Record<Scope, Fields> = {
    journal: prefsFieldsOf(tiers.journal.prefs),
    device: prefsFieldsOf(tiers.device.prefs),
  };
  const now: Record<Scope, Fields> = { ...was };
  let device = tiers.device;
  const records: EventDraft[] = [];

  for (const trace of traces) {
    for (const leaf of trace.leaves) now[leaf.tier] = writeLeaf(now[leaf.tier], leaf, leaf[side]);
    for (const { tier, kind, id, [side]: fields } of trace.records) {
      if (tier === 'device') {
        device = fields === null ? withoutRecord(device, kind, id) : withRecord(device, kind, id, fields);
      } else {
        records.push(
          fields === null
            ? { entity: ENTITY_OF[kind], entityId: id, type: 'delete' }
            : { entity: ENTITY_OF[kind], entityId: id, type: 'upsert', fields: { ...fields } }
        );
      }
    }
  }

  const changed: Array<[string, unknown]> = [];
  for (const field of new Set([...Object.keys(was.journal), ...Object.keys(now.journal)])) {
    const value = ownValue(now.journal, field);
    if (!sameValue(value, ownValue(was.journal, field))) changed.push([field, value === undefined ? clearedValue(field) : value]);
  }
  if (!sameValue(now.device, was.device)) device = { ...device, prefs: now.device };
  return {
    journal: [...prefsDraft(Object.fromEntries(changed) as PrefsFields), ...records],
    device: device === tiers.device ? null : device,
  };
}

/** Whether both tiers still read as one side of a trace left them. */
function standsAt(tiers: Tiers, trace: Trace, side: 'before' | 'after'): boolean {
  const other = side === 'before' ? 'after' : 'before';
  return (
    trace.leaves.every((leaf) => sameValue(readLeaf(prefsFieldsOf(tiers[leaf.tier].prefs), leaf), leaf[side])) &&
    trace.records.every((record) => {
      const stored = ownValue(tiers[record.tier][record.kind], record.id);
      const read = record.kind === 'goals' ? toGoalRow : toContextRow;
      const row = stored === undefined ? null : read(record.id, stored);
      const expected = record[side];
      if (expected === null || row === null) return expected === null && row === null;
      const fields = recordFieldsOf(record.kind, row);
      // A record this made from nothing must be exactly as it was made: anything
      // the owner has done to it since makes it theirs. One that was already
      // there is judged only on the fields that moved.
      return record[other] === null
        ? sameValue(fields, expected)
        : Object.keys(expected).every((key) => sameValue(fields[key] ?? null, expected[key]));
    })
  );
}

// ============================================================================
// Preview, apply, undo
// ============================================================================

const LAST_IMPORT = 'direction:lastImport' as const;

/** What an import did, for the screen that ran it. */
export type ImportReceipt = {
  id: string;
  atMs: number;
  target: Scope;
  applied: SettingsChange[];
  /** Shown in the preview and not applied: left out by the owner, or blocked. */
  skipped: SettingsChange[];
};

type StoredImport = { receipt: ImportReceipt; traces: Trace[] };

/** The current profile as a journal nobody has saved yet, so a pure diff can use the same planner. */
function tiersOf(settings: SettingsFile): Tiers {
  const nowIso = new Date(0).toISOString();
  const zone = settings.timeZone ?? deviceTimeZone();
  const prefs: Record<string, unknown> = { labels: settings.labels ?? {} };
  if (settings.timeZone !== undefined) prefs.timeZone = settings.timeZone;
  if (settings.workMorning !== undefined) prefs.workMorning = settings.workMorning;
  if (settings.openContextFadeDays !== undefined) prefs.openContextFadeDays = settings.openContextFadeDays;
  if (settings.weekStart !== undefined) prefs.weekStart = settings.weekStart;
  if (settings.weights) prefs.weights = settings.weights;
  for (const [name, field] of TABLES) prefs[field] = settings.mappings?.[name] ?? {};
  return {
    journal: {
      prefs,
      goals: Object.fromEntries((settings.goals ?? []).map((goal) => [goal.id, goalFieldsOf(nextGoalRow(goal.id, goal, null, nowIso))])),
      contexts: Object.fromEntries(
        (settings.contexts ?? []).map((context) => [
          context.id,
          fieldsOf(nextContextRow(context.id, context, null, zone, nowIso)),
        ])
      ),
    },
    device: { prefs: {}, goals: {}, contexts: {} },
  };
}

/**
 * What would change between two sets of settings, and only that.
 *
 * Pure, and blind to where anything is kept. `current` is `currentSettings()`;
 * for a preview that also says what cannot go to a chosen place, or would leave
 * the private tier, use `previewSettings`.
 */
export function diffSettings(current: SettingsFile, incoming: SettingsFile): SettingsChange[] {
  return planImport(tiersOf(current), incoming, 'journal', new Date(0).toISOString()).map((step) => step.change);
}

/** What a file holds, in goals, by the one definition of a habit. An intention that is also a habit is a habit. */
export function settingsHold({ goals = [] }: SettingsFile): { goals: number; habits: number; intentions: number } {
  const read = goals.map((goal) => toGoal(nextGoalRow(goal.id, goal, null, new Date(0).toISOString()), 'device'));
  return {
    goals: read.length,
    habits: read.filter(isHabit).length,
    intentions: read.filter((goal) => !isHabit(goal) && goal.intentionYear !== undefined).length,
  };
}

async function readTiers(): Promise<Tiers> {
  const device = await readDeviceTier();
  await hydrate();
  const journal: ProfileTier = {
    prefs: recordsOf(ENTITY.directionPrefs).direction ?? {},
    goals: recordsOf(ENTITY.goal),
    contexts: recordsOf(ENTITY.context),
  };
  return { journal, device };
}

/** What importing this file into this place would change. Reads only; closing the preview is the whole of cancelling. */
export async function previewSettings(incoming: SettingsFile, target: Scope): Promise<SettingsChange[]> {
  return planImport(await readTiers(), incoming, target, new Date().toISOString()).map((step) => step.change);
}

/**
 * Apply a checked file to one place: all of it, or the paths in `selected`.
 *
 * Planned again against what is there at this moment, so a row that has since
 * come true is not written twice, and importing the same file again writes
 * nothing. The way back is stored before the first write. An import that
 * changes nothing leaves the previous one's undo alone.
 */
export async function applySettings(
  incoming: SettingsFile,
  target: Scope,
  selected?: readonly string[]
): Promise<ImportReceipt> {
  return amendProfile<ImportReceipt>(async (tiers) => {
    const now = new Date();
    const steps = planImport(tiers, incoming, target, now.toISOString());
    const taken = steps.filter(
      ({ change }) => change.blocked === undefined && (selected === undefined || selected.includes(change.path))
    );
    const receipt: ImportReceipt = {
      id: newId(),
      atMs: now.getTime(),
      target,
      applied: taken.map((step) => step.change),
      skipped: steps.filter((step) => !taken.includes(step)).map((step) => step.change),
    };
    if (taken.length === 0) return { journal: [], device: null, result: receipt };

    const traces = taken.map((step) => step.trace);
    const previous = await getMeta<unknown>(LAST_IMPORT);
    const stored: StoredImport = { receipt, traces };
    await setMeta(LAST_IMPORT, stored);
    return {
      ...writesFor(tiers, traces, 'after'),
      // Nothing landed, so there is nothing new to take back, and the import
      // before this one can still be.
      abandoned: () => (previous === undefined ? deleteMeta(LAST_IMPORT) : setMeta(LAST_IMPORT, previous)),
      result: receipt,
    };
  });
}

/** This module writes the record and nothing else does, so the check is that it is one of these at all. */
function readStored(value: unknown): StoredImport | null {
  if (!isFields(value) || !isFields(value.receipt) || !Array.isArray(value.traces)) return null;
  return value as unknown as StoredImport;
}

/** The last import that changed anything, while it can still be taken back. */
export async function getLastImport(): Promise<ImportReceipt | null> {
  return readStored(await getMeta<unknown>(LAST_IMPORT))?.receipt ?? null;
}

export type ImportUndo = {
  /**
   *  - `undone`  — everything it changed is back as it was;
   *  - `partial` — some of it had been changed again since, and was left alone;
   *  - `stale`   — all of it had;
   *  - `nothing` — there is no import to take back.
   */
  status: 'undone' | 'partial' | 'stale' | 'nothing';
  restored: string[];
  kept: string[];
};

/**
 * Take the last import back, one unit at a time, wherever it still stands.
 *
 * A setting the owner — or another device — has changed since the import is not
 * the import's any more. It is left exactly as it is and named in `kept`.
 */
export async function undoLastImport(): Promise<ImportUndo> {
  const stored = readStored(await getMeta<unknown>(LAST_IMPORT));
  if (stored === null) return { status: 'nothing', restored: [], kept: [] };

  const undo = await amendProfile<ImportUndo>(async (tiers) => {
    const standing = stored.traces.filter((trace) => standsAt(tiers, trace, 'after'));
    const kept = stored.traces
      .filter((trace) => !standing.includes(trace) && !standsAt(tiers, trace, 'before'))
      .map((trace) => trace.path);
    const status = kept.length === 0 ? 'undone' : standing.length === 0 ? 'stale' : 'partial';
    return {
      ...writesFor(tiers, standing, 'before'),
      // A record the import saved out of the private tier is on its way back in.
      deviceFirst: true,
      result: { status, restored: standing.map((trace) => trace.path), kept },
    };
  });
  if (undo.status !== 'stale') await deleteMeta(LAST_IMPORT);
  return undo;
}

// ============================================================================
// Out again
// ============================================================================

/**
 * The current profile in the file's own terms: what the owner chose, and not
 * the defaults that fill in around it.
 *
 * Both tiers together, since it describes what applies here. A context that is
 * over is left out, whether the owner ended it or its last day passed: it no
 * longer applies, and a file that carried an ended one would start it again on
 * the next device that read it.
 */
export async function currentSettings(): Promise<SettingsFile> {
  const tiers = await readTiers();
  const prefs = overlaidPrefs(tiers);
  const settings: SettingsFile = { format: SETTINGS_FORMAT, version: SETTINGS_VERSION };

  if (prefs.timeZone !== null) settings.timeZone = prefs.timeZone;
  if (Object.keys(prefs.labels).length > 0) settings.labels = prefs.labels;
  const tables = TABLES.filter(([, field]) => Object.keys(prefs[field]).length > 0);
  if (tables.length > 0) settings.mappings = Object.fromEntries(tables.map(([name, field]) => [name, prefs[field]]));
  if (prefs.workMorning !== null) settings.workMorning = prefs.workMorning;
  if (prefs.openContextFadeDays !== null) settings.openContextFadeDays = prefs.openContextFadeDays;
  if (typeof prefs.weekStart === 'number') settings.weekStart = prefs.weekStart;
  if (prefs.weights) settings.weights = prefs.weights;

  const goals = rowsIn(tiers, 'goals', toGoalRow).map(settingsGoalOf);
  if (goals.length > 0) settings.goals = goals;

  const now = Date.now();
  const contexts = rowsIn(tiers, 'contexts', toContextRow)
    .filter((row) => row.endedAt === null && (row.endAt === null || Date.parse(row.endAt) > now))
    // Two devices can each move one end of a context, offline, and meet at one
    // that ends before it starts. It applies on no day, so there is nothing to say.
    .filter((row) => row.endDay === null || row.endDay >= row.startDay)
    .map(({ id, label, heading, startDay, endDay, zone, areas, window, effect, strength, pinned }): SettingsContext => ({
      id, label, heading, startDay, endDay, zone, areas, window, effect, strength, pinned,
    }));
  if (contexts.length > 0) settings.contexts = contexts;
  return settings;
}

/**
 * A goal as the file states it, whole: what it does not have is a `null` and
 * not an omission, so that bringing the file back later puts the goal exactly
 * here, and not here plus whatever it has been given since.
 */
function settingsGoalOf(row: GoalRow): SettingsGoal {
  const { id, area, kind, text, cadence, limit, window, counts, intentionYear, active } = row;
  return {
    id, area, kind, text,
    cadence: cadence && { ...cadence, unit: cadence.unit ?? null },
    limit: limit && { ...limit, unit: limit.unit ?? null, cap: limit.cap ?? null },
    window, counts, intentionYear, active,
    ...(Object.fromEntries(HABIT_KEYS.map((key) => [key, row[key] ?? null])) as SettingsHabit),
  };
}

/** Every readable record of one kind, once per id, the journal's where both tiers hold it. */
function rowsIn<Row extends { id: string }>(
  tiers: Tiers,
  kind: RecordKind,
  read: (id: string, record: Fields) => Row | null
): Row[] {
  const ids = [...new Set([...Object.keys(tiers.journal[kind]), ...Object.keys(tiers.device[kind])])].sort(compareCodeUnits);
  return ids.flatMap((id) => {
    const holder = holderOf(tiers, kind, id);
    const row = holder === null ? null : read(id, tiers[holder][kind][id]);
    return row === null ? [] : [row];
  });
}

/**
 * The current profile as a settings file, ready to save.
 *
 * Built field by field from what the format knows, so it cannot carry a token,
 * a key, a note or anything else that lives in the same database.
 */
export async function exportSettings(): Promise<string> {
  return `${JSON.stringify(await currentSettings(), null, 2)}\n`;
}
