/**
 * Direction service — what the owner has said about how they want to live, and
 * the one command Now can run and take back.
 *
 * **Two tiers.** A profile record lives in exactly one of two places, and the
 * owner chooses which:
 *
 *   - `journal` — ordinary entities, written through `commit`, backed up and
 *     synced like everything else in the app;
 *   - `device`  — one record in the IndexedDB `meta` store, under
 *     `direction:profile`. `meta` is never journalled, so a private settings
 *     import can shape this device without a word of it reaching the data repo.
 *
 * Nothing crosses between them as a side effect. A save whose scope disagrees
 * with where the record already lives is refused rather than obeyed, because
 * both ways of obeying it are wrong: writing to the journal would publish
 * something the owner kept private, and writing beside it would be a save that
 * changes nothing on screen. `moveGoal`, `moveContext` and `movePreferences`
 * are the only crossings, and they exist to be called on purpose.
 *
 * Both tiers hold the same record shapes and are read by the same validators
 * (`lib/directionRows.ts`), so a profile means the same thing wherever it is
 * kept.
 *
 * **Only what changed is written.** Field-level last-writer-wins is the merge
 * unit between two devices; a save that rewrote every field would silently
 * undo the other device's edit to a field this owner never touched. A save
 * that changes nothing writes nothing at all — no event, no backup, no noise.
 */

import { WORK_MORNING_ID } from '../direction/morning';
import type { HabitFields, HabitSources, Importance, Per, Unit } from '../direction/habitTypes';
import { DEFAULT_AREA_LABELS, DEFAULT_OPEN_CONTEXT_FADE_DAYS, AREAS, isArea } from '../direction/types';
import type {
  Area,
  AreaMappings,
  Commitment,
  Context,
  DayWindow,
  Goal,
  LastCommand,
  Preferences,
  Profile,
  Provenance,
  Scope,
  Stance,
  WorkMorning,
} from '../direction/types';
import { readPayload } from '../exchange/envelope';
import { queued } from '../lib/async';
import { dayKey, deviceTimeZone } from '../lib/calendar';
import { deleteMeta, getMeta, setMeta } from '../lib/db';
import {
  goalFieldsOf,
  canonicalAreas,
  DIRECTION_PREFS_ID,
  EFFECTS,
  GOAL_KINDS,
  IMPORTANCES,
  isCap,
  isFields,
  isLocalDay,
  isTimeZone,
  MAX_ALIASES,
  MAX_MORNING_PARTS,
  MAX_NAME,
  MAX_UNIT,
  MAX_WORDS,
  MAX_YEAR,
  MIN_YEAR,
  oneOf,
  prefsFieldsOf,
  readAreaReportRows,
  readExchangeRows,
  SOURCES,
  STANCES,
  STRENGTHS,
  toAreaLinkRow,
  toAreaReportRow,
  toCadence,
  toContextRow,
  toCounts,
  toDayWindow,
  toDirectionPrefsRow,
  toFadeDays,
  toGoalRow,
  toLimit,
  toMeasure,
  toSources,
  toWeekday,
  toWeekdays,
  toWeights,
} from '../lib/directionRows';
import type {
  AreaLinkRow,
  AreaMapRow,
  AreaReportRow,
  ContextRow,
  DirectionPrefsRow,
  ExchangeRow,
  Fields,
  GoalRow,
} from '../lib/directionRows';
import { commit, ENTITY, hydrate, newId, readTowerItemRows, recordsOf, resetSession } from '../lib/entities';
import type { EventDraft, TowerItemRow } from '../lib/entities';
import { startOfLocalDayMs } from '../lib/ledger';
import { compareCodeUnits } from '../lib/order';
import { scheduleFlush } from '../lib/sync';
import type { TowerStatus } from '../types';
import { addDays } from '../utils/dates';

// ============================================================================
// Errors
// ============================================================================

/**
 *  - `invalid` — the input is not something that can be saved, and why;
 *  - `missing` — the record named is not there;
 *  - `scope`   — it lives in the other tier, and crossing is an explicit call.
 */
export type DirectionErrorKind = 'invalid' | 'missing' | 'scope';

/**
 * Every refusal this module raises itself. The message names the field and the
 * rule, never the value: these are the owner's private words, and an error
 * message is the one string that ends up in a console.
 */
export class DirectionError extends Error {
  kind: DirectionErrorKind;

  constructor(kind: DirectionErrorKind, message: string) {
    super(message);
    this.name = 'DirectionError';
    this.kind = kind;
  }
}

function invalid(message: string): DirectionError {
  return new DirectionError('invalid', message);
}

// ============================================================================
// Inputs
// ============================================================================

/*
 * One convention across every input: a field left out (or `undefined`) is not
 * being changed, and `null` clears it. The same meaning those two carry in a
 * journal event.
 */

export type PreferencesPatch = {
  /** An IANA zone, or null to follow whichever device is asking. */
  timeZone?: string | null;
  /** Only the areas named are renamed. Null, or blank, gives one its own name back. */
  labels?: Partial<Record<Area, string | null>>;
  /** Each table given is the WHOLE table as it should now read. A table left out is untouched. */
  mappings?: Partial<AreaMappings>;
  workMorning?: WorkMorning | null;
  /** Null returns to the documented default. */
  openContextFadeDays?: number | null;
  /** ISO weekday the owner's week starts on, 1 = Monday … 7 = Sunday. Null returns to Monday. */
  weekStart?: number | null;
  /** What each importance counts for inside an area: the whole table, or null for the app's own values. */
  weights?: Partial<Record<Importance, number>> | null;
};

/** Where a record came from. `atMs` defaults to now. */
export type ProvenanceInput = { source?: Provenance['source']; ref?: string | null; atMs?: number };

/**
 * `area`, `kind` and `text` are required to create a goal, and optional when `id` names one that exists.
 *
 * A cadence and a limit are given whole, with one exception: a `unit` or a
 * `cap` left out is not being changed, like any other field here, and `null`
 * takes it off. A form or a file from before there were units says "3 a week"
 * about a goal that counts hours, and that must not turn hours into times.
 */
export type GoalInput = {
  id?: string;
  area?: Area;
  kind?: Goal['kind'];
  text?: string;
  cadence?: { count: number; per: Per; unit?: Unit | null } | null;
  limit?: { max: number; per: Per; unit?: Unit | null; cap?: number | null } | null;
  window?: DayWindow | null;
  counts?: Goal['counts'] | null;
  intentionYear?: number | null;
  active?: boolean;
  provenance?: ProvenanceInput;
  /** A short name for a row. Blank is none. */
  name?: string | null;
  /** The whole list as it should now read. */
  aliases?: string[] | null;
  importance?: Importance | null;
  /** ISO weekdays it is asked on. All seven, or null, is every day. */
  days?: number[] | null;
  measure?: Goal['measure'] | null;
  /** True: doing it is the whole of it. False, or null, takes that back. */
  outcome?: boolean | null;
  sources?: HabitSources | null;
  /** The first local day it is asked. */
  startDay?: string | null;
};

/** `label`, `startDay` and `effect` are required to create a context. Local days in; instants are computed. */
export type ContextInput = {
  id?: string;
  label?: string;
  heading?: string | null;
  startDay?: string;
  /** The LAST included day. "Through Monday" is that Monday. Null = open-ended. */
  endDay?: string | null;
  /** The zone the days are chosen in. Defaults to the profile's. */
  zone?: string;
  areas?: Area[];
  window?: DayWindow | null;
  effect?: Context['effect'];
  strength?: Context['strength'];
  pinned?: boolean;
  provenance?: ProvenanceInput;
};

export type AreaLinkPatch = {
  /** An empty list is an answer — this supports none of them — and outranks the mapping tables. */
  areas?: Area[];
  dueAtMs?: number | null;
  estimateMin?: number | null;
  pinned?: boolean;
};

