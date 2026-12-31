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

import { DEFAULT_AREA_LABELS, DEFAULT_OPEN_CONTEXT_FADE_DAYS, AREAS, isArea } from '../direction/types';
import type { Area, AreaMappings, Context, DayWindow, Goal, Scope } from '../direction/types';
import { deviceTimeZone } from '../lib/calendar';
import { deleteMeta, getMeta, setMeta } from '../lib/db';
import {
  canonicalAreas,
  EFFECTS,
  GOAL_KINDS,
  isFields,
  isLocalDay,
  isTimeZone,
  oneOf,
  PER,
  prefsFieldsOf,
  STRENGTHS,
  toContextRow,
  toGoalRow,
} from '../lib/directionRows';
import type { ContextRow, DirectionPrefsRow, Fields, GoalRow } from '../lib/directionRows';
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
  sameValue,
  TABLES,
  withKey,
  withoutRecord,
  withRecord,
} from './direction';
import type { PrefsFields, ProfileTier, RecordKind, Tiers } from './direction';

// ============================================================================
// The format
// ============================================================================

export const SETTINGS_FORMAT = 'meridian.settings';
export const SETTINGS_VERSION = 1;

/** Longer than any settings a person writes, short enough to refuse a wrong file unread. */
export const SETTINGS_MAX_CHARS = 100_000;

const MAX_NAME = 60;
const MAX_WORDS = 500;
const MAX_ID = 120;
const MAX_ENTRIES = 500;
const MAX_RECORDS = 200;
const MAX_PARTS = 12;
const MAX_RATE = 1000;
const MAX_FADE_DAYS = 366;
const MINUTES_PER_DAY = 1440;
const DAYS_PER_WEEK = 7;

/** Reported at most this many at a time. Past it, the file is not nearly right. */
const MAX_ISSUES = 25;

export type SettingsGoal = {
  id: string;
  area: Area;
  kind: Goal['kind'];
  text: string;
  cadence: NonNullable<Goal['cadence']> | null;
  limit: NonNullable<Goal['limit']> | null;
  window: DayWindow | null;
  counts: NonNullable<Goal['counts']> | null;
  intentionYear: number | null;
  active: boolean;
};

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
  goals?: SettingsGoal[];
  contexts?: SettingsContext[];
};

/** One thing wrong with a file. `path` is empty when it is the file itself. */
export type SettingsIssue = { path: string; message: string };

export type SettingsParse =
  /** `ignored`: the paths of fields this build does not know. Never stored, never acted on. */
  | { ok: true; settings: SettingsFile; ignored: string[] }
  | { ok: false; errors: SettingsIssue[]; ignored: string[] };

// ============================================================================
// Reading a file
// ============================================================================

/**
 * Collects what is wrong and what was not recognised, so one pass over the file
 * tells the owner everything at once. A failed read answers `undefined`; the
 * caller carries on to find the next problem, and nothing is returned at the
 * end unless there were none.
 */
class Reading {
  readonly errors: SettingsIssue[] = [];
  readonly ignored: string[] = [];

  fail(path: string, message: string): undefined {
    if (this.errors.length < MAX_ISSUES) this.errors.push({ path, message });
    return undefined;
  }

  /** An object, with everything outside `known` reported by path. `null` accepts any key. */
  object(value: unknown, path: string, known: readonly string[] | null): Fields | undefined {
    if (!isFields(value)) return this.fail(path, 'must be an object');
    if (known !== null) {
      for (const key of Object.keys(value)) if (!known.includes(key)) this.ignored.push(within(path, key));
    }
    return value;
  }

