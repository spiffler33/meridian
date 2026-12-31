/**
 * Direction input — stored rows in, the facts a projection is computed from out.
 *
 * Everything below `buildProjectionInput` is pure: rows, a mapping table, a
 * window and a clock in, plain values out. That is where the honesty of the
 * home screen is decided, so it is where the rules are written down:
 *
 *   - **A plan is never proof.** A calendar entry, a `plan` pulse, a block that
 *     starts later than now: `planned`, before, during and after its time.
 *   - **Missing is unknown, and unknown is not zero.** A day with nothing on it
 *     yields nothing. A meal nobody could size carries no kcal figure rather
 *     than a zero. A calendar that is not there is `unavailable`, never free.
 *   - **Words are carried, never read.** A label comes along so an explanation
 *     can show it. Areas come from the owner's own links, or from exact lookups
 *     of labels a machine already produced — never from what a note says.
 *   - **One occurrence, one fact.** A pulse yields at most one fact about itself,
 *     and one that claimed a calendar event says which it is the same as. What a
 *     pulse says about a whole day's food is a second fact, about the day.
 *
 * The ledger's arithmetic is reused, not restated: when a span ends, what a day
 * of food came to, and which meals a correction swallowed are all asked of
 * `lib/ledger.ts`, so this screen and the Energy view cannot disagree.
 */

import type {
  Area,
  AreaMappings,
  CalendarAnchor,
  CalendarInput,
  Commitment,
  Evidence,
  EvidenceKind,
  ProjectionInput,
} from '../direction/types';
import { readPayload } from '../exchange/envelope';
import { dayKey, daysTouched, parseCalendar } from '../lib/calendar';
import type { CalendarEvent, CalendarMirror } from '../lib/calendar';
import { isLocalDay, readAreaLinkRows, readAreaReportRows, readExchangeRows } from '../lib/directionRows';
import type { AreaLinkRow, AreaReportRow, ExchangeRow } from '../lib/directionRows';
import {
  hydrate,
  readHabits,
  readMergedHabitCompletions,
  readPulseRows,
  readTowerItemRows,
} from '../lib/entities';
import type { Habit, HabitCompletion, PulseCorrection, PulseRow, TowerItemRow } from '../lib/entities';
import { closeSpans, dayNutrition, startOfLocalDayMs } from '../lib/ledger';
import type { ClosedSpan } from '../lib/ledger';
import { compareCodeUnits } from '../lib/order';
import { compareOldestFirst } from '../lib/pulse';
import { DEFAULT_HABITS } from '../types';
import type { HabitCategory } from '../types';
import { addDays } from '../utils/dates';
import { COMMITMENT_STATUS, exchangeRev, getLastCommand, profileFrom, readDeviceTier, towerRev } from './direction';

const MS_PER_MINUTE = 60_000;

/** The long view: today and the 27 local days before it. */
export const EVIDENCE_DAYS = 28;

/** Long enough to recognise a note by, short enough to be a line. Code points, not units. */
const LABEL_MAX = 80;

// ============================================================================
// Refs
// ============================================================================

/** A ref taken apart: what kind of record, which one, and the day when the ref carries one. */
export type SourceRef = { kind: string; id: string; day?: string };

/**
 * The record behind a ref, so a row in an explanation can lead to its source.
 *
 * Two kinds carry a local day after the id: `habit:<habitId>:<day>` and
 * `pulse:<id>:<day>`, the second being what a pulse said about a day's total
 * rather than about itself.
 */
export function parseRef(ref: string): SourceRef | null {
  const cut = ref.indexOf(':');
  if (cut <= 0 || cut === ref.length - 1) return null;
  const kind = ref.slice(0, cut);
  const rest = ref.slice(cut + 1);
  const tail = rest.lastIndexOf(':');
  if ((kind === 'habit' || kind === 'pulse') && tail > 0 && isLocalDay(rest.slice(tail + 1))) {
    return { kind, id: rest.slice(0, tail), day: rest.slice(tail + 1) };
  }
  return { kind, id: rest };
}

const pulseRef = (id: string): string => `pulse:${id}`;
const calendarRef = (id: string): string => `cal:${id}`;
const towerRef = (id: string): string => `tower:${id}`;

type Links = ReadonlyMap<string, AreaLinkRow>;

// ============================================================================
// The window
// ============================================================================