export type AreaReportInput = {
  /**
   * Give one to make accepting the same proposal twice a no-op. Left out,
   * every call is its own report: two things said are two things said.
   */
  id?: string;
  /** A morning mark with no areas named is a Work report; a stance with none is about the day. */
  areas?: Area[];
  stance?: Stance | null;
  /** A `MorningPart` id, or `all`. */
  morningPart?: string | null;
  /** The local day it is about. Defaults to the day of `atMs` in the profile's zone. */
  day?: string;
  atMs: number;
  /** The owner's own words. Stored, shown, never parsed. */
  note?: string | null;
  sourceRef?: string | null;
};

// ============================================================================
// The two tiers
// ============================================================================

/** Device-local, never journalled. See `MetaKey` in `lib/db.ts`. */
const DEVICE_PROFILE = 'direction:profile' as const;
const LAST_COMMAND = 'direction:lastCommand' as const;

/** Bumped only if the stored shape stops being readable as this one. */
const DEVICE_PROFILE_VERSION = 1;

type Records = Readonly<Record<string, Fields>>;

/** One tier's records exactly as stored — the same three buckets, wherever they are kept. */
export type ProfileTier = { prefs: Fields; goals: Records; contexts: Records };

export type RecordKind = 'goals' | 'contexts';

export const ENTITY_OF: Readonly<Record<RecordKind, string>> = { goals: ENTITY.goal, contexts: ENTITY.context };
const NOUN_OF: Readonly<Record<RecordKind, string>> = { goals: 'goal', contexts: 'context' };

/**
 * Every read-decide-write in this module runs one at a time.
 *
 * A double tap is two calls in the same tick. Both would read the item as
 * open, and both would write a completion; both would read a context as
 * running, and both would end it. Queued, the second one reads what the first
 * one did.
 */
const serialize = queued();

function recordsIn(value: unknown): Records {
  if (!isFields(value)) return {};
  const kept: Array<[string, Fields]> = [];
  for (const [id, record] of Object.entries(value)) if (isFields(record)) kept.push([id, record]);
  return Object.fromEntries(kept);
}

/** The device-only tier. Anything unreadable in it reads as nothing there. */
export async function readDeviceTier(): Promise<ProfileTier> {
  const stored = await getMeta<unknown>(DEVICE_PROFILE);
  const value: Fields = isFields(stored) ? stored : {};
  return {
    prefs: isFields(value.prefs) ? value.prefs : {},
    goals: recordsIn(value.goals),
    contexts: recordsIn(value.contexts),
  };
}

function isEmptyTier(tier: ProfileTier): boolean {
  return [tier.prefs, tier.goals, tier.contexts].every((bucket) => Object.keys(bucket).length === 0);
}

/** Replace the device tier. An emptied one is removed, so nothing private is left behind to find. */
async function writeDeviceTier(tier: ProfileTier): Promise<void> {
  if (isEmptyTier(tier)) await deleteMeta(DEVICE_PROFILE);
  else await setMeta(DEVICE_PROFILE, { version: DEVICE_PROFILE_VERSION, ...tier });
  for (const listener of Array.from(deviceTierListeners)) {
    try {
      listener();
    } catch {
      // The write has happened. A listener's failure is the listener's.
    }
  }
}

const deviceTierListeners = new Set<() => void>();

/**
 * Be told whenever the device-only tier has been written. The session announces
 * what the journal holds (`subscribeSession`), and this tier is in no journal.
 */
export function subscribeDeviceTier(listener: () => void): () => void {
  deviceTierListeners.add(listener);
  return () => {
    deviceTierListeners.delete(listener);
  };
}

/** The journal's tier, read off the session. Only meaningful straight after `hydrate`. */
function journalTier(): ProfileTier {
  return {
    prefs: recordsOf(ENTITY.directionPrefs)[DIRECTION_PREFS_ID] ?? {},
    goals: recordsOf(ENTITY.goal),
    contexts: recordsOf(ENTITY.context),
  };
}

export type Tiers = { journal: ProfileTier; device: ProfileTier };

/**
 * Both tiers, consistently.
 *
 * The device read comes FIRST and `hydrate` last, with nothing awaited after
 * it. A background pull drops the session whenever it lands; an await between
 * hydrating and reading is a window in which every bucket reads empty, and the
 * owner's whole profile would vanish for one frame.
 */
async function loadTiers(): Promise<Tiers> {
  const device = await readDeviceTier();
  await hydrate();
  return { journal: journalTier(), device };
}

/** Record drafts in the journal and ask for a push. The debounce collapses a burst. */
async function commitAndFlush(drafts: EventDraft[]): Promise<void> {
  if (drafts.length === 0) return;
  await commit(drafts);
  scheduleFlush();
}

export function withRecord(tier: ProfileTier, kind: RecordKind, id: string, fields: Fields): ProfileTier {
  return { ...tier, [kind]: { ...tier[kind], [id]: { ...tier[kind][id], ...fields } } };
}

export function withoutRecord(tier: ProfileTier, kind: RecordKind, id: string): ProfileTier {
  return { ...tier, [kind]: withoutKey(tier[kind], id) };
}

/** What one decision over the whole profile calls for. */
export type Amendment<T> = {
  /** Every draft goes in ONE commit. */
  journal: EventDraft[];
  /** The device tier as it should now read, or null to leave it alone. */
  device: ProfileTier | null;
  /**
   * Which tier is written first when both are. The journal, unless something is
   * on its way INTO the device tier: the destination always comes first, so that
   * a crash between the two leaves a record in both places and never in neither.
   */
  deviceFirst?: boolean;
  /** Run when not one of these writes landed, to put back anything stored ahead of them. */
  abandoned?: () => Promise<void>;
  result: T;
};

/**
 * One decision over the whole profile, and the writes it calls for.
 *
 * For a change that touches many records at once — a settings import, taking one
 * back, accepting something from an assistant. `decide` is handed both tiers
 * held still, in the same queue as every other write here.
 *
 * It may await, so that whatever has to be durable first — the way back — can
 * be stored before the first write. It must not write either tier itself, and
 * it must not call anything else in this module that does: they share a queue,
 * and it would be waiting for itself.
 */
export async function amendProfile<T>(decide: (tiers: Tiers) => Promise<Amendment<T>>): Promise<T> {
  return serialize(async () => {
    const { journal, device, deviceFirst, abandoned, result } = await decide(await loadTiers());
    const writes: (() => Promise<void>)[] = [];
    if (journal.length > 0) writes.push(() => commitAndFlush(journal));
    if (device !== null) writes.push(() => writeDeviceTier(device));
    if (deviceFirst) writes.reverse();

    let landed = 0;
    try {
      for (const write of writes) {
        await write();
        landed += 1;
      }
    } catch (error) {
      if (landed === 0) await abandoned?.().catch(() => undefined);
      throw error;
    }
    return result;
  });
}

// ============================================================================
// Values
// ============================================================================

/** Structural equality over JSON-shaped values. Key order does not matter; list order does. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, at) => sameValue(item, b[at]));
  }
  if (!isFields(a) || !isFields(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
  );
}

/** The fields of `next` that differ from what is there now. */
export function changedFields<T extends Fields>(next: T, current: Fields): Partial<T> {
  const changed = Object.entries(next).filter(([key, value]) => !sameValue(value, current[key]));
  return Object.fromEntries(changed) as Partial<T>;
}

function isoOf(ms: number, what: string): string {
  if (!Number.isFinite(ms)) throw invalid(`${what} is not an instant`);
  return new Date(ms).toISOString();
}

/** Trimmed, and short enough to be exported and read back. Blank is the caller's to rule on. */
function checkedWords(text: string, max: number, what: string): string {
  if (typeof text !== 'string') throw invalid(`${what} is not text`);
  const words = text.trim();
  if (words.length > max) throw invalid(`${what} is longer than ${max} characters`);
  return words;
}

/** `value` when given, else `fallback`. `undefined` is "not being changed". */
function given<T>(value: T | undefined, fallback: T): T {
  return value === undefined ? fallback : value;
}

/** A structured part the caller supplied: null clears, and one that does not validate is refused by name. */
function checked<T>(value: unknown, read: (value: unknown) => T | null, what: string): T | null {
  if (value === null) return null;
  const parsed = read(value);
  if (parsed === null) throw invalid(`${what} is not valid`);
  return parsed;
}

