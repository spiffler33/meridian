/**
 * The envelope — everything Meridian and an external assistant may say to each
 * other, and nothing else.
 *
 * The assistant owns logistics: bookings, mail, reminders, receipts. Meridian
 * owns direction. What crosses between them is small and typed: a confirmed
 * time, a deadline, a correction to one of those, a temporary constraint, a
 * cancellation; and outward, a summary the owner approved line by line, or a
 * question. docs/meridian-2027/EXCHANGE.md is the contract in prose.
 *
 * Validation is an allowlist at every level. A field that is not named here is
 * an error rather than something to skip past, because the interesting extra
 * fields are exactly the ones that must not come in: a mail body, an amount, a
 * guest list, a whole calendar. Titles are one short line. A batch is small.
 *
 * Pure, and free of storage: the relay in `worker/` checks the same envelope
 * with this same file.
 */

import type { Area, DayWindow } from '../direction/types';
import { AREAS } from '../direction/types';
import { complete, isFields, Reading, within } from './reading';
import type { Issue } from './reading';

export const ENVELOPE_FORMAT = 'meridian.exchange';
export const ENVELOPE_VERSION = 1;

/** The name this app signs with. Anything arriving under it is our own, come back. */
export const OWN_ORIGIN = 'meridian';

/** Refused unread past this. Twenty ordinary envelopes come to about a quarter of it. */
export const BATCH_MAX_CHARS = 40_000;
/** One envelope, serialised. The relay measures bodies against the same figure. */
export const ENVELOPE_MAX_CHARS = 4_000;
/** Enough for a day's worth of changes, and far too few to be a calendar. */
export const BATCH_MAX_ITEMS = 20;

const MAX_ORIGIN = 40;
const MAX_ID = 120;
const MAX_TITLE = 120;
const MAX_LABEL = 60;
export const QUESTION_MAX = 280;
/** Sources count their own way, and a timestamp is a perfectly good revision. */
const MAX_REVISION = Number.MAX_SAFE_INTEGER;
const MAX_ESTIMATE_MIN = 24 * 60;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** An anchor is something to show up to. A longer stretch is a constraint. */
const MAX_ANCHOR_MS = 24 * HOUR_MS;
/** A constraint is temporary by definition, so it always has an end, and not a distant one. */
const MAX_CONSTRAINT_DAYS = 92;

/** No colon: `<origin>:<originId>` has to come apart at the first one. */
const ORIGIN_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789-_.';
const ID_ALPHABET = `${ORIGIN_ALPHABET}ABCDEFGHIJKLMNOPQRSTUVWXYZ:@/+=~`;

// ============================================================================
// Shapes
// ============================================================================

/** A confirmed scheduled thing: somewhere to be, with both ends known. */
export type AnchorPayload = {
  title: string;
  startAt: string;
  endAt: string;
  areas: Area[];
  /** The calendar mirror's own id for this event, when it is on there too. Then it is shown once. */
  eventId: string | null;
};

/** Something due. Minutes only when the source states them; never a guess. */
export type DeadlinePayload = {
  title: string;
  dueAt: string;
  estimateMin: number | null;
  areas: Area[];
};

/** A temporary stretch of local days, in the envelope's zone. Becomes a context. */
export type ConstraintPayload = {
  label: string;
  heading: string | null;
  startDay: string;
  /** The LAST included day. */
  endDay: string;
  areas: Area[];
  window: DayWindow | null;
  effect: 'protect' | 'emphasise' | 'ease';
};

/** What was wrong about an earlier item: only the fields that change. */
export type CorrectionChanges = {
  title?: string;
  startAt?: string;
  endAt?: string;
  dueAt?: string;
  estimateMin?: number | null;
  startDay?: string;
  endDay?: string;
};

export type CorrectionPayload = {
  /** The `originId` of the item it corrects, at the same origin. */
  target: string;
  /** The revision of that item being corrected. One that has moved on since is not. */
  targetRevision: number;
  changes: CorrectionChanges;
};

export type CancelPayload = {
  target: string;
  /** Cancels the item up to and including this revision. */
  targetRevision: number;
};