export type EvidenceWindow = {
  nowMs: number;
  timeZone: string;
  today: string;
  tomorrow: string;
  /** The 28 local days ending today, oldest first. */
  days: readonly string[];
  /** The instant the first of them opens. */
  startMs: number;
  /** The instant tomorrow opens. What happened, happened before this. */
  factsEndMs: number;
  /** The instant the day after tomorrow opens. Plans are shown up to here. */
  plansEndMs: number;
};

/**
 * The stretch of time the facts are gathered over.
 *
 * Local days, in the profile's zone, each edge its own midnight. Subtracting
 * twenty-four hours twenty-eight times is wrong by an hour across a clock
 * change, and an hour is a day at the edge.
 */
export function evidenceWindow(nowMs: number, timeZone: string): EvidenceWindow {
  const today = dayKey(nowMs, timeZone);
  const days: string[] = [];
  for (let back = EVIDENCE_DAYS - 1; back >= 0; back -= 1) days.push(addDays(today, -back));
  const tomorrow = addDays(today, 1);
  return {
    nowMs,
    timeZone,
    today,
    tomorrow,
    days,
    startMs: startOfLocalDayMs(days[0], timeZone),
    factsEndMs: startOfLocalDayMs(tomorrow, timeZone),
    plansEndMs: startOfLocalDayMs(addDays(today, 2), timeZone),
  };
}

/** Whether a fact of this kind, at this instant, is inside the window. NaN never is. */
function covers(window: EvidenceWindow, kind: EvidenceKind, atMs: number): boolean {
  return atMs >= window.startMs && atMs < (kind === 'planned' ? window.plansEndMs : window.factsEndMs);
}

/**
 * An instant that is certainly on `day`: the one recorded, when it falls there,
 * else the moment the day opened.
 *
 * A habit ticked on Tuesday for Monday is a fact about Monday. The opening
 * rather than the middle, because for today the middle may not have come yet
 * and a confirmed fact cannot lie in the future.
 */
function instantOn(day: string, recorded: string, timeZone: string): number {
  const at = Date.parse(recorded);
  return Number.isFinite(at) && dayKey(at, timeZone) === day ? at : startOfLocalDayMs(day, timeZone);
}

function shortLabel(text: string): string {
  const points = Array.from(text);
  return points.length <= LABEL_MAX ? text : `${points.slice(0, LABEL_MAX - 1).join('')}…`;
}

function byInstant(a: Evidence, b: Evidence): number {
  return a.observedAt - b.observedAt || compareCodeUnits(a.ref, b.ref);
}

// ============================================================================
// Areas
// ============================================================================

/** One exact lookup. An own key only: a label that happens to be `constructor` maps to nothing. */
function lookup(table: Readonly<Record<string, Area[]>>, label: string | null | undefined): Area[] | null {
  return typeof label === 'string' && Object.hasOwn(table, label) ? table[label] : null;
}

/**
 * The areas one pulse supports: what the owner linked, else what its activity
 * is mapped to, else what its domain is mapped to, else none.
 *
 * Each step answers completely or not at all. An owner who linked it to nothing
 * has answered, and so has an activity mapped to nothing.
 */
export function pulseAreas(pulse: PulseRow, mappings: AreaMappings, link: AreaLinkRow | undefined): Area[] {
  if (link?.hasAreas) return link.areas;
  return lookup(mappings.activities, pulse.activity) ?? lookup(mappings.domains, pulse.domain) ?? [];
}

/** What an existing habit category supports, when the owner has not mapped the habit itself. */
const CATEGORY_AREAS: Readonly<Record<HabitCategory, readonly Area[]>> = {
  health: ['health'],
  work: ['work'],
  family: ['family'],
  learning: ['self'],
  other: [],
};

function eventAreas(event: CalendarEvent, mappings: AreaMappings, links: Links): Area[] {
  const link = links.get(calendarRef(event.id));
  return link?.hasAreas ? link.areas : (lookup(mappings.calendars, event.calendar) ?? []);
}

// ============================================================================
// Pulses
// ============================================================================

/** When a coded pulse's subject happened: its span, or failing that the moment it was said. */
function happenedAt(pulse: PulseRow): number {
  const start = Date.parse(pulse.span?.start ?? '');
  return Number.isFinite(start) ? start : Date.parse(pulse.at);
}

type Measure = NonNullable<Evidence['measure']>;

/**
 * Elapsed minutes, from the ledger's own closed span.
 *
 * `stated` only when the owner gave both ends. An end the ledger supplied — the
 * next block, the cap, the end of the day — is an estimate however firm its
 * start was, and one that has not arrived yet counts only up to now: a block
 * begun ten minutes ago is ten minutes long, not four hours.
 */