function checkedAreas(areas: readonly unknown[], what: string): Area[] {
  if (!Array.isArray(areas) || !areas.every(isArea)) throw invalid(`${what} names something that is not an area`);
  return canonicalAreas(areas);
}

/** A window on no weekday at all applies never. Refused, since reading it back would mean every day. */
function checkedWindow(window: DayWindow | null, what: string): DayWindow | null {
  if (window !== null && Array.isArray(window.days) && window.days.length === 0) {
    throw invalid(`${what} names no day of the week`);
  }
  return checked(window, toDayWindow, what);
}

// ============================================================================
// Rows -> domain
// ============================================================================

export function toGoal(row: GoalRow, scope: Scope): Goal {
  const goal: Goal = {
    id: row.id,
    area: row.area,
    kind: row.kind,
    text: row.text,
    active: row.active,
    scope,
    provenance: provenanceOf(row.source, row.sourceRef, row.at),
  };
  if (row.cadence !== null) goal.cadence = row.cadence;
  if (row.limit !== null) goal.limit = row.limit;
  if (row.window !== null) goal.window = row.window;
  if (row.counts !== null) goal.counts = row.counts;
  if (row.intentionYear !== null) goal.intentionYear = row.intentionYear;
  return Object.assign(goal, habitFieldsOf(row));
}

/** Everything `HabitFields` can hold, so that one place says which fields those are. */
const HABIT_FIELDS: readonly (keyof HabitFields)[] = [
  'name', 'aliases', 'importance', 'days', 'measure', 'outcome', 'sources', 'startDay',
];

/** The habit fields a row or a goal carries. None that it does not. */
function habitFieldsOf(from: HabitFields): HabitFields {
  return Object.fromEntries(HABIT_FIELDS.flatMap((key) => (from[key] === undefined ? [] : [[key, from[key]]])));
}

export function toContext(row: ContextRow, scope: Scope): Context {
  const context: Context = {
    id: row.id,
    label: row.label,
    startMs: Date.parse(row.startAt),
    zone: row.zone,
    startDay: row.startDay,
    areas: row.areas,
    effect: row.effect,
    strength: row.strength,
    pinned: row.pinned,
    affirmedAtMs: Date.parse(row.affirmedAt),
    scope,
    provenance: provenanceOf(row.source, row.sourceRef, row.createdAt),
  };
  if (row.heading !== null) context.heading = row.heading;
  if (row.endAt !== null) context.endMs = Date.parse(row.endAt);
  if (row.endDay !== null) context.endDay = row.endDay;
  if (row.window !== null) context.window = row.window;
  if (row.endedAt !== null) context.endedAtMs = Date.parse(row.endedAt);
  return context;
}

function provenanceOf(source: Provenance['source'], ref: string | null, at: string): Provenance {
  const provenance: Provenance = { source, atMs: Date.parse(at) };
  if (ref !== null) provenance.ref = ref;
  return provenance;
}

function toPreferences(row: DirectionPrefsRow): Preferences {
  const preferences: Preferences = {
    timeZone: row.timeZone ?? deviceTimeZone(),
    labels: { ...DEFAULT_AREA_LABELS, ...row.labels },
    mappings: {
      domains: row.mapDomains,
      activities: row.mapActivities,
      calendars: row.mapCalendars,
      habits: row.mapHabits,
    },
    workMorning: row.workMorning,
    openContextFadeDays: row.openContextFadeDays ?? DEFAULT_OPEN_CONTEXT_FADE_DAYS,
  };
  if (typeof row.weekStart === 'number') preferences.weekStart = row.weekStart;
  if (row.weights !== undefined && row.weights !== null) preferences.weights = row.weights;
  return preferences;
}

/** The four mapping tables: where each lives on a row, and what the domain calls it. */
export const TABLES = [
  ['domains', 'mapDomains'],
  ['activities', 'mapActivities'],
  ['calendars', 'mapCalendars'],
  ['habits', 'mapHabits'],
] as const;

/**
 * One preferences row out of both tiers: the device's word over the journal's,
 * leaf by leaf.
 *
 * Leaf by leaf and not field by field for the two fields that are tables. A
 * device that renamed Work has said nothing about Family, and a private
 * calendar mapped on this phone must not hide the mappings the journal holds.
 */
export function overlaidPrefs(tiers: Tiers): DirectionPrefsRow {
  const base = toDirectionPrefsRow(DIRECTION_PREFS_ID, tiers.journal.prefs);
  const local = prefsFieldsOf(tiers.device.prefs);
  const merged: DirectionPrefsRow = { ...base, ...local, labels: { ...base.labels, ...local.labels } };
  for (const [, field] of TABLES) merged[field] = { ...base[field], ...local[field] };
  return merged;
}

/** Union by id; the journal's record wins an id both tiers hold. */
function unionOf<Row, T extends { id: string }>(
  tiers: Tiers,
  kind: RecordKind,
  read: (id: string, record: Fields) => Row | null,
  map: (row: Row, scope: Scope) => T
): T[] {
  const byId = new Map<string, T>();
  for (const scope of ['device', 'journal'] as const) {
    for (const [id, record] of Object.entries(tiers[scope][kind])) {
      const row = read(id, record);
      if (row !== null) byId.set(id, map(row, scope));
    }
  }
  return [...byId.values()];
}

/**
 * Everything the owner has said, out of both tiers.
 *
 * Synchronous on purpose, so a caller that also needs the facts can read them
 * in the same breath as the profile (see `loadTiers`).
 */
export function profileFrom(device: ProfileTier): Profile {
  const tiers: Tiers = { journal: journalTier(), device };
  return {
    preferences: toPreferences(overlaidPrefs(tiers)),
    goals: unionOf(tiers, 'goals', toGoalRow, toGoal).sort(
      (a, b) =>
        AREAS.indexOf(a.area) - AREAS.indexOf(b.area) ||
        a.provenance.atMs - b.provenance.atMs ||
        compareCodeUnits(a.id, b.id)
    ),
    contexts: unionOf(tiers, 'contexts', toContextRow, toContext).sort(
      (a, b) => a.startMs - b.startMs || compareCodeUnits(a.id, b.id)
    ),
  };
}

export async function getProfile(): Promise<Profile> {
  const device = await readDeviceTier();
  await hydrate();
  return profileFrom(device);
}

// ============================================================================
// Preferences
// ============================================================================

export type PrefsFields = Partial<Omit<DirectionPrefsRow, 'id'>>;

/** What saving a patch would write, tier by tier. `undefined` in `device` drops that override. */
type PrefsPlan = { journal: PrefsFields; device: Record<string, unknown> };

function checkedTable(table: unknown, what: string): AreaMapRow {
  if (!isFields(table)) throw invalid(`${what} is not a table`);
  const entries = Object.entries(table).map(([label, areas]): [string, Area[]] => {
    if (!Array.isArray(areas)) throw invalid(`${what} has an entry that is not a list of areas`);
    return [label, checkedAreas(areas, what)];
  });
  return Object.fromEntries(entries);
}

function checkedWorkMorning(lens: WorkMorning): NonNullable<DirectionPrefsRow['workMorning']> {
  const window = checkedWindow(lens.window, 'the work morning window');
  if (window === null) throw invalid('the work morning has no window');
  if (lens.parts.length > MAX_MORNING_PARTS) throw invalid(`a work morning has at most ${MAX_MORNING_PARTS} parts`);
  const ids = new Set<string>();
  const parts = lens.parts.map(({ id, label }) => {
    if (typeof id !== 'string' || id.trim().length === 0 || ids.has(id)) throw invalid('the work morning parts need distinct ids');
    const name = checkedWords(label, MAX_NAME, 'a work morning part');
    if (name.length === 0) throw invalid('a work morning part has no label');
    ids.add(id);
    return { id, label: name };
  });
  return { enabled: lens.enabled, window, parts };
}

function checkedWeights(weights: PreferencesPatch['weights']): DirectionPrefsRow['weights'] {
  if (weights === null || weights === undefined || Object.keys(weights).length === 0) return null;
  const read = toWeights(weights);
  // Entry by entry, so one that did not read must not pass for one that was not given.
  if (read === null || !sameValue(read, weights)) throw invalid('the weights are not valid');
  return read;
}

