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

import type { Area, DayWindow, Stance } from '../direction/types';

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
  /** The linked record's ref: `tower:<id>`, `pulse:<id>`. */
  id: string;
  areas: Area[];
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