function minutesOf(span: ClosedSpan | undefined, approx: boolean, nowMs: number): Measure | null {
  if (span === undefined) return null;
  const endMs = span.derived ? Math.min(span.endMs, nowMs) : span.endMs;
  const value = Math.round((endMs - span.startMs) / MS_PER_MINUTE);
  if (value <= 0) return null;
  return { unit: 'minutes', value, quality: span.derived || approx ? 'estimated' : 'stated' };
}

/**
 * What was eaten, in the one figure this fact can carry.
 *
 * Calories when somebody put a number on them. Otherwise the protein, when that
 * was given on its own; otherwise nothing at all. A meal with no calorie figure
 * is uncounted, and it says so by not having one.
 */
function foodOf(pulse: PulseRow): Measure | null {
  const food = pulse.nutrition;
  if (food === undefined) return null;
  if (food.kcal !== null) return { unit: 'kcal', value: food.kcal, quality: food.kcalSource };
  if (food.proteinG === undefined) return null;
  return { unit: 'proteinG', value: food.proteinG, quality: food.proteinSource ?? 'estimated' };
}

type Standing = { pulse: PulseRow; correction: PulseCorrection };

/** The correction in force for each day of the window: the last one said, as the ledger rules. */
function standingCorrections(pulses: readonly PulseRow[], days: ReadonlySet<string>): Map<string, Standing> {
  const standing = new Map<string, Standing>();
  for (const pulse of pulses.filter((row) => row.corrections !== undefined).sort(compareOldestFirst)) {
    for (const correction of pulse.corrections ?? []) {
      if (days.has(correction.date)) standing.set(correction.date, { pulse, correction });
    }
  }
  return standing;
}

/**
 * Whether a day's stated total already includes this item.
 *
 * Asked of the ledger rather than worked out again: change the item's calories
 * and see whether the day's total moves. If it does not, the item is below the
 * owner's waterline and its own figure no longer counts. The rule for that has
 * been wrong twice in its short life, and it should only ever live in one file.
 */
function isSubsumed(item: PulseRow, onDay: readonly PulseRow[], day: string, timeZone: string): boolean {
  const totalWith = (kcal: number): number => {
    const probe = onDay.map((pulse): PulseRow =>
      pulse.id === item.id ? { ...pulse, nutrition: { kcal, kcalSource: 'stated' } } : pulse
    );
    return dayNutrition(probe, day, timeZone).kcal;
  };
  return totalWith(1) === totalWith(0);
}

type FoodRules = {
  /** Items whose own figure a correction has replaced. They still happened. */
  subsumed: ReadonlySet<string>;
  /** One `corrected` fact per day the owner put a total on. */
  corrected: Evidence[];
};

/**
 * The day totals the owner stated, as facts that replace figures and not meals.
 *
 * A correction covers everything eaten up to the moment it was said. Every item
 * it covers gives up its own calorie figure, so adding up a corrected day gives
 * the owner's number plus whatever was eaten since — the ledger's answer
 * exactly. The meals themselves stay: "friday was 2400" is a claim about a
 * number, not a claim that dinner did not happen.
 *
 * `supersedes` names the latest item covered, and the corrected fact takes over
 * its areas and tags. A consumer that drops what is superseded therefore loses
 * neither a credit nor a count, whichever way it adds things up.
 *
 * Health evidence, and so only where Health is mapped for the pulse that said
 * it or for something it covers.
 */