/** `record` without one key. */
export function withoutKey<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([known]) => known !== key));
}

/** `record` with one own key set, or removed when `value` is undefined. Never by assignment: a key is data. */
export function withKey<T>(record: Readonly<Record<string, T>>, key: string, value: T | undefined): Record<string, T> {
  return Object.fromEntries([
    ...Object.entries(withoutKey(record, key)),
    ...(value === undefined ? [] : [[key, value] as const]),
  ]);
}

/** An own value, or undefined. A label is data, and `constructor` is a label like any other. */
export function ownValue<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/**
 * Work out what a patch changes, against what the owner currently sees.
 *
 * Compared with the EFFECTIVE value — the two tiers already merged — because
 * that is what was on screen when the owner edited it. A caller handing back a
 * whole table edited in one place therefore publishes that one place, and not
 * the device-only entries that happened to be sitting in the same table.
 *
 * Saving a leaf to the journal drops this device's override of it. Otherwise
 * the save would land, sync everywhere, and change nothing here.
 */
function planPreferences(patch: PreferencesPatch, tiers: Tiers, scope: Scope): PrefsPlan {
  const base = toDirectionPrefsRow(DIRECTION_PREFS_ID, tiers.journal.prefs);
  const local = prefsFieldsOf(tiers.device.prefs);
  const seen = overlaidPrefs(tiers);
  const plan: PrefsPlan = { journal: {}, device: {} };

  type Scalar = 'timeZone' | 'workMorning' | 'openContextFadeDays' | 'weekStart' | 'weights';
  const scalar = <K extends Scalar>(key: K, value: DirectionPrefsRow[K]) => {
    // A field nobody ever recorded and one that was cleared both mean the
    // default, and saving the default over either is saving nothing.
    const recorded = (row: DirectionPrefsRow) => row[key] ?? null;
    if (sameValue(value, recorded(seen))) return;
    if (scope === 'device') {
      plan.device[key] = sameValue(value, recorded(base)) ? undefined : value;
      return;
    }
    if (!sameValue(value, recorded(base))) Object.assign(plan.journal, { [key]: value });
    if (local[key] !== undefined) plan.device[key] = undefined;
  };

  if (patch.timeZone !== undefined) {
    if (patch.timeZone !== null && !isTimeZone(patch.timeZone)) throw invalid('the time zone is not one this device knows');
    scalar('timeZone', patch.timeZone);
  }
  if (patch.workMorning !== undefined) {
    scalar('workMorning', patch.workMorning === null ? null : checkedWorkMorning(patch.workMorning));
  }
  if (patch.openContextFadeDays !== undefined) {
    scalar('openContextFadeDays', checked(patch.openContextFadeDays, toFadeDays, 'the fade length'));
  }
  if (patch.weekStart !== undefined) scalar('weekStart', checked(patch.weekStart, toWeekday, 'the start of the week'));
  if (patch.weights !== undefined) scalar('weights', checkedWeights(patch.weights));

  if (patch.labels !== undefined) {
    let journalLabels: Record<string, string> = base.labels;
    let deviceLabels: Record<string, string> = local.labels ?? {};
    for (const [area, wanted] of Object.entries(patch.labels)) {
      if (!isArea(area)) throw invalid('labels names something that is not an area');
      if (wanted === undefined) continue;
      const label = checkedWords(wanted ?? '', MAX_NAME, 'an area name') || DEFAULT_AREA_LABELS[area];
      if (label === (seen.labels[area] ?? DEFAULT_AREA_LABELS[area])) continue;
      if (scope === 'device') {
        const beneath = base.labels[area] ?? DEFAULT_AREA_LABELS[area];
        deviceLabels = withKey(deviceLabels, area, label === beneath ? undefined : label);
      } else {
        // Only the names the owner changed are stored, so an area left alone
        // keeps following the default this build ships.
        journalLabels = withKey(journalLabels, area, label === DEFAULT_AREA_LABELS[area] ? undefined : label);
        deviceLabels = withoutKey(deviceLabels, area);
      }
    }
    if (!sameValue(journalLabels, base.labels)) plan.journal.labels = journalLabels;
    if (!sameValue(deviceLabels, local.labels ?? {})) plan.device.labels = deviceLabels;
  }

  for (const [name, field] of TABLES) {
    const table = patch.mappings?.[name];
    if (table === undefined) continue;
    const wanted = checkedTable(table, `the ${name} table`);
    let journalTable = base[field];
    let deviceTable = local[field] ?? {};
    for (const label of new Set([...Object.keys(wanted), ...Object.keys(seen[field])])) {
      const areas = ownValue(wanted, label);
      if (sameValue(areas, ownValue(seen[field], label))) continue;
      const beneath = ownValue(base[field], label);
      if (scope === 'device') {
        // Removing here an entry the journal still holds needs an explicit
        // "supports nothing"; leaving it out would let the journal's show through.
        const override = areas ?? (beneath === undefined ? undefined : []);
        deviceTable = withKey(deviceTable, label, sameValue(override, beneath) ? undefined : override);
      } else {
        journalTable = withKey(journalTable, label, areas);
        deviceTable = withoutKey(deviceTable, label);
      }
    }
    if (!sameValue(journalTable, base[field])) plan.journal[field] = journalTable;
    if (!sameValue(deviceTable, local[field] ?? {})) plan.device[field] = deviceTable;
  }

  return plan;
}

/** The device tier's preferences after a plan: overrides set, dropped, and empty tables not kept. */
function withPrefs(tier: ProfileTier, changes: Record<string, unknown>): ProfileTier {
  let prefs: Record<string, unknown> = { ...tier.prefs };
  for (const [key, value] of Object.entries(changes)) {
    const empty = isFields(value) && Object.keys(value).length === 0;
    prefs = withKey(prefs, key, empty ? undefined : value);
  }
  return { ...tier, prefs };
}

export function prefsDraft(fields: PrefsFields): EventDraft[] {
  if (Object.keys(fields).length === 0) return [];
  return [{ entity: ENTITY.directionPrefs, entityId: DIRECTION_PREFS_ID, type: 'upsert', fields: { ...fields } }];
}

/**
 * Save the preferences named in `patch`, and only those that differ.
 *
 * Pass what is being changed rather than the whole profile back: `timeZone` in
 * particular is a real choice even when it names the zone this device is in —
 * it is the difference between following the phone and staying home.
 */
export async function savePreferences(patch: PreferencesPatch, scope: Scope): Promise<void> {
  await serialize(async () => {
    const tiers = await loadTiers();
    const plan = planPreferences(patch, tiers, scope);
    await commitAndFlush(prefsDraft(plan.journal));
    if (Object.keys(plan.device).length > 0) await writeDeviceTier(withPrefs(tiers.device, plan.device));
  });
}

/**
 * Move every preference held in the other tier into this one.
 *
 * To `journal`: this device's private names and mappings become durable, and
 * sync. To `device`: they stop applying anywhere else. The journal keeps no
 * current record of them — but it is append-only, so what was once saved there
 * stays in its history.
 */
export async function movePreferences(to: Scope): Promise<void> {
  await serialize(async () => {
    const tiers = await loadTiers();
    if (Object.keys(tiers[to === 'journal' ? 'device' : 'journal'].prefs).length === 0) return;
    const merged = fieldsOf(overlaidPrefs(tiers));
    if (to === 'journal') {
      const base = toDirectionPrefsRow(DIRECTION_PREFS_ID, tiers.journal.prefs);
      await commitAndFlush(prefsDraft(changedFields(merged, base)));
      await writeDeviceTier({ ...tiers.device, prefs: {} });
      return;
    }
    // Only the fields somebody set. Carrying the defaults across as well would
    // pin them here, over anything the journal is told later.
    const spoken = { ...prefsFieldsOf(tiers.journal.prefs), ...prefsFieldsOf(tiers.device.prefs) };
    const kept = Object.entries(merged).filter(([key]) => Object.hasOwn(spoken, key));
    // This device first: if the second step never runs, both tiers hold it and
    // nothing has been lost.
    await writeDeviceTier({ ...tiers.device, prefs: Object.fromEntries(kept) });
    await commitAndFlush([{ entity: ENTITY.directionPrefs, entityId: DIRECTION_PREFS_ID, type: 'delete' }]);
  });
}