  text(value: unknown, path: string, max: number): string | undefined {
    if (typeof value !== 'string') return this.fail(path, 'must be text');
    const words = value.trim();
    if (words.length === 0) return this.fail(path, 'must not be blank');
    return words.length > max ? this.fail(path, `must be at most ${max} characters`) : words;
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

  zone(value: unknown, path: string): string | undefined {
    return isTimeZone(value) ? value : this.fail(path, 'must be a time zone this device knows, like Asia/Singapore');
  }

  list<T>(value: unknown, path: string, max: number, each: (item: unknown, path: string) => T | undefined): T[] | undefined {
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

  /** The ids in a list must tell its records apart, or a re-import could not know which is which. */
  distinct(records: readonly { id: string }[], path: string): void {
    const seen = new Set<string>();
    records.forEach(({ id }, at) => {
      if (seen.has(id)) this.fail(`${path}[${at}].id`, 'is used twice');
      seen.add(id);
    });
  }
}

function within(path: string, key: string): string {
  return path.length === 0 ? key : `${path}.${key}`;
}

/** Every value defined, narrowed; or undefined when any one of them failed to read. */
function complete<T extends Record<string, unknown>>(parts: T): { [K in keyof T]: Exclude<T[K], undefined> } | undefined {
  for (const value of Object.values(parts)) if (value === undefined) return undefined;
  return parts as { [K in keyof T]: Exclude<T[K], undefined> };
}

function readRate<K extends 'count' | 'max'>(
  reading: Reading,
  value: unknown,
  path: string,
  key: K,
  min: number
): (Record<K, number> & { per: 'day' | 'week' }) | undefined {
  const fields = reading.object(value, path, [key, 'per']);
  if (fields === undefined) return undefined;
  const amount = reading.whole(fields[key], within(path, key), min, MAX_RATE);
  const per = reading.choice(fields.per, within(path, 'per'), PER);
  if (amount === undefined || per === undefined) return undefined;
  return { [key]: amount, per } as Record<K, number> & { per: 'day' | 'week' };
}

function readCounts(reading: Reading, value: unknown, path: string): SettingsGoal['counts'] | undefined {
  const names = ['activities', 'habits', 'domains'] as const;
  const fields = reading.object(value, path, names);
  if (fields === undefined) return undefined;
  const counts: NonNullable<SettingsGoal['counts']> = {};
  let sound = true;
  for (const name of names) {
    if (fields[name] === undefined) continue;
    const tags = reading.list(fields[name], within(path, name), MAX_ENTRIES, (item, at) => reading.text(item, at, MAX_ID));
    if (tags === undefined) sound = false;
    else if (tags.length > 0) counts[name] = tags;
  }
  if (!sound) return undefined;
  return Object.keys(counts).length > 0 ? counts : null;
}

const GOAL_KEYS = ['id', 'area', 'kind', 'text', 'cadence', 'limit', 'window', 'counts', 'intentionYear', 'active'];

function readGoal(reading: Reading, value: unknown, path: string): SettingsGoal | undefined {
  const fields = reading.object(value, path, GOAL_KEYS);
  if (fields === undefined) return undefined;
  const at = (key: string) => within(path, key);
  const kind = reading.choice(fields.kind, at('kind'), GOAL_KINDS);
  const goal = complete({
    id: reading.text(fields.id, at('id'), MAX_ID),
    area: reading.choice(fields.area, at('area'), AREAS),
    kind,
    text: reading.text(fields.text, at('text'), MAX_WORDS),
    cadence: reading.optional(fields.cadence, (v) => readRate(reading, v, at('cadence'), 'count', 1)),
    limit: reading.optional(fields.limit, (v) => readRate(reading, v, at('limit'), 'max', 0)),
    window: reading.optional(fields.window, (v) => reading.window(v, at('window'))),
    counts: reading.optional(fields.counts, (v) => readCounts(reading, v, at('counts'))),
    intentionYear: reading.optional(fields.intentionYear, (v) => reading.whole(v, at('intentionYear'), 1900, 2200)),
    active: reading.flag(fields.active, at('active'), true),
  });
  if (kind === 'limit' && isFields(fields.cadence)) return reading.fail(at('cadence'), 'does not belong on a limit: it is a ceiling, not a target');
  if (kind !== undefined && kind !== 'limit' && isFields(fields.limit)) return reading.fail(at('limit'), 'belongs only on a goal of kind limit');
  return goal;
}

const CONTEXT_KEYS = [
  'id', 'label', 'heading', 'startDay', 'endDay', 'zone', 'areas', 'window', 'effect', 'strength', 'pinned',
];

function readContext(reading: Reading, value: unknown, path: string): SettingsContext | undefined {
  const fields = reading.object(value, path, CONTEXT_KEYS);
  if (fields === undefined) return undefined;
  const at = (key: string) => within(path, key);
  const context = complete({
    id: reading.text(fields.id, at('id'), MAX_ID),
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
      id: reading.text(part.id, within(where, 'id'), MAX_ID),
      label: reading.text(part.label, within(where, 'label'), MAX_NAME),
    });
  };
  const lens = complete({
    enabled: reading.flag(fields.enabled, within(path, 'enabled'), true),
    window: reading.window(fields.window, within(path, 'window')),
    parts: fields.parts === undefined ? [] : reading.list(fields.parts, within(path, 'parts'), MAX_PARTS, readPart),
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
  'format', 'version', 'timeZone', 'labels', 'mappings', 'workMorning', 'openContextFadeDays', 'goals', 'contexts',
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

  const reading = new Reading();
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
  if (days.length === 0 || days.length === DAYS_PER_WEEK) return hours;
  const run = days.length > 2 && days.every((day, at) => day === days[0] + at);
  const names = days.map((day) => WEEKDAYS[day - 1]);
  return `${hours}, ${run ? `${names[0]}–${names[names.length - 1]}` : names.join(' ')}`;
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
    ['cadence', goal.cadence === null ? null : `at least ${goal.cadence.count} per ${goal.cadence.per}`],
    ['limit', goal.limit === null ? null : `at most ${goal.limit.max} per ${goal.limit.per}`],
    ['window', goal.window === null ? null : windowWords(goal.window)],
    ['tags', counts.length === 0 ? null : `counts ${counts.join(', ')}`],
    ['year', goal.intentionYear === null ? null : `intention for ${goal.intentionYear}`],
    ['pause', goal.active ? null : 'paused'],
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
  const beneath = saved === undefined ? fallback : saved;
  const inForce = here === undefined ? beneath : here;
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
  const stated = fieldsOf(next) as Fields;

  if (holder === null || existing === null) {
    return {
      change: { path, label: unit.label(next), before: null, after: allWords(unit.pieces(next)) },
      trace: { path, leaves: [], records: [{ tier: target, kind, id, before: null, after: stated }] },
    };
  }

  const had = fieldsOf(existing) as Fields;
  const after = changedFields(stated, had) as Fields;
  const moved = Object.keys(after).length > 0;
  const words = movedWords(unit.pieces(existing), unit.pieces(next));
  const label = unit.label(existing);

  if (holder === target) {
    if (!moved) return null;
    const before = Object.fromEntries(Object.keys(after).map((field) => [field, had[field]]));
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
  const names: Names = { ...DEFAULT_AREA_LABELS, ...current.labels };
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
      words: (value) => `${String(value ?? DEFAULT_OPEN_CONTEXT_FADE_DAYS)} days`,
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
      const fields = fieldsOf<{ id: string }>(row) as Fields;
      // A record this made from nothing must be exactly as it was made: anything
      // the owner has done to it since makes it theirs. One that was already
      // there is judged only on the fields that moved.
      return record[other] === null
        ? sameValue(fields, expected)
        : Object.keys(expected).every((key) => sameValue(fields[key], expected[key]));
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
  for (const [name, field] of TABLES) prefs[field] = settings.mappings?.[name] ?? {};
  return {
    journal: {
      prefs,
      goals: Object.fromEntries((settings.goals ?? []).map((goal) => [goal.id, fieldsOf(nextGoalRow(goal.id, goal, null, nowIso))])),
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
  const previous = await getMeta<unknown>(LAST_IMPORT);
  try {
    return await amendProfile(async (tiers) => {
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
      const stored: StoredImport = { receipt, traces };
      await setMeta(LAST_IMPORT, stored);
      return { ...writesFor(tiers, traces, 'after'), result: receipt };
    });
  } catch (error) {
    // Nothing landed, so there is nothing new to take back.
    const putBack = previous === undefined ? deleteMeta(LAST_IMPORT) : setMeta(LAST_IMPORT, previous);
    await putBack.catch(() => undefined);
    throw error;
  }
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
 * Both tiers together, since it describes what applies here. A context the
 * owner has ended is left out — it no longer applies, and a file that carried
 * it would start it again on the next device that read it.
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

  const goals = rowsIn(tiers, 'goals', toGoalRow).map(
    ({ id, area, kind, text, cadence, limit, window, counts, intentionYear, active }): SettingsGoal => ({
      id, area, kind, text, cadence, limit, window, counts, intentionYear, active,
    })
  );
  if (goals.length > 0) settings.goals = goals;

  const contexts = rowsIn(tiers, 'contexts', toContextRow)
    .filter((row) => row.endedAt === null)
    .map(({ id, label, heading, startDay, endDay, zone, areas, window, effect, strength, pinned }): SettingsContext => ({
      id, label, heading, startDay, endDay, zone, areas, window, effect, strength, pinned,
    }));
  if (contexts.length > 0) settings.contexts = contexts;
  return settings;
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