function foodRules(
  pulses: readonly PulseRow[],
  areasOf: (pulse: PulseRow) => Area[],
  window: EvidenceWindow
): FoodRules {
  const { timeZone, nowMs } = window;
  const subsumed = new Set<string>();
  const corrected: Evidence[] = [];
  const standing = standingCorrections(pulses, new Set(window.days));
  if (standing.size === 0) return { subsumed, corrected };

  const eaten = new Map<string, PulseRow[]>();
  for (const pulse of pulses) {
    if (pulse.nutrition === undefined) continue;
    const at = happenedAt(pulse);
    if (!covers(window, 'reported', at)) continue;
    const day = dayKey(at, timeZone);
    eaten.set(day, [...(eaten.get(day) ?? []), pulse]);
  }

  for (const [day, { pulse, correction }] of standing) {
    const items = eaten.get(day) ?? [];
    const onDay = items.includes(pulse) ? items : [...items, pulse];
    const covered = items.filter((item) => isSubsumed(item, onDay, day, timeZone));
    for (const item of covered) subsumed.add(item.id);

    const replaced = covered
      .filter((item) => areasOf(item).includes('health'))
      .sort((a, b) => happenedAt(a) - happenedAt(b) || compareCodeUnits(a.id, b.id))
      .at(-1);
    if (replaced === undefined && !areasOf(pulse).includes('health')) continue;

    const saidAt = Date.parse(pulse.at);
    const saidThatDay = Number.isFinite(saidAt) && dayKey(saidAt, timeZone) === day;
    const endOfDay = startOfLocalDayMs(addDays(day, 1), timeZone) - 1;
    const fact: Evidence = {
      ref: `${pulseRef(pulse.id)}:${day}`,
      areas: replaced === undefined ? ['health'] : areasOf(replaced),
      observedAt: saidThatDay ? saidAt : Math.min(endOfDay, nowMs),
      kind: 'corrected',
      label: shortLabel(pulse.text),
      measure: { unit: 'kcal', value: correction.kcal, quality: 'stated' },
    };
    if (replaced !== undefined) {
      fact.supersedes = pulseRef(replaced.id);
      const tags = tagsOf(replaced);
      if (tags !== null) fact.tags = tags;
    }
    corrected.push(fact);
  }
  return { subsumed, corrected };
}

function tagsOf(pulse: PulseRow): Evidence['tags'] | null {
  const tags: NonNullable<Evidence['tags']> = {};
  if (pulse.activity) tags.activity = pulse.activity;
  if (pulse.domain) tags.domain = pulse.domain;
  return Object.keys(tags).length > 0 ? tags : null;
}

/**
 * What the pulses in the window are evidence of.
 *
 *   - `block`, `event` — reported, at the moment the span began. One that
 *     begins later than now has not happened, whatever it was coded as: planned.
 *   - `plan` — planned, and never more.
 *   - `note`, `state` — nothing on their own. With areas the owner linked by
 *     hand they are a report; with food in them, and Health mapped, they are a
 *     meal.
 *   - `task`, `claim` — nothing on their own. Linked by hand they are still
 *     something intended rather than something done: planned.
 *   - not coded yet — nothing, unless the owner linked it by hand. That link is
 *     the only reading of it there is.
 *
 * One pulse is one fact with one figure. For a meal that is its calories, not
 * how long the plate took.
 */
export function pulseEvidence(
  pulses: readonly PulseRow[],
  mappings: AreaMappings,
  links: Links,
  window: EvidenceWindow
): Evidence[] {
  const { nowMs, timeZone } = window;
  const areasOf = (pulse: PulseRow): Area[] => pulseAreas(pulse, mappings, links.get(pulseRef(pulse.id)));

  // A block is closed by the next one, so the ledger must see everything that
  // starts later. Nothing that starts earlier can change the answer, and years
  // of journal are earlier.
  const spans = new Map<string, ClosedSpan>();
  const recent = pulses.filter((pulse) => Date.parse(pulse.span?.start ?? '') >= window.startMs);
  for (const span of closeSpans(recent, timeZone)) spans.set(span.pulseId, span);

  const { subsumed, corrected } = foodRules(pulses, areasOf, window);
  const evidence: Evidence[] = [...corrected];

  for (const pulse of pulses) {
    const link = links.get(pulseRef(pulse.id));
    const linked = link !== undefined && link.hasAreas && link.areas.length > 0;
    const areas = areasOf(pulse);
    const isMeal = pulse.signal !== undefined && pulse.nutrition !== undefined && areas.includes('health');

    let kind: EvidenceKind;
    let observedAt: number;
    // Whether the pulse describes the occurrence itself, rather than remarking on it.
    let occurrence = false;
    switch (pulse.signal) {
      case 'block':
      case 'event':
        observedAt = happenedAt(pulse);
        kind = observedAt > nowMs ? 'planned' : 'reported';
        occurrence = true;
        break;
      case 'plan':
        observedAt = happenedAt(pulse);
        kind = 'planned';
        occurrence = true;
        break;
      case 'task':
      case 'claim':
        if (!linked) continue;
        observedAt = Date.parse(pulse.at);
        kind = 'planned';
        break;
      case 'state':
      case 'note':
      case undefined:
        if (!linked && !isMeal) continue;
        observedAt = isMeal ? happenedAt(pulse) : Date.parse(pulse.at);
        // A supper placed later today is still ahead, however it was coded.
        kind = observedAt > nowMs ? 'planned' : 'reported';
        break;
    }
    if (!covers(window, kind, observedAt)) continue;

    const fact: Evidence = { ref: pulseRef(pulse.id), areas, observedAt, kind, label: shortLabel(pulse.text) };
    const eventId = pulse.links?.eventId;
    if (occurrence && typeof eventId === 'string' && eventId.length > 0) fact.sameAs = calendarRef(eventId);
    const tags = tagsOf(pulse);
    if (tags !== null) fact.tags = tags;
    if (kind === 'reported') {
      const eaten = isMeal && !subsumed.has(pulse.id) ? foodOf(pulse) : null;
      const measure = eaten ?? minutesOf(spans.get(pulse.id), pulse.span?.approx === true, nowMs);
      if (measure !== null) fact.measure = measure;
    }
    evidence.push(fact);
  }
  return evidence.sort(byInstant);
}