// ============================================================================
// Goals and contexts
// ============================================================================

/** Which tier holds a readable record under this id. The journal's word first, as everywhere. */
export function holderOf(tiers: Tiers, kind: RecordKind, id: string): Scope | null {
  const read = kind === 'goals' ? toGoalRow : toContextRow;
  for (const scope of ['journal', 'device'] as const) {
    const record = ownValue(tiers[scope][kind], id);
    if (record !== undefined && read(id, record) !== null) return scope;
  }
  return null;
}

/** Refuse a save that would cross tiers without saying so. */
function assertScope(tiers: Tiers, kind: RecordKind, id: string, scope: Scope): void {
  const holder = holderOf(tiers, kind, id);
  if (holder === null || holder === scope) return;
  const noun = NOUN_OF[kind];
  const mover = kind === 'goals' ? 'moveGoal' : 'moveContext';
  throw new DirectionError(
    'scope',
    holder === 'device'
      ? `this ${noun} is kept on this device only; ${mover} saves it to the journal`
      : `this ${noun} is saved in the journal; ${mover} takes it out of there`
  );
}

/** Write a record's changed fields to its tier. Writes nothing when nothing changed. */
async function writeRecord(tiers: Tiers, kind: RecordKind, id: string, fields: Fields, scope: Scope): Promise<void> {
  if (Object.keys(fields).length === 0) return;
  if (scope === 'device') {
    await writeDeviceTier(withRecord(tiers.device, kind, id, fields));
    return;
  }
  await commitAndFlush([{ entity: ENTITY_OF[kind], entityId: id, type: 'upsert', fields: { ...fields } }]);
}

/** A row as the journal stores it: without the id, which is the entity id. */
export function fieldsOf<T extends { id: string }>(row: T): Omit<T, 'id'> {
  return Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'id')) as Omit<T, 'id'>;
}

function provenanceFields(
  input: ProvenanceInput | undefined,
  existing: { source: Provenance['source']; sourceRef: string | null; at: string } | null,
  nowIso: string
): { source: Provenance['source']; sourceRef: string | null; at: string } {
  const source = given(input?.source, existing?.source ?? 'direction');
  if (oneOf(source, SOURCES) === undefined) throw invalid('the source is not one the app knows');
  return {
    source,
    sourceRef: given(input?.ref, existing?.sourceRef ?? null),
    at: input?.atMs === undefined ? (existing?.at ?? nowIso) : isoOf(input.atMs, 'the provenance time'),
  };
}

/**
 * A cadence or a limit as it should now read.
 *
 * Its number and period are the caller's. A unit or a cap the caller says
 * nothing about is the goal's own still (see `GoalInput`). Anything said that
 * does not read is refused: the reader is lenient about what is already stored,
 * and a save is the one moment somebody is there to be told.
 */
function nextRate<T extends { unit?: Unit; cap?: number }>(
  given: { unit?: Unit | null; cap?: number | null } | null | undefined,
  existing: T | null,
  read: (value: unknown) => T | null,
  what: string
): T | null {
  if (given === undefined) return existing;
  if (given === null) return null;
  const unit = given.unit === undefined ? existing?.unit : (given.unit ?? undefined);
  const cap = given.cap === undefined ? existing?.cap : (given.cap ?? undefined);
  if (unit !== undefined && (typeof unit !== 'string' || unit.trim().length === 0 || unit.trim().length > MAX_UNIT)) {
    throw invalid(`the unit of ${what} is not valid`);
  }
  if (cap !== undefined && !isCap(cap)) throw invalid(`the cap on ${what} is not a brightness it could hold`);
  return checked({ ...given, unit: unit?.trim(), cap }, read, what);
}

/** What makes a goal a habit, as a save would leave it. Left out is unchanged; null and blank are none. */
function nextHabitFields(input: GoalInput, existing: HabitFields): HabitFields {
  const fields: HabitFields = {};
  const keep = <K extends keyof HabitFields>(key: K, value: HabitFields[K] | null) => {
    if (value !== null && value !== undefined) fields[key] = value;
  };
  const settle = <K extends keyof HabitFields>(key: K, read: (given: NonNullable<GoalInput[K]>) => HabitFields[K] | null) => {
    const given = input[key];
    if (given === undefined) keep(key, existing[key]);
    else if (given !== null) keep(key, read(given as NonNullable<GoalInput[K]>));
  };

  settle('name', (given) => checkedWords(given, MAX_NAME, 'a short name') || null);
  settle('aliases', (given) => {
    if (!Array.isArray(given)) throw invalid('the other names are not a list');
    const names = [...new Set(given.map((alias) => checkedWords(alias, MAX_NAME, 'another name')))].filter(
      (alias) => alias.length > 0
    );
    if (names.length > MAX_ALIASES) throw invalid(`a goal has at most ${MAX_ALIASES} other names`);
    return names.length === 0 ? null : names;
  });
  settle('importance', (given) => {
    if (oneOf(given, IMPORTANCES) === undefined) throw invalid('the importance is not one the app knows');
    return given;
  });
  settle('days', (given) => {
    if (!Array.isArray(given) || given.length === 0 || !given.every((day) => toWeekday(day) !== null)) {
      throw invalid('the days it is asked on name no day of the week');
    }
    return toWeekdays(given);
  });
  settle('measure', (given) => {
    const unit = typeof given.unit === 'string' ? given.unit.trim() : given.unit;
    const read = toMeasure({ ...given, unit });
    // Bound by bound, so one that did not read must not pass for one that was not given.
    if (read === null || read.atLeast !== given.atLeast || read.atMost !== given.atMost) {
      throw invalid('what a day has to measure is not valid');
    }
    return read;
  });
  settle('outcome', (given) => {
    if (typeof given !== 'boolean') throw invalid('whether it is an outcome is a yes or a no');
    return given || null;
  });
  settle('sources', (given) => checked(given, toSources, 'how it is fed'));
  settle('startDay', (given) => {
    if (!isLocalDay(given)) throw invalid('the day it starts is not a calendar date');
    return given;
  });
  return fields;
}

/** The whole goal a save would leave behind, or a refusal. */
export function nextGoalRow(id: string, input: GoalInput, existing: GoalRow | null, nowIso: string): GoalRow {
  const area = given(input.area, existing?.area);
  const kind = given(input.kind, existing?.kind);
  const words = checkedWords(given(input.text, existing?.text) ?? '', MAX_WORDS, 'a goal');
  if (id === WORK_MORNING_ID) throw invalid('that name belongs to the work morning');
  if (!isArea(area)) throw invalid('a goal needs an area');
  if (oneOf(kind, GOAL_KINDS) === undefined || kind === undefined) throw invalid('a goal needs a kind');
  if (words.length === 0) throw invalid('a goal needs its own words');

  if (kind === 'limit' && input.cadence) throw invalid('a limit is a ceiling, and has no cadence to reach');
  if (kind !== 'limit' && input.limit) throw invalid('only a limit has a ceiling');
  const intentionYear = given(input.intentionYear, existing?.intentionYear ?? null);
  if (intentionYear !== null && (!Number.isInteger(intentionYear) || intentionYear < MIN_YEAR || intentionYear > MAX_YEAR)) {
    throw invalid('the intention year is not a year');
  }

  return {
    id,
    area,
    kind,
    text: words,
    // Turning a wish into a limit drops the target it had, and the reverse.
    cadence: kind === 'limit' ? null : nextRate(input.cadence, existing?.cadence ?? null, toCadence, 'the cadence'),
    limit: kind === 'limit' ? nextRate(input.limit, existing?.limit ?? null, toLimit, 'the limit') : null,
    window: checkedWindow(given(input.window, existing?.window ?? null), 'the goal window'),
    counts: toCounts(given(input.counts, existing?.counts ?? null)),
    intentionYear,
    active: given(input.active, existing?.active ?? true),
    ...provenanceFields(input.provenance, existing, nowIso),
    ...nextHabitFields(input, existing ?? {}),
  };
}