/** One line of an approved summary, as data. Never a title, a name or a note. */
export type SummaryPayload = {
  span: 'day' | 'week';
  fromDay: string;
  toDay: string;
  /** How many local days in the range have anything recorded. An area not listed was left out. */
  areas: { area: Area; days: number }[];
  commitments: { areas: Area[]; dueAt: string | null; dueDay: string | null; estimateMin: number | null }[];
  /** Fixed times still ahead, as times and nothing else. */
  fixed: { startAt: string; endAt: string }[];
  /** What is not known, by code. */
  uncertain: Uncertainty[];
  question: string | null;
};

export type Uncertainty = 'calendar-unavailable' | 'calendar-stale' | 'days-unrecorded';

export type RequestPayload = {
  question: string;
  areas: Area[];
  /** The last local day an answer is any use. */
  neededBy: string | null;
};

export type PayloadOf = {
  anchor: AnchorPayload;
  deadline: DeadlinePayload;
  correction: CorrectionPayload;
  constraint: ConstraintPayload;
  cancel: CancelPayload;
  summary: SummaryPayload;
  request: RequestPayload;
};

export type EnvelopeType = keyof PayloadOf;
export type InboundType = 'anchor' | 'deadline' | 'correction' | 'constraint' | 'cancel';
export type OutboundType = 'summary' | 'request';

/** The three that put something in front of the owner. The other two act on one of them. */
export type SubjectType = 'anchor' | 'deadline' | 'constraint';

export const INBOUND_TYPES: readonly InboundType[] = ['anchor', 'deadline', 'correction', 'constraint', 'cancel'];
export const OUTBOUND_TYPES: readonly OutboundType[] = ['summary', 'request'];
const ALL_TYPES: readonly EnvelopeType[] = [...INBOUND_TYPES, ...OUTBOUND_TYPES];

type EnvelopeOf<T extends EnvelopeType> = {
  format: typeof ENVELOPE_FORMAT;
  version: typeof ENVELOPE_VERSION;
  /** Who says so: one stable name per source. */
  origin: string;
  /** That source's own stable id for the item. With `origin`, it is the item. */
  originId: string;
  /** Rises whenever the source changes the item. A lower one is old news. */
  revision: number;
  type: T;
  /** When this came to be, by the source's clock: when the booking was confirmed, not when it is for. */
  occurredAt: string;
  /** The zone the source means its local days in. */
  zone: string;
  /** After this it is not worth telling anyone. */
  expiresAt: string | null;
  /** Ties an answer to the request it answers. */
  correlationId: string | null;
  payload: PayloadOf[T];
};

/** Distributed, so narrowing on `type` narrows `payload`. */
export type Envelope<T extends EnvelopeType = EnvelopeType> = T extends EnvelopeType ? EnvelopeOf<T> : never;
export type InboundEnvelope = Envelope<InboundType>;
export type OutboundEnvelope = Envelope<OutboundType>;

export function isInbound(envelope: Envelope): envelope is InboundEnvelope {
  return (INBOUND_TYPES as readonly string[]).includes(envelope.type);
}

// ============================================================================
// Payload readers
// ============================================================================

const readAreas = (reading: Reading, value: unknown, path: string): Area[] | undefined =>
  value === undefined ? [] : reading.areas(value, path);

/** Days from one local date to another. Dates only, so no zone and no clock change is involved. */
function daysBetween(startDay: string, endDay: string): number {
  return Math.round((Date.parse(`${endDay}T00:00:00Z`) - Date.parse(`${startDay}T00:00:00Z`)) / DAY_MS);
}

function readAnchor(reading: Reading, value: unknown, path: string): AnchorPayload | undefined {
  const fields = reading.object(value, path, ['title', 'startAt', 'endAt', 'areas', 'eventId']);
  if (fields === undefined) return undefined;
  const at = (key: string) => within(path, key);
  const anchor = complete({
    title: reading.line(fields.title, at('title'), MAX_TITLE),
    startAt: reading.instant(fields.startAt, at('startAt')),
    // Required. An anchor with no end would need a length, and there is nobody
    // to ask for one: inventing an hour is how a free afternoon disappears.
    endAt: reading.instant(fields.endAt, at('endAt')),
    areas: readAreas(reading, fields.areas, at('areas')),
    eventId: reading.optional(fields.eventId, (v) => reading.line(v, at('eventId'), MAX_ID)),
  });
  if (anchor === undefined) return undefined;
  const length = Date.parse(anchor.endAt) - Date.parse(anchor.startAt);
  if (length <= 0) return reading.fail(at('endAt'), 'must be after startAt');
  if (length > MAX_ANCHOR_MS) return reading.fail(at('endAt'), 'is more than a day after startAt; that is a constraint');
  return anchor;
}