// ============================================================================
// Habits
// ============================================================================

/**
 * A tick is the owner saying so: `confirmed`, on the local day it was ticked for.
 *
 * A habit nothing here knows still counts as a tick, supporting no area. The
 * built-in list is consulted because a device that never customised its habits
 * ticks those without ever having stored them.
 */
export function habitEvidence(
  completions: readonly HabitCompletion[],
  habits: readonly Habit[],
  mappings: AreaMappings,
  window: EvidenceWindow
): Evidence[] {
  const days = new Set(window.days);
  const known = new Map<string, { label: string; category: HabitCategory }>();
  for (const habit of [...DEFAULT_HABITS, ...habits]) known.set(habit.id, habit);

  const evidence: Evidence[] = [];
  for (const { habit_id: habitId, date, created_at: createdAt } of completions) {
    if (habitId.length === 0 || !days.has(date)) continue;
    const habit = known.get(habitId);
    const areas = lookup(mappings.habits, habitId) ?? (habit === undefined ? [] : [...CATEGORY_AREAS[habit.category]]);
    const fact: Evidence = {
      ref: `habit:${habitId}:${date}`,
      areas,
      observedAt: instantOn(date, createdAt, window.timeZone),
      kind: 'confirmed',
      tags: { habit: habitId },
    };
    if (habit !== undefined && habit.label.length > 0) fact.label = habit.label;
    evidence.push(fact);
  }
  return evidence.sort(byInstant);
}

// ============================================================================
// Tower
// ============================================================================

/**
 * What was finished, at the instant it was finished.
 *
 * Both fields, not just `done_at`. Tower's own way of taking a completion back
 * sets the status and leaves the old timestamp standing, so an item that was
 * done and undone still carries one — and it was not done.
 */
export function towerEvidence(rows: readonly TowerItemRow[], links: Links, window: EvidenceWindow): Evidence[] {
  const evidence: Evidence[] = [];
  for (const row of rows) {
    const doneAt = Date.parse(row.done_at ?? '');
    if (row.status !== 'done' || !covers(window, 'confirmed', doneAt)) continue;
    evidence.push({
      ref: towerRef(row.id),
      areas: links.get(towerRef(row.id))?.areas ?? [],
      observedAt: doneAt,
      kind: 'confirmed',
      label: shortLabel(row.text),
    });
  }
  return evidence.sort(byInstant);
}

/**
 * Tower's items as commitments.
 *
 * A hard due time, minutes, a pin and areas come from the item's link and from
 * nowhere else. `effort` is a category and becomes nothing.
 *
 * `expects_by` is a day somebody hoped for, often one the capture parser
 * guessed. It becomes `dueDay` only while that day is today or still ahead.
 * Once it has gone by it becomes nothing at all here: an item the owner never
 * gave a due time must not come back after ten days away as something that
 * "was due" and raise a light over it. That would be a backlog made out of
 * hopes. It is still in Tower, under follow up, exactly as before.
 */
export function towerCommitments(rows: readonly TowerItemRow[], links: Links, today: string): Commitment[] {
  return rows
    .map((row): Commitment => {
      const link = links.get(towerRef(row.id));
      const commitment: Commitment = {
        ref: towerRef(row.id),
        title: row.text,
        areas: link?.areas ?? [],
        status: COMMITMENT_STATUS[row.status],
        pinned: link?.pinned ?? false,
        isEvent: row.is_event,
        rev: towerRev(row),
      };
      if (link !== undefined && link.dueAt !== null) commitment.dueMs = Date.parse(link.dueAt);
      if (link !== undefined && link.estimateMin !== null) commitment.estimateMin = link.estimateMin;
      if (isLocalDay(row.expects_by) && row.expects_by >= today) commitment.dueDay = row.expects_by;
      const doneAt = Date.parse(row.done_at ?? '');
      if (row.status === 'done' && Number.isFinite(doneAt)) commitment.doneAtMs = doneAt;
      return commitment;
    })
    .sort((a, b) => compareCodeUnits(a.ref, b.ref));
}