/**
 * What changing one goal into the next writes: the fields that differ, and an
 * explicit `null` for one it no longer has. A field that was never there is
 * left unmentioned, so saving an older goal adds nothing to it but the change.
 */
export function goalChanges(next: GoalRow, existing: GoalRow): Fields {
  const fields = goalFieldsOf(next);
  const had = goalFieldsOf(existing);
  const cleared = Object.keys(had).filter((key) => !Object.hasOwn(fields, key));
  return { ...changedFields(fields, had), ...Object.fromEntries(cleared.map((key) => [key, null])) };
}

/** A goal or a context as it is kept, in either tier. */
export function recordFieldsOf(kind: RecordKind, row: GoalRow | ContextRow): Fields {
  return kind === 'goals' ? goalFieldsOf(row as GoalRow) : fieldsOf(row);
}

/**
 * Create a goal, or change the fields given on one that exists.
 *
 * `scope` is where it lives. Naming an id that lives in the other tier is
 * refused (`DirectionError` of kind `scope`) — see `moveGoal`.
 */
export async function saveGoal(input: GoalInput, scope: Scope): Promise<Goal> {
  return serialize(async () => {
    const tiers = await loadTiers();
    const id = input.id ?? newId();
    assertScope(tiers, 'goals', id, scope);
    const record = ownValue(tiers[scope].goals, id);
    const existing = record === undefined ? null : toGoalRow(id, record);
    const next = nextGoalRow(id, input, existing, new Date().toISOString());
    await writeRecord(tiers, 'goals', id, existing === null ? goalFieldsOf(next) : goalChanges(next, existing), scope);
    return toGoal(next, scope);
  });
}

/**
 * The instants a pair of local days stands for, in the zone they were chosen in.
 *
 * The end is EXCLUSIVE: the start of the day after the last one included. So
 * "through Monday" contains all of Monday, on a 23-hour Monday as much as any
 * other, and a context that ends where the next begins leaves no gap and no
 * overlap.
 */
export function contextInstants(
  startDay: string,
  endDay: string | null,
  zone: string
): { startAt: string; endAt: string | null } {
  if (!isLocalDay(startDay)) throw invalid('the start is not a calendar date');
  if (endDay !== null && !isLocalDay(endDay)) throw invalid('the end is not a calendar date');
  if (!isTimeZone(zone)) throw invalid('the time zone is not one this device knows');
  if (endDay !== null && endDay < startDay) throw invalid('a context cannot end before it starts');
  return {
    startAt: isoOf(startOfLocalDayMs(startDay, zone), 'the start'),
    endAt: endDay === null ? null : isoOf(startOfLocalDayMs(addDays(endDay, 1), zone), 'the end'),
  };
}

/** The whole context a save would leave behind, or a refusal. */
export function nextContextRow(
  id: string,
  input: ContextInput,
  existing: ContextRow | null,
  defaultZone: string,
  nowIso: string
): ContextRow {
  const label = checkedWords(given(input.label, existing?.label) ?? '', MAX_NAME, 'a context label');
  if (label.length === 0) throw invalid('a context needs a label');
  const effect = given(input.effect, existing?.effect);
  if (effect === undefined || oneOf(effect, EFFECTS) === undefined) throw invalid('a context needs an effect');
  const strength = given(input.strength, existing?.strength ?? 'soft');
  if (oneOf(strength, STRENGTHS) === undefined) throw invalid('the strength is not one the app knows');

  const startDay = given(input.startDay, existing?.startDay);
  if (startDay === undefined) throw invalid('a context needs a start');
  const endDay = given(input.endDay, existing?.endDay ?? null);
  const zone = given(input.zone, existing?.zone ?? defaultZone);
  // Recomputed only when a day or the zone moved, so an edit to the label of a
  // context whose stored instants came from elsewhere leaves them alone.
  const moved =
    existing === null || startDay !== existing.startDay || endDay !== existing.endDay || zone !== existing.zone;
  const instants = moved
    ? contextInstants(startDay, endDay, zone)
    : { startAt: existing.startAt, endAt: existing.endAt };

  const heading = checkedWords(given(input.heading, existing?.heading ?? null) ?? '', MAX_NAME, 'a context heading');
  const from = provenanceFields(
    input.provenance,
    existing === null ? null : { source: existing.source, sourceRef: existing.sourceRef, at: existing.createdAt },
    nowIso
  );
  return {
    id,
    label,
    heading: heading.length === 0 ? null : heading,
    ...instants,
    zone,
    startDay,
    endDay,
    areas: checkedAreas(given(input.areas, existing?.areas ?? []), 'the context'),
    window: checkedWindow(given(input.window, existing?.window ?? null), 'the context window'),
    effect,
    strength,
    pinned: given(input.pinned, existing?.pinned ?? false),
    // Making one is affirming it. Editing one is not: only `affirmContext`
    // moves the point an open-ended influence fades from.
    affirmedAt: existing?.affirmedAt ?? from.at,
    endedAt: existing?.endedAt ?? null,
    source: from.source,
    sourceRef: from.sourceRef,
    createdAt: from.at,
  };
}

/**
 * Create a context, or change the fields given on one that exists.
 *
 * Takes local days and a zone and computes the instants; see `contextInstants`
 * for what "through Monday" becomes.
 */
export async function saveContext(input: ContextInput, scope: Scope): Promise<Context> {
  return serialize(async () => {
    const tiers = await loadTiers();
    const id = input.id ?? newId();
    assertScope(tiers, 'contexts', id, scope);
    const record = ownValue(tiers[scope].contexts, id);
    const existing = record === undefined ? null : toContextRow(id, record);
    const zone = toPreferences(overlaidPrefs(tiers)).timeZone;
    const next = nextContextRow(id, input, existing, zone, new Date().toISOString());
    const fields = fieldsOf(next);
    await writeRecord(tiers, 'contexts', id, existing === null ? fields : changedFields(fields, existing), scope);
    return toContext(next, scope);
  });
}

/** Change a context in whichever tier holds it. Nothing happens to one that is gone. */
async function amendContext(id: string, amend: (row: ContextRow) => Fields): Promise<void> {
  await serialize(async () => {
    const tiers = await loadTiers();
    const scope = holderOf(tiers, 'contexts', id);
    if (scope === null) return;
    const row = toContextRow(id, tiers[scope].contexts[id]);
    if (row === null) return;
    await writeRecord(tiers, 'contexts', id, amend(row), scope);
  });
}

/** End a context now. One already ended keeps the moment it ended. */
export async function endContext(id: string, atMs: number): Promise<void> {
  const endedAt = isoOf(atMs, 'the end');
  await amendContext(id, (row) => (row.endedAt === null ? { endedAt } : {}));
}

/** Undo `endContext`: the context picks up exactly where it was, dates and all. */
export async function reviveContext(id: string): Promise<void> {
  await amendContext(id, (row) => (row.endedAt === null ? {} : { endedAt: null }));
}

/** The owner said "still true". An open-ended influence fades from here. Never moves backwards. */
export async function affirmContext(id: string, atMs: number): Promise<void> {
  const affirmedAt = isoOf(atMs, 'the affirmation');
  await amendContext(id, (row) => (Date.parse(row.affirmedAt) < atMs ? { affirmedAt } : {}));
}

/** Remove a record from every tier that holds it. */
async function removeRecord(kind: RecordKind, id: string): Promise<void> {
  await serialize(async () => {
    const tiers = await loadTiers();
    if (Object.hasOwn(tiers.journal[kind], id)) {
      await commitAndFlush([{ entity: ENTITY_OF[kind], entityId: id, type: 'delete' }]);
    }
    if (Object.hasOwn(tiers.device[kind], id)) await writeDeviceTier(withoutRecord(tiers.device, kind, id));
  });
}

export async function removeGoal(id: string): Promise<void> {
  await removeRecord('goals', id);
}