function readDeadline(reading: Reading, value: unknown, path: string): DeadlinePayload | undefined {
  const fields = reading.object(value, path, ['title', 'dueAt', 'estimateMin', 'areas']);
  if (fields === undefined) return undefined;
  const at = (key: string) => within(path, key);
  return complete({
    title: reading.line(fields.title, at('title'), MAX_TITLE),
    dueAt: reading.instant(fields.dueAt, at('dueAt')),
    estimateMin: reading.optional(fields.estimateMin, (v) => reading.whole(v, at('estimateMin'), 1, MAX_ESTIMATE_MIN)),
    areas: readAreas(reading, fields.areas, at('areas')),
  });
}

function readConstraint(reading: Reading, value: unknown, path: string): ConstraintPayload | undefined {
  const fields = reading.object(value, path, ['label', 'heading', 'startDay', 'endDay', 'areas', 'window', 'effect']);
  if (fields === undefined) return undefined;
  const at = (key: string) => within(path, key);
  const constraint = complete({
    label: reading.line(fields.label, at('label'), MAX_LABEL),
    heading: reading.optional(fields.heading, (v) => reading.line(v, at('heading'), MAX_LABEL)),
    startDay: reading.day(fields.startDay, at('startDay')),
    endDay: reading.day(fields.endDay, at('endDay')),
    areas: readAreas(reading, fields.areas, at('areas')),
    window: reading.optional(fields.window, (v) => reading.window(v, at('window'))),
    effect: reading.choice(fields.effect, at('effect'), ['protect', 'emphasise', 'ease'] as const),
  });
  if (constraint === undefined) return undefined;
  const days = daysBetween(constraint.startDay, constraint.endDay);
  if (days < 0) return reading.fail(at('endDay'), 'must not be before startDay');
  if (days >= MAX_CONSTRAINT_DAYS) return reading.fail(at('endDay'), `must be within ${MAX_CONSTRAINT_DAYS} days of startDay`);
  return constraint;
}

const CHANGE_KEYS = ['title', 'startAt', 'endAt', 'dueAt', 'estimateMin', 'startDay', 'endDay'];

function readChanges(reading: Reading, value: unknown, path: string): CorrectionChanges | undefined {
  const fields = reading.object(value, path, CHANGE_KEYS);
  if (fields === undefined) return undefined;
  const at = (key: string) => within(path, key);
  const changes: CorrectionChanges = {};
  let sound = true;
  const take = <K extends keyof CorrectionChanges>(key: K, read: (value: unknown, path: string) => CorrectionChanges[K] | undefined) => {
    if (fields[key] === undefined) return;
    const next = read(fields[key], at(key));
    if (next === undefined) sound = false;
    else changes[key] = next;
  };
  take('title', (v, where) => reading.line(v, where, MAX_TITLE));
  for (const key of ['startAt', 'endAt', 'dueAt'] as const) take(key, (v, where) => reading.instant(v, where));
  for (const key of ['startDay', 'endDay'] as const) take(key, (v, where) => reading.day(v, where));
  take('estimateMin', (v, where) => (v === null ? null : reading.whole(v, where, 1, MAX_ESTIMATE_MIN)));
  if (!sound) return undefined;
  return Object.keys(changes).length > 0 ? changes : reading.fail(path, 'changes nothing');
}

const readTarget = (reading: Reading, value: unknown, path: string) => reading.token(value, path, MAX_ID, ID_ALPHABET);
const readRevision = (reading: Reading, value: unknown, path: string) => reading.whole(value, path, 0, MAX_REVISION);

function readCorrection(reading: Reading, value: unknown, path: string): CorrectionPayload | undefined {
  const fields = reading.object(value, path, ['target', 'targetRevision', 'changes']);
  if (fields === undefined) return undefined;
  return complete({
    target: readTarget(reading, fields.target, within(path, 'target')),
    targetRevision: readRevision(reading, fields.targetRevision, within(path, 'targetRevision')),
    changes: readChanges(reading, fields.changes, within(path, 'changes')),
  });
}