// ============================================================================
// Calendar
// ============================================================================

/** The part of `useCalendar`'s answer the projection needs. */
export type CalendarSnapshot = {
  mirror: CalendarMirror | null;
  /** False until the first cache read settles. */
  loaded: boolean;
  configured: boolean;
  error: string | null;
  stale: boolean;
};

/**
 * The parser's own words for a file it cannot read, asked of the parser.
 *
 * `useCalendar` reports a failed refresh and an unreadable file through one
 * `error` string, and they are different facts: the first means nothing has
 * arrived, the second that something did and it is broken. Collected here
 * rather than copied, so rewording one in `calendar.ts` cannot quietly turn
 * "unreadable" into "never synced".
 */
const UNREADABLE: ReadonlySet<string | null> = new Set(
  ['', '0', '{}', '{"generated_at":"2000-01-01T00:00:00Z"}'].map((text) => parseCalendar(text).error)
);

/** Each event once. Two entries under one id are one event, and the same one of them is kept on every device. */
function distinctEvents(events: readonly CalendarEvent[]): CalendarEvent[] {
  const ordered = [...events].sort(
    (a, b) =>
      compareCodeUnits(a.start, b.start) ||
      compareCodeUnits(a.end, b.end) ||
      compareCodeUnits(a.id, b.id) ||
      compareCodeUnits(a.calendar, b.calendar) ||
      compareCodeUnits(a.title, b.title)
  );
  const byId = new Map<string, CalendarEvent>();
  for (const event of ordered) if (!byId.has(event.id)) byId.set(event.id, event);
  return [...byId.values()];
}

/** Every calendar entry in the window, as what it is: a plan. Its time passing does not make it anything else. */
export function calendarEvidence(
  mirror: CalendarMirror | null,
  mappings: AreaMappings,
  links: Links,
  window: EvidenceWindow
): Evidence[] {
  const days = new Set([...window.days, window.tomorrow]);
  const evidence: Evidence[] = [];
  const inWindow = (mirror?.events ?? []).filter((event) =>
    daysTouched(event, window.timeZone).some((day) => days.has(day))
  );
  for (const event of distinctEvents(inWindow)) {
    // An all-day date is that date everywhere; a timed event already under way
    // when the window opens is placed at the opening.
    const first = daysTouched(event, window.timeZone).find((day) => days.has(day));
    if (first === undefined) continue;
    const at = event.allDay ? startOfLocalDayMs(first, window.timeZone) : Math.max(Date.parse(event.start), window.startMs);
    evidence.push({
      ref: calendarRef(event.id),
      areas: eventAreas(event, mappings, links),
      observedAt: at,
      kind: 'planned',
      label: event.title,
    });
  }
  return evidence.sort(byInstant);
}

function unavailable(calendar: CalendarSnapshot): CalendarInput {
  const input: CalendarInput = { status: 'unavailable', events: [], allDay: [] };
  // Before the first read settles there is no reason to give. Naming one would
  // flash "not connected" at an owner who is.
  if (!calendar.loaded) return input;
  if (calendar.error !== null && UNREADABLE.has(calendar.error)) input.reason = 'unreadable';
  else input.reason = calendar.configured ? 'never-synced' : 'not-connected';
  return input;
}

/**
 * The calendar as far as it can honestly be read.
 *
 * An empty `current` calendar says the day is free, so `current` is only given
 * to a mirror that is fresh AND covers today. One whose window ended last week
 * is not an empty week.
 */