export async function removeContext(id: string): Promise<void> {
  await removeRecord('contexts', id);
}

/**
 * Take a record across, whole. Already there is already done.
 *
 * The destination is written first and the origin cleared second, both ways
 * round. A crash between the two leaves the record in both tiers, where the
 * journal's copy wins and nothing is lost.
 */
async function moveRecord(kind: RecordKind, id: string, to: Scope): Promise<void> {
  const tiers = await loadTiers();
  const from = holderOf(tiers, kind, id);
  if (from === null) throw new DirectionError('missing', `there is no such ${NOUN_OF[kind]}`);
  if (from === to) return;
  const read = kind === 'goals' ? toGoalRow : toContextRow;
  const row = read(id, tiers[from][kind][id]);
  if (row === null) throw new DirectionError('missing', `there is no such ${NOUN_OF[kind]}`);
  const fields = recordFieldsOf(kind, row);
  if (to === 'journal') {
    await writeRecord(tiers, kind, id, fields, 'journal');
    await writeDeviceTier(withoutRecord(tiers.device, kind, id));
    return;
  }
  await writeRecord(tiers, kind, id, fields, 'device');
  await commitAndFlush([{ entity: ENTITY_OF[kind], entityId: id, type: 'delete' }]);
}

/**
 * Move a goal between tiers.
 *
 * To `device` removes it from the journal's current state on every device. The
 * journal is append-only, so what it once said stays in that file's history —
 * say so wherever this is offered.
 */
export async function moveGoal(id: string, to: Scope): Promise<void> {
  await serialize(() => moveRecord('goals', id, to));
}

/** Move a context between tiers. The same as `moveGoal`, and the same caveat. */
export async function moveContext(id: string, to: Scope): Promise<void> {
  await serialize(() => moveRecord('contexts', id, to));
}

// ============================================================================
// Area links and reports
// ============================================================================

/** The kinds of record a link can hang on. A machine's own prefixes, compared whole. */
const LINKABLE: readonly string[] = ['tower', 'pulse', 'cal', 'exchange'];

/** A link's id IS the ref it hangs on, so a ref nothing will ever look up is refused here. */
function assertLinkable(ref: string): void {
  const cut = ref.indexOf(':');
  if (cut === -1 || cut === ref.length - 1 || !LINKABLE.includes(ref.slice(0, cut))) {
    throw invalid('that is not a record an area can be linked to');
  }
}

/** What is linked to one record, or null. */
export async function getAreaLink(ref: string): Promise<AreaLinkRow | null> {
  await hydrate();
  const record = ownValue(recordsOf(ENTITY.areaLink), ref);
  return record === undefined ? null : toAreaLinkRow(ref, record);
}

/**
 * Attach areas, a due time, an estimate or a pin to another record.
 *
 * This is the only place a commitment's hard due time and its minutes are ever
 * recorded. A Tower item's expected-by date and its effort category are
 * neither, and nothing here reads them.
 */
export async function setAreaLink(ref: string, patch: AreaLinkPatch): Promise<void> {
  assertLinkable(ref);
  const minutes = patch.estimateMin;
  if (minutes !== undefined && minutes !== null && (!Number.isInteger(minutes) || minutes <= 0)) {
    throw invalid('an estimate is a whole number of minutes');
  }
  await serialize(async () => {
    await hydrate();
    const row = toAreaLinkRow(ref, ownValue(recordsOf(ENTITY.areaLink), ref) ?? {});
    const fields: Record<string, unknown> = {};
    if (patch.areas !== undefined) {
      const areas = checkedAreas(patch.areas, 'the link');
      if (!row.hasAreas || !sameValue(areas, row.areas)) fields.areas = areas;
    }
    if (patch.dueAtMs !== undefined) {
      const dueAt = patch.dueAtMs === null ? null : isoOf(patch.dueAtMs, 'the due time');
      if (dueAt !== row.dueAt) fields.dueAt = dueAt;
    }
    if (minutes !== undefined && minutes !== row.estimateMin) fields.estimateMin = minutes;
    if (patch.pinned !== undefined && patch.pinned !== row.pinned) fields.pinned = patch.pinned;
    if (Object.keys(fields).length === 0) return;

    fields.at = new Date().toISOString();
    await commitAndFlush([{ entity: ENTITY.areaLink, entityId: ref, type: 'upsert', fields }]);
  });
}

/** Forget what was linked, and let the mapping tables speak again. */
export async function removeAreaLink(ref: string): Promise<void> {
  await serialize(async () => {
    await hydrate();
    if (!Object.hasOwn(recordsOf(ENTITY.areaLink), ref)) return;
    await commitAndFlush([{ entity: ENTITY.areaLink, entityId: ref, type: 'delete' }]);
  });
}

/** Every report the owner has made. Unordered; the day filter is the caller's. */
export async function getAreaReports(): Promise<AreaReportRow[]> {
  await hydrate();
  return readAreaReportRows();
}

/**
 * Record one explicit report: how an area is going, or a part of the work
 * morning covered.
 *
 * With an `id`, saying it again returns the report already made and writes
 * nothing — one accepted proposal is one fact, however many times the tap
 * lands. Without one, every call is a new report.
 */
export async function addAreaReport(input: AreaReportInput): Promise<AreaReportRow> {
  const stance = input.stance ?? null;
  const morningPart = input.morningPart ?? null;
  if (stance !== null && oneOf(stance, STANCES) === undefined) throw invalid('the stance is not one the app knows');
  if (stance === null && (morningPart === null || morningPart.length === 0)) {
    throw invalid('a report needs a stance or a part of the morning');
  }
  if (input.day !== undefined && !isLocalDay(input.day)) throw invalid('the day is not a calendar date');
  const at = isoOf(input.atMs, 'the report time');

  return serialize(async () => {
    const tiers = await loadTiers();
    const id = input.id ?? newId();
    const known = ownValue(recordsOf(ENTITY.areaReport), id);
    const existing = known === undefined ? null : toAreaReportRow(id, known);
    if (existing !== null) return existing;

    const row: AreaReportRow = {
      id,
      areas: checkedAreas(input.areas ?? (morningPart === null ? [] : ['work']), 'the report'),
      stance,
      morningPart,
      day: input.day ?? dayKey(input.atMs, toPreferences(overlaidPrefs(tiers)).timeZone),
      at,
      note: input.note ?? null,
      sourceRef: input.sourceRef ?? null,
    };
    await commitAndFlush([{ entity: ENTITY.areaReport, entityId: id, type: 'upsert', fields: fieldsOf(row) }]);
    return row;
  });
}

/**
 * The name a report of the owner's own goes by when it covers a morning, or a
 * part of one. Named for the day and the part, so that it is one fact however
 * many times and from wherever it is tapped.
 */
export function morningReportId(day: string, part: string): string {
  return `morning:${day}:${part}`;
}

export async function removeAreaReport(id: string): Promise<void> {
  await serialize(async () => {
    await hydrate();
    if (!Object.hasOwn(recordsOf(ENTITY.areaReport), id)) return;
    await commitAndFlush([{ entity: ENTITY.areaReport, entityId: id, type: 'delete' }]);
  });
}

// ============================================================================
// The one command
// ============================================================================

export const COMMITMENT_STATUS: Readonly<Record<TowerStatus, Commitment['status']>> = {
  active: 'open',
  waiting: 'waiting',
  someday: 'held',
  done: 'done',
};

/**
 * A Tower item's revision: a token that changes whenever the item does.
 *
 * Built from `last_touched`, which every write path in the app stamps, and
 * `status`, so that completing and undoing within one millisecond still read
 * as two different revisions. Opaque to everything that receives it.
 */
export function towerRev(row: Pick<TowerItemRow, 'status' | 'last_touched'>): string {
  return `${row.status}@${row.last_touched ?? ''}`;
}

/**
 * An accepted deadline's revision. Its receipt is stamped on every decision, so
 * a correction, a cancellation or a later version all read as a different one.
 */
export function exchangeRev(row: Pick<ExchangeRow, 'status' | 'revision' | 'decidedAt' | 'doneAt'>): string {
  return `${row.status}:${row.revision}@${row.decidedAt}/${row.doneAt ?? ''}`;
}