function readCancel(reading: Reading, value: unknown, path: string): CancelPayload | undefined {
  const fields = reading.object(value, path, ['target', 'targetRevision']);
  if (fields === undefined) return undefined;
  return complete({
    target: readTarget(reading, fields.target, within(path, 'target')),
    targetRevision: readRevision(reading, fields.targetRevision, within(path, 'targetRevision')),
  });
}

const UNCERTAINTIES: readonly Uncertainty[] = ['calendar-unavailable', 'calendar-stale', 'days-unrecorded'];
/** A summary is a page, not an export. */
export const SUMMARY_MAX_ENTRIES = 12;

function readSummary(reading: Reading, value: unknown, path: string): SummaryPayload | undefined {
  const fields = reading.object(value, path, [
    'span', 'fromDay', 'toDay', 'areas', 'commitments', 'fixed', 'uncertain', 'question',
  ]);
  if (fields === undefined) return undefined;
  const at = (key: string) => within(path, key);
  return complete({
    span: reading.choice(fields.span, at('span'), ['day', 'week'] as const),
    fromDay: reading.day(fields.fromDay, at('fromDay')),
    toDay: reading.day(fields.toDay, at('toDay')),
    areas: reading.list(fields.areas, at('areas'), AREAS.length, (item, where) => {
      const entry = reading.object(item, where, ['area', 'days']);
      return entry && complete({
        area: reading.choice(entry.area, within(where, 'area'), AREAS),
        days: reading.whole(entry.days, within(where, 'days'), 0, 31),
      });
    }),
    commitments: reading.list(fields.commitments, at('commitments'), SUMMARY_MAX_ENTRIES, (item, where) => {
      const entry = reading.object(item, where, ['areas', 'dueAt', 'dueDay', 'estimateMin']);
      return entry && complete({
        areas: readAreas(reading, entry.areas, within(where, 'areas')),
        dueAt: reading.optional(entry.dueAt, (v) => reading.instant(v, within(where, 'dueAt'))),
        dueDay: reading.optional(entry.dueDay, (v) => reading.day(v, within(where, 'dueDay'))),
        estimateMin: reading.optional(entry.estimateMin, (v) => reading.whole(v, within(where, 'estimateMin'), 1, MAX_ESTIMATE_MIN)),
      });
    }),
    fixed: reading.list(fields.fixed, at('fixed'), SUMMARY_MAX_ENTRIES, (item, where) => {
      const entry = reading.object(item, where, ['startAt', 'endAt']);
      return entry && complete({
        startAt: reading.instant(entry.startAt, within(where, 'startAt')),
        endAt: reading.instant(entry.endAt, within(where, 'endAt')),
      });
    }),
    uncertain: reading.list(fields.uncertain, at('uncertain'), UNCERTAINTIES.length, (item, where) => reading.choice(item, where, UNCERTAINTIES)),
    question: reading.optional(fields.question, (v) => reading.line(v, at('question'), QUESTION_MAX)),
  });
}

function readRequest(reading: Reading, value: unknown, path: string): RequestPayload | undefined {
  const fields = reading.object(value, path, ['question', 'areas', 'neededBy']);
  if (fields === undefined) return undefined;
  return complete({
    question: reading.line(fields.question, within(path, 'question'), QUESTION_MAX),
    areas: readAreas(reading, fields.areas, within(path, 'areas')),
    neededBy: reading.optional(fields.neededBy, (v) => reading.day(v, within(path, 'neededBy'))),
  });
}

const PAYLOADS: { [T in EnvelopeType]: (reading: Reading, value: unknown, path: string) => PayloadOf[T] | undefined } = {
  anchor: readAnchor,
  deadline: readDeadline,
  correction: readCorrection,
  constraint: readConstraint,
  cancel: readCancel,
  summary: readSummary,
  request: readRequest,
};

/**
 * A stored payload read back as what it was, or null.
 *
 * A receipt lives in a journal that can be edited by hand, so the payload that
 * was checked on the way in is checked again on the way out, by the same rules.
 */
export function readPayload<T extends EnvelopeType>(type: T, payload: unknown): PayloadOf[T] | null {
  const reading = new Reading('refuse');
  const read = PAYLOADS[type](reading, payload, 'payload') as PayloadOf[T] | undefined;
  return read === undefined || reading.errors.length > 0 ? null : read;
}