export function calendarInput(
  calendar: CalendarSnapshot,
  mappings: AreaMappings,
  links: Links,
  window: EvidenceWindow
): CalendarInput {
  const { mirror } = calendar;
  if (mirror === null) return unavailable(calendar);

  const { today, tomorrow, timeZone } = window;
  const input: CalendarInput = { status: 'current', events: [], allDay: [] };
  if (isLocalDay(mirror.window.start)) input.coversFromDay = mirror.window.start;
  if (isLocalDay(mirror.window.end)) input.coversToDay = mirror.window.end;
  const covered =
    (input.coversFromDay === undefined || input.coversFromDay <= today) &&
    (input.coversToDay === undefined || input.coversToDay >= today);
  if (calendar.stale || !covered) input.status = 'stale';
  // How old the mirror says it is, so a stale one can say "last synced three
  // hours ago" instead of only that it may be out of date.
  if (Number.isFinite(mirror.generatedAt)) input.syncedAtMs = mirror.generatedAt;

  const near = mirror.events.filter((event) => {
    const days = daysTouched(event, timeZone);
    return days.includes(today) || (!event.allDay && days.includes(tomorrow));
  });
  for (const event of distinctEvents(near)) {
    if (event.allDay) {
      input.allDay.push({ ref: calendarRef(event.id), title: event.title, calendar: event.calendar });
      continue;
    }
    const startMs = Date.parse(event.start);
    const endMs = Date.parse(event.end);
    input.events.push({
      ref: calendarRef(event.id),
      title: event.title,
      startMs,
      // An end that cannot be read, or that runs backwards, is no duration. It
      // is not an hour somebody made up.
      endMs: Number.isFinite(endMs) && endMs > startMs ? endMs : startMs,
      areas: eventAreas(event, mappings, links),
      calendar: event.calendar,
    });
  }
  input.events.sort(byStart);
  return input;
}

function byStart(a: CalendarAnchor, b: CalendarAnchor): number {
  return a.startMs - b.startMs || a.endMs - b.endMs || compareCodeUnits(a.ref, b.ref);
}

// ============================================================================
// Reports
// ============================================================================

/** What the owner said outright about an area or a morning. Carried as said. */
export function reportEvidence(reports: readonly AreaReportRow[], window: EvidenceWindow): Evidence[] {
  const days = new Set(window.days);
  const evidence: Evidence[] = [];
  for (const report of reports) {
    if (!days.has(report.day)) continue;
    const fact: Evidence = {
      ref: `report:${report.id}`,
      areas: report.areas,
      observedAt: instantOn(report.day, report.at, window.timeZone),
      kind: 'reported',
    };
    if (report.stance !== null) fact.stance = report.stance;
    if (report.morningPart !== null) fact.morningPart = report.morningPart;
    if (report.note !== null && report.note.length > 0) fact.label = shortLabel(report.note);
    evidence.push(fact);
  }
  return evidence.sort(byInstant);
}

// ============================================================================
// What an assistant said, and the owner accepted
// ============================================================================

/*
 * Only `applied` receipts, and only the ones whose payload still reads. A
 * constraint is not here: accepting one made a context, and it arrives with
 * the rest of the profile, where the owner can edit or end it.
 */

const exchangeRef = (id: string): string => `exchange:${id}`;

/** Areas the owner linked to an accepted item, else the ones it came with. */
function acceptedAreas(row: ExchangeRow, areas: Area[], links: Links): Area[] {
  const link = links.get(exchangeRef(row.id));
  return link?.hasAreas ? link.areas : areas;
}

/** Accepted deadlines. The due time was stated outright, so it is a hard one; the owner's own link still outranks it. */
export function exchangeCommitments(rows: readonly ExchangeRow[], links: Links): Commitment[] {
  const commitments: Commitment[] = [];
  for (const row of rows) {
    const deadline = row.type === 'deadline' && row.status === 'applied' ? readPayload('deadline', row.payload) : null;
    if (deadline === null) continue;
    const link = links.get(exchangeRef(row.id));
    const commitment: Commitment = {
      ref: exchangeRef(row.id),
      title: deadline.title,
      areas: acceptedAreas(row, deadline.areas, links),
      status: row.doneAt === null ? 'open' : 'done',
      dueMs: Date.parse(link?.dueAt ?? deadline.dueAt),
      pinned: link?.pinned ?? false,
      isEvent: false,
      rev: exchangeRev(row),
    };
    const minutes = link?.estimateMin ?? deadline.estimateMin;
    if (minutes !== null) commitment.estimateMin = minutes;
    if (row.doneAt !== null) commitment.doneAtMs = Date.parse(row.doneAt);
    commitments.push(commitment);
  }
  return commitments.sort((a, b) => compareCodeUnits(a.ref, b.ref));
}

/**
 * Accepted fixed times touching today or tomorrow.
 *
 * One that names a mirror event which is also here is left to the mirror: that
 * copy moves when the calendar does, and showing both would put one meeting on
 * the water twice.
 */