const TOWER_REF = 'tower:';
const EXCHANGE_REF = 'exchange:';

/** Something a completion can act on, reduced to what completing and undoing need to know about it. */
type Completable = {
  title: string;
  areas: Area[];
  status: Commitment['status'];
  rev: string;
  entity: string;
  entityId: string;
  /** The fields that complete it. Its previous values of the same fields are what undo puts back. */
  done: (doneAt: string) => Fields;
  prior: Fields;
  /** Its revision once `done` has been written. */
  revAfter: (doneAt: string) => string;
};

function towerItem(id: string): Completable | null {
  const row = readTowerItemRows().find((item) => item.id === id);
  // Something to show up to rather than do has no completion.
  if (row === undefined || row.is_event) return null;
  return {
    title: row.text,
    areas: [],
    status: COMMITMENT_STATUS[row.status],
    rev: towerRev(row),
    entity: ENTITY.towerItem,
    entityId: id,
    // The same three fields `completeTowerItem` writes.
    done: (doneAt) => ({ status: 'done', done_at: doneAt, last_touched: doneAt }),
    // `last_touched` goes back too: Tower surfaces the longest-untouched first,
    // and a mis-tap that was undone must not cost the item its place.
    prior: { status: row.status, done_at: null, last_touched: row.last_touched },
    revAfter: (doneAt) => towerRev({ status: 'done', last_touched: doneAt }),
  };
}

function acceptedDeadline(id: string): Completable | null {
  const row = readExchangeRows().find((item) => item.id === id);
  const deadline = row?.type === 'deadline' && row.status === 'applied' ? readPayload('deadline', row.payload) : null;
  if (row === undefined || deadline === null) return null;
  return {
    title: deadline.title,
    areas: deadline.areas,
    status: row.doneAt === null ? 'open' : 'done',
    rev: exchangeRev(row),
    entity: ENTITY.exchange,
    entityId: id,
    done: (doneAt) => ({ doneAt }),
    prior: { doneAt: null },
    revAfter: (doneAt) => exchangeRev({ ...row, doneAt }),
  };
}

function completableOf(ref: string): Completable | null {
  if (ref.startsWith(TOWER_REF)) return towerItem(ref.slice(TOWER_REF.length));
  if (ref.startsWith(EXCHANGE_REF)) return acceptedDeadline(ref.slice(EXCHANGE_REF.length));
  return null;
}

/**
 * The command as stored: what the app is told, plus the write that puts the
 * item back exactly as it was. Worked out when the command ran, so undoing
 * restores rather than reconstructs.
 */
type StoredCommand = LastCommand & { restore: { entity: string; entityId: string; fields: Fields } };

const STATUSES: readonly Commitment['status'][] = ['open', 'done', 'waiting', 'held'];

function readCommand(stored: unknown): StoredCommand | null {
  if (!isFields(stored) || !isFields(stored.prior) || !isFields(stored.restore)) return null;
  const { id, ref, title, atMs, revAfter } = stored;
  const status = oneOf(stored.prior.status, STATUSES);
  const rev = stored.prior.rev;
  const { entity, entityId, fields } = stored.restore;
  if (typeof id !== 'string' || typeof ref !== 'string' || typeof title !== 'string') return null;
  if (typeof atMs !== 'number' || typeof revAfter !== 'string' || typeof rev !== 'string') return null;
  if (stored.kind !== 'complete' || status === undefined) return null;
  if (typeof entity !== 'string' || typeof entityId !== 'string' || !isFields(fields)) return null;
  return {
    id,
    kind: 'complete',
    ref,
    title,
    areas: canonicalAreas(stored.areas),
    atMs,
    prior: { status, rev },
    revAfter,
    restore: { entity, entityId, fields },
  };
}

/** What the rest of the app sees of a command. How it is put back is this module's business. */
function publicCommand(command: StoredCommand): LastCommand {
  const { id, kind, ref, title, areas, atMs, prior, revAfter } = command;
  return { id, kind, ref, title, areas, atMs, prior, revAfter };
}

export async function getLastCommand(): Promise<LastCommand | null> {
  const command = readCommand(await getMeta<unknown>(LAST_COMMAND));
  return command === null ? null : publicCommand(command);
}

/**
 * Re-read the store from what is actually on this device.
 *
 * Each tab memoises its own session, so a command run in one tab is invisible
 * to another until something drops the memo. Everything the first tab wrote is
 * in the outbox they share; this is how the second one finds out.
 */
async function rereadStore(): Promise<void> {
  resetSession();
  await hydrate();
}

/**
 * Complete a real, editable item — once.
 *
 * A Tower item, by the same three fields Tower's own completion writes; or a
 * deadline accepted from an assistant, on its receipt. An item that is already
 * done writes nothing and answers with the command that did it, so a double
 * tap, a retry, a reload or a second tab never produce a second event. Null
 * means there was nothing to complete: the item is gone, or it is something to
 * show up to rather than do, or it was finished some other way.
 *
 * The receipt is stored BEFORE the event. Stored after, a crash between the
 * two would leave the item done and its undo lost; this way round, a crash
 * leaves a receipt whose `revAfter` matches nothing, which already means
 * "cannot be undone" to everything that reads it.
 */
export async function completeCommitment(ref: string, nowMs: number): Promise<LastCommand | null> {
  const doneAt = isoOf(nowMs, 'the completion time');
  return serialize(async () => {
    const previous = await getMeta<unknown>(LAST_COMMAND);
    const last = readCommand(previous);
    await hydrate();
    let item = completableOf(ref);
    // The stored receipt says this very revision was already completed, and
    // this tab still shows it open. One of them is out of date; look again.
    if (item !== null && last !== null && last.ref === ref && last.prior.rev === item.rev) {
      await rereadStore();
      item = completableOf(ref);
    }
    if (item === null) return null;
    if (item.status === 'done') {
      return last !== null && last.ref === ref && last.revAfter === item.rev ? publicCommand(last) : null;
    }

    const link = ownValue(recordsOf(ENTITY.areaLink), ref);
    const linked = link === undefined ? null : toAreaLinkRow(ref, link);
    const { entity, entityId } = item;
    const command: StoredCommand = {
      id: newId(),
      kind: 'complete',
      ref,
      title: item.title,
      areas: linked?.hasAreas ? linked.areas : item.areas,
      atMs: nowMs,
      prior: { status: item.status, rev: item.rev },
      revAfter: item.revAfter(doneAt),
      restore: { entity, entityId, fields: item.prior },
    };
    await setMeta(LAST_COMMAND, command);
    try {
      await commitAndFlush([{ entity, entityId, type: 'upsert', fields: { ...item.done(doneAt) } }]);
    } catch (error) {
      // The write did not happen, so neither did the command. Put back the
      // undo it displaced; if even that fails, the stale receipt is harmless.
      const putBack = previous === undefined ? deleteMeta(LAST_COMMAND) : setMeta(LAST_COMMAND, previous);
      await putBack.catch(() => undefined);
      throw error;
    }
    return publicCommand(command);
  });
}

/**
 * Take back the last command, and only that, in one commit.
 *
 * `stale` means the item is no longer as the command left it — edited, moved
 * or finished again elsewhere. Nothing is written; what is there now is the
 * truth, and it is shown rather than overruled.
 */
export async function undoLastCommand(): Promise<'undone' | 'stale' | 'nothing'> {
  return serialize(async () => {
    const command = readCommand(await getMeta<unknown>(LAST_COMMAND));
    if (command === null) return 'nothing';
    const asLeft = () => completableOf(command.ref)?.rev === command.revAfter;
    await hydrate();
    if (!asLeft()) {
      await rereadStore();
      if (!asLeft()) return 'stale';
    }

    const { entity, entityId, fields } = command.restore;
    await commitAndFlush([{ entity, entityId, type: 'upsert', fields: { ...fields } }]);
    // Cleared second. If this never runs, the item's revision has moved on and
    // the same undo answers `stale` rather than running twice.
    await deleteMeta(LAST_COMMAND);
    return 'undone';
  });
}