// ============================================================================
// Envelopes
// ============================================================================

export type EnvelopeParse = { ok: true; envelope: Envelope } | { ok: false; errors: Issue[] };

const ENVELOPE_KEYS = [
  'format', 'version', 'origin', 'originId', 'revision', 'type', 'occurredAt', 'zone', 'expiresAt', 'correlationId', 'payload',
];

/** Check one value as an envelope. Never throws; every problem comes back by path. */
export function parseEnvelope(value: unknown): EnvelopeParse {
  if (!isFields(value) || value.format !== ENVELOPE_FORMAT) {
    return { ok: false, errors: [{ path: 'format', message: `must be "${ENVELOPE_FORMAT}"` }] };
  }
  if (value.version !== ENVELOPE_VERSION) {
    return { ok: false, errors: [{ path: 'version', message: `must be ${ENVELOPE_VERSION}, the only version this build reads` }] };
  }

  const reading = new Reading('refuse');
  reading.object(value, '', ENVELOPE_KEYS);
  const type = reading.choice(value.type, 'type', ALL_TYPES);
  const envelope = complete({
    format: ENVELOPE_FORMAT,
    version: ENVELOPE_VERSION,
    origin: reading.token(value.origin, 'origin', MAX_ORIGIN, ORIGIN_ALPHABET),
    originId: reading.token(value.originId, 'originId', MAX_ID, ID_ALPHABET),
    revision: readRevision(reading, value.revision, 'revision'),
    type,
    occurredAt: reading.instant(value.occurredAt, 'occurredAt'),
    zone: reading.zone(value.zone, 'zone'),
    expiresAt: reading.optional(value.expiresAt, (v) => reading.instant(v, 'expiresAt')),
    correlationId: reading.optional(value.correlationId, (v) => reading.token(v, 'correlationId', MAX_ID, ID_ALPHABET)),
    payload: type === undefined ? undefined : PAYLOADS[type](reading, value.payload, 'payload'),
  });
  // Measured after reading, on what would actually be carried.
  if (envelope !== undefined && JSON.stringify(envelope).length > ENVELOPE_MAX_CHARS) {
    reading.fail('', `must be at most ${ENVELOPE_MAX_CHARS} characters`);
  }
  if (envelope === undefined || reading.errors.length > 0) return { ok: false, errors: reading.errors };
  return { ok: true, envelope: envelope as Envelope };
}

/** One entry of a batch that could not be read, by its place in it. */
export type RefusedEntry = { at: number; errors: Issue[] };

export type BatchParse = {
  envelopes: Envelope[];
  /** Entries that are not envelopes. The rest of the batch is unaffected. */
  refused: RefusedEntry[];
  /** Why none of it could be read, when none of it could. */
  error: string | null;
};

const nothing = (error: string): BatchParse => ({ envelopes: [], refused: [], error });

/**
 * Text from outside, as envelopes: one, or a list of up to twenty.
 *
 * Each entry stands on its own. One malformed deadline must not lose the
 * cancellation next to it.
 */
export function parseBatch(text: string): BatchParse {
  if (text.trim().length === 0) return nothing('there is nothing here');
  if (text.length > BATCH_MAX_CHARS) return nothing('this is far larger than an exchange can be');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return nothing('this is not readable JSON; paste only the envelope, or the list of them');
  }
  const entries: unknown[] = Array.isArray(body) ? body : [body];
  if (entries.length === 0) return nothing('there is nothing here');
  if (entries.length > BATCH_MAX_ITEMS) return nothing(`an exchange holds at most ${BATCH_MAX_ITEMS} items`);

  const batch: BatchParse = { envelopes: [], refused: [], error: null };
  entries.forEach((entry, at) => {
    const parsed = parseEnvelope(entry);
    if (parsed.ok) batch.envelopes.push(parsed.envelope);
    else batch.refused.push({ at, errors: parsed.errors });
  });
  return batch;
}

/** The item an envelope is about, whatever its revision: `<origin>:<originId>`. */
export function itemKey(envelope: Pick<Envelope, 'origin' | 'originId'>): string {
  return `${envelope.origin}:${envelope.originId}`;
}