export function exchangeAnchors(
  rows: readonly ExchangeRow[],
  links: Links,
  window: EvidenceWindow,
  onCalendar: ReadonlySet<string>
): CalendarAnchor[] {
  const opens = startOfLocalDayMs(window.today, window.timeZone);
  const anchors: CalendarAnchor[] = [];
  for (const row of rows) {
    const anchor = row.type === 'anchor' && row.status === 'applied' ? readPayload('anchor', row.payload) : null;
    if (anchor === null || (anchor.eventId !== null && onCalendar.has(calendarRef(anchor.eventId)))) continue;
    const startMs = Date.parse(anchor.startAt);
    const endMs = Date.parse(anchor.endAt);
    if (endMs <= opens || startMs >= window.plansEndMs) continue;
    anchors.push({
      ref: exchangeRef(row.id),
      title: anchor.title,
      startMs,
      endMs,
      areas: acceptedAreas(row, anchor.areas, links),
      calendar: row.origin,
    });
  }
  return anchors.sort(byStart);
}

/** An accepted time is a plan, as every scheduled thing is. An accepted deadline is a fact once the owner finished it. */
export function exchangeEvidence(rows: readonly ExchangeRow[], links: Links, window: EvidenceWindow): Evidence[] {
  const evidence: Evidence[] = [];
  for (const row of rows) {
    const ref = exchangeRef(row.id);
    if (row.type === 'anchor' && row.status === 'applied') {
      const anchor = readPayload('anchor', row.payload);
      const observedAt = Date.parse(anchor?.startAt ?? '');
      if (anchor === null || !covers(window, 'planned', observedAt)) continue;
      const fact: Evidence = { ref, areas: acceptedAreas(row, anchor.areas, links), observedAt, kind: 'planned', label: anchor.title };
      if (anchor.eventId !== null) fact.sameAs = calendarRef(anchor.eventId);
      evidence.push(fact);
    }
    // Finished is finished, even where the source has cancelled it since.
    const deadline = row.type === 'deadline' && row.doneAt !== null ? readPayload('deadline', row.payload) : null;
    const doneAt = Date.parse(row.doneAt ?? '');
    if (deadline !== null && covers(window, 'confirmed', doneAt)) {
      evidence.push({ ref, areas: acceptedAreas(row, deadline.areas, links), observedAt: doneAt, kind: 'confirmed', label: deadline.title });
    }
  }
  return evidence.sort(byInstant);
}

// ============================================================================
// All of it
// ============================================================================

/**
 * Everything the projection is computed from, read in one breath.
 *
 * No network, and nothing written. The awaits all come before `hydrate`; after
 * it every read is synchronous against one session, so a background pull
 * landing mid-way cannot hand back half of yesterday and half of today.
 */
export async function buildProjectionInput(args: {
  nowMs: number;
  calendar: CalendarSnapshot;
}): Promise<ProjectionInput> {
  const { nowMs, calendar } = args;
  const [device, lastCommand] = await Promise.all([readDeviceTier(), getLastCommand()]);
  await hydrate();

  const profile = profileFrom(device);
  const { mappings, timeZone } = profile.preferences;
  const window = evidenceWindow(nowMs, timeZone);
  const links: Links = new Map(readAreaLinkRows().map((row) => [row.id, row]));
  const tower = readTowerItemRows();
  const accepted = readExchangeRows();

  const mirrored = calendarInput(calendar, mappings, links, window);
  const onCalendar = new Set(mirrored.events.map((event) => event.ref));
  const anchors = exchangeAnchors(accepted, links, window, onCalendar);

  return {
    nowMs,
    profile,
    evidence: [
      ...pulseEvidence(readPulseRows(), mappings, links, window),
      ...habitEvidence(readMergedHabitCompletions(), readHabits(), mappings, window),
      ...towerEvidence(tower, links, window),
      ...calendarEvidence(calendar.mirror, mappings, links, window),
      ...reportEvidence(readAreaReportRows(), window),
      ...exchangeEvidence(accepted, links, window),
    ].sort(byInstant),
    commitments: [...exchangeCommitments(accepted, links), ...towerCommitments(tower, links, window.today)],
    // A time the owner accepted is known whether or not the calendar can be
    // read, so it is here either way. It says nothing about the calendar: an
    // unavailable one stays unavailable.
    calendar: { ...mirrored, events: [...mirrored.events, ...anchors].sort(byStart) },
    lastCommand,
  };
}
