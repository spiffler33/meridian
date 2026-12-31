/**
 * The inbox — what an incoming batch amounts to, and what accepting one item does.
 *
 * Two halves, kept apart on purpose.
 *
 * **Deciding is pure.** `classifyInbox` takes the receipts this app already
 * holds, a batch and a clock, and says of each item what it is: new, seen
 * before, overtaken, over, our own words come back, cancelled, or a question.
 * It writes nothing and applies nothing. Nothing in this file ever applies an
 * item because of what it was classified as; the owner does that, one at a time.
 *
 * **Applying is one commit.** `applyInbound` judges the item again against what
 * is stored at that moment — a preview can sit on screen for an hour, and the
 * other device may have answered meanwhile — and then writes its receipt and
 * its effect together, or neither.
 *
 * The receipt is the memory. Its id is the item (`<origin>:<originId>`) and it
 * holds the highest revision acted on, so a retransmission is recognised by
 * arithmetic. A cancelled item keeps its receipt for good: that is what stands
 * between an old message replayed from somebody's outbox and a cancelled
 * afternoon coming back to life.
 */

import { DEFAULT_AREA_LABELS } from '../direction/types';
import type { Area } from '../direction/types';
import { ENTITY } from '../lib/entities';
import type { EventDraft } from '../lib/entities';
import { exchangeRowId, readExchangeRows, toContextRow } from '../lib/directionRows';
import type { ExchangeRow } from '../lib/directionRows';
import { startOfLocalDayMs } from '../lib/ledger';
import {
  amendProfile,
  changedFields,
  fieldsOf,
  holderOf,
  nextContextRow,
  ownValue,
  sameValue,
  withRecord,
} from '../services/direction';
import type { ContextInput, ProfileTier, Tiers } from '../services/direction';
import { addDays } from '../utils/dates';
import { isInbound, itemKey, OWN_ORIGIN, readPayload } from './envelope';
import type {
  ConstraintPayload,
  CorrectionChanges,
  CorrectionPayload,
  Envelope,
  InboundEnvelope,
  InboundType,
  PayloadOf,
  SubjectType,
} from './envelope';
import type { Fields } from './reading';
import { areaNames, dayWords, instantWords, minutesWords, spanWords } from './words';

// ============================================================================
// Verdicts
// ============================================================================

/**
 *  - `new`         — nothing here knows of it;
 *  - `superseding` — a later version of something already decided;
 *  - `duplicate`   — the same version again, or it says what is already so;
 *  - `stale`       — an older version, or about one;
 *  - `expired`     — past its own expiry, or simply over;
 *  - `echo`        — our own words come back;
 *  - `cancelled`   — the source took it back, and this is a replay;
 *  - `ambiguous`   — two readings are possible, and only the owner can say.
 *
 * Only `new`, `superseding` and `ambiguous` wait for anybody.
 */
export type InboxVerdict =
  | 'new'
  | 'superseding'
  | 'duplicate'
  | 'stale'
  | 'expired'
  | 'echo'
  | 'cancelled'
  | 'ambiguous';

export type InboxChoice = { id: 'accept' | 'dismiss'; label: string };

export type InboxItem = {
  /** Its place in the batch. */
  at: number;
  envelope: Envelope;
  verdict: InboxVerdict;
  /** One sentence saying why. For `ambiguous`, the question. */
  reason: string;
  /** What the owner may answer. Empty when there is nothing to decide. */
  choices: InboxChoice[];
};

const ACCEPT_OR_NOT: InboxChoice[] = [
  { id: 'accept', label: 'Accept' },
  { id: 'dismiss', label: 'Set aside' },
];

type Judgement = Pick<InboxItem, 'verdict' | 'reason' | 'choices'>;

const settled = (verdict: InboxVerdict, reason: string): Judgement => ({ verdict, reason, choices: [] });
const offered = (verdict: 'new' | 'superseding', reason: string): Judgement => ({ verdict, reason, choices: ACCEPT_OR_NOT });
const asked = (question: string, accept: string, dismiss: string): Judgement => ({
  verdict: 'ambiguous',
  reason: question,
  choices: [
    { id: 'accept', label: accept },
    { id: 'dismiss', label: dismiss },
  ],
});
/** A question with only one sound answer: there is nothing here to accept it onto. */
const unplaceable = (reason: string): Judgement => ({
  verdict: 'ambiguous',
  reason,
  choices: [{ id: 'dismiss', label: 'Set it aside' }],
});

const SUBJECTS: readonly InboundType[] = ['anchor', 'deadline', 'constraint'];

function isSubject(envelope: Envelope): envelope is Envelope<SubjectType> {
  return (SUBJECTS as readonly string[]).includes(envelope.type);
}

/** When an item stops mattering by itself, whatever expiry it carries. A missed deadline still matters. */
function overAt(envelope: InboundEnvelope): number {
  if (envelope.type === 'anchor') return Date.parse(envelope.payload.endAt);
  if (envelope.type === 'constraint') return startOfLocalDayMs(addDays(envelope.payload.endDay, 1), envelope.zone);
  return Number.POSITIVE_INFINITY;
}

// ============================================================================
// Corrections
// ============================================================================

/** Which changes each kind of item can take. Anything else in a correction means it is about something different. */
const CORRECTABLE: Readonly<Record<SubjectType, readonly (keyof CorrectionChanges)[]>> = {
  anchor: ['title', 'startAt', 'endAt'],
  deadline: ['title', 'dueAt', 'estimateMin'],
  constraint: ['title', 'startDay', 'endDay'],
};

function subjectTypeOf(receipt: Pick<ExchangeRow, 'type'>): SubjectType | null {
  return receipt.type === 'anchor' || receipt.type === 'deadline' || receipt.type === 'constraint' ? receipt.type : null;
}

/**
 * An earlier payload with a correction laid over it, or null when the two do
 * not fit: the item has no such field, or the result would not have been let in
 * as an item of its own — an end before its start, a title too long.
 */
export function correctedPayload<T extends SubjectType>(
  type: T,
  payload: unknown,
  changes: CorrectionChanges
): PayloadOf[T] | null {
  const keys = Object.keys(changes) as (keyof CorrectionChanges)[];
  if (!keys.every((key) => CORRECTABLE[type].includes(key))) return null;
  const { title, ...rest } = changes;
  // What an item is called has one name in a correction, and two in the payloads.
  const named = title === undefined ? {} : type === 'constraint' ? { label: title } : { title };
  return readPayload(type, { ...(payload as object), ...rest, ...named });
}

// ============================================================================
// Classifying
// ============================================================================

export type InboxArgs = {
  /** Everything already decided. */
  receipts: readonly ExchangeRow[];
  batch: readonly Envelope[];
  nowMs: number;
};

/** What each item of a batch is. Pure; the answers come back in the batch's own order. */
export function classifyInbox({ receipts, batch, nowMs }: InboxArgs): InboxItem[] {
  const byId = new Map(receipts.map((row) => [row.id, row]));
  const inbound = batch.filter((envelope): envelope is InboundEnvelope => isInbound(envelope) && envelope.origin !== OWN_ORIGIN);

  const latest = new Map<string, number>();
  const cancelledHere = new Map<string, number>();
  const raise = (map: Map<string, number>, key: string, revision: number) =>
    map.set(key, Math.max(revision, map.get(key) ?? Number.NEGATIVE_INFINITY));
  for (const envelope of inbound) {
    raise(latest, itemKey(envelope), envelope.revision);
    if (envelope.type === 'cancel') {
      raise(cancelledHere, exchangeRowId(envelope.origin, envelope.payload.target), envelope.payload.targetRevision);
    }
  }

  /** Whether the batch itself brings the item a correction is about, at that revision. */
  const bringsTarget = (origin: string, { target, targetRevision }: CorrectionPayload): boolean =>
    inbound.some(
      (other) =>
        isSubject(other) && other.origin === origin && other.originId === target && other.revision === targetRevision
    );

  const judge = (envelope: Envelope, at: number): Judgement => {
    if (envelope.origin === OWN_ORIGIN) return settled('echo', 'This is something Meridian said, come back.');
    if (!isInbound(envelope)) return settled('echo', 'This is something Meridian says, not something it is told.');

    const key = itemKey(envelope);
    const receipt = byId.get(key);
    if (receipt !== undefined && envelope.revision <= receipt.revision) {
      if (receipt.status === 'cancelled') return settled('cancelled', 'It was cancelled. Hearing it again does not bring it back.');
      return envelope.revision === receipt.revision
        ? settled('duplicate', receipt.status === 'dismissed' ? 'You already set this aside.' : 'You already have this.')
        : settled('stale', 'You already have a later version of this.');
    }

    if (envelope.revision < (latest.get(key) ?? envelope.revision)) return settled('stale', 'A later version of it came with it.');
    const twins = batch.filter((other) => itemKey(other) === key && other.revision === envelope.revision);
    if (twins.length > 1) {
      if (!twins.every((twin) => sameValue(twin, twins[0]))) {
        return asked('Two different versions came under one number. Is this the right one?', 'Use this one', 'Not this one');
      }
      if (batch.indexOf(envelope) !== at || twins[0] !== envelope) return settled('duplicate', 'It is in here twice.');
    }
    if (isSubject(envelope) && envelope.revision <= (cancelledHere.get(key) ?? Number.NEGATIVE_INFINITY)) {
      return settled('cancelled', 'Its cancellation came with it.');
    }

    if (envelope.expiresAt !== null && Date.parse(envelope.expiresAt) <= nowMs) {
      return settled('expired', 'Its source said it was only worth knowing until earlier than this.');
    }
    if (overAt(envelope) <= nowMs) return settled('expired', 'It is already over.');

    switch (envelope.type) {
      case 'anchor':
      case 'deadline':
      case 'constraint':
        return judgeSubject(envelope, receipt);
      case 'correction':
        return judgeCorrection(envelope, byId, bringsTarget(envelope.origin, envelope.payload));
      case 'cancel':
        return judgeCancel(envelope, byId);
    }
  };

  return batch.map((envelope, at) => ({ at, envelope, ...judge(envelope, at) }));
}

/** An item in its own right, newer than any receipt for it. */
function judgeSubject(envelope: Envelope<SubjectType>, receipt: ExchangeRow | undefined): Judgement {
  if (receipt === undefined) return offered('new', 'Nothing here knows of it yet.');
  if (receipt.status === 'cancelled') {
    return asked('This was cancelled, and its source now says it is on again. Put it back?', 'Put it back', 'Leave it cancelled');
  }
  if (receipt.status === 'dismissed') return offered('superseding', 'You set an earlier version of this aside.');
  if (receipt.doneAt !== null) {
    return asked('You finished this, and its source has changed it since. Open it again?', 'Open it again', 'Leave it finished');
  }
  if (receipt.type !== envelope.type) {
    return asked('Its source now says this is a different kind of thing. Replace what is here?', 'Replace it', 'Keep what is here');
  }
  return offered('superseding', 'It replaces the version you have.');
}

function judgeCorrection(
  envelope: Envelope<'correction'>,
  byId: ReadonlyMap<string, ExchangeRow>,
  targetCameToo: boolean
): Judgement {
  const { target, targetRevision, changes } = envelope.payload;
  const subject = byId.get(exchangeRowId(envelope.origin, target));
  if (subject === undefined || subject.revision < targetRevision) {
    if (targetCameToo) return offered('new', 'It corrects something that came with it. Accept that first.');
    return subject === undefined
      ? unplaceable('It corrects something this app was never told about.')
      : unplaceable('It corrects a later version than the one here.');
  }
  if (subject.status === 'cancelled') return settled('cancelled', 'It corrects something that was cancelled.');
  if (subject.status === 'dismissed') return settled('stale', 'It corrects something you set aside.');
  if (subject.revision > targetRevision) return settled('stale', 'What it corrects has already been replaced.');

  for (const other of byId.values()) {
    if (other.type !== 'correction' || other.status !== 'applied' || other.origin !== envelope.origin) continue;
    if (other.payload.target !== target || other.occurredAt === null) continue;
    if (other.occurredAt > envelope.occurredAt) return settled('stale', 'A later correction is already in place.');
  }

  const type = subjectTypeOf(subject);
  const corrected = type === null ? null : correctedPayload(type, subject.payload, changes);
  if (corrected === null) return unplaceable('It changes something that item does not have.');
  if (sameValue(corrected, subject.payload)) return settled('duplicate', 'It says what is already here.');
  if (subject.doneAt !== null) {
    return asked('You finished this, and its source has corrected it since. Open it again?', 'Open it again', 'Leave it finished');
  }
  return offered('new', 'It corrects something you have.');
}

function judgeCancel(envelope: Envelope<'cancel'>, byId: ReadonlyMap<string, ExchangeRow>): Judgement {
  const { target, targetRevision } = envelope.payload;
  const subject = byId.get(exchangeRowId(envelope.origin, target));
  if (subject === undefined) return offered('new', 'It cancels something that never reached this app. Accepting keeps it out.');
  if (subject.revision > targetRevision) return settled('stale', 'What it cancels has been confirmed again since.');
  if (subject.status === 'cancelled') return settled('duplicate', 'It is already cancelled.');
  return offered('new', subject.status === 'dismissed' ? 'It cancels something you set aside.' : 'It cancels something you have.');
}

// ============================================================================
// The preview
// ============================================================================

/** One row of the inbox, in final words. The screen draws it and decides nothing. */
export type InboxLine = {
  /** Stable for this item at this revision: `<origin>:<originId>@<revision>`. */
  key: string;
  at: number;
  envelope: Envelope;
  verdict: InboxVerdict;
  /** "Deadline", "Fixed time", "Temporary context", "Correction", "Cancellation". */
  kind: string;
  /** What it is called. For a correction or a cancellation, what the item it is about is called. */
  title: string;
  /** What it says. */
  detail: string;
  /** What is here now, when accepting would replace it. */
  before: string | null;
  /** What accepting does, or null when there is nothing to accept. */
  effect: string | null;
  reason: string;
  /** Who says so, by the name the source signs with. */
  from: string;
  choices: InboxChoice[];
};

const KIND_WORDS: Readonly<Record<InboundType, string>> = {
  anchor: 'Fixed time',
  deadline: 'Deadline',
  constraint: 'Temporary context',
  correction: 'Correction',
  cancel: 'Cancellation',
};

const EFFECT_WORDS: Readonly<Record<InboundType, string>> = {
  anchor: 'Shows it among the fixed times of its day.',
  deadline: 'Adds it as something due. Nothing is marked done.',
  constraint: 'Adds a context you can edit or end in Direction.',
  correction: 'Changes only what it names.',
  cancel: 'Takes it away, and keeps it from coming back.',
};

const NOTHING_KNOWN = 'Something not on record here';

type Names = Readonly<Record<Area, string>>;

function subjectWords(type: SubjectType, payload: Fields, timeZone: string, names: Names): { title: string; detail: string } | null {
  const pieces = (...parts: (string | null)[]) => parts.filter((part) => part !== null && part.length > 0).join(' · ');
  switch (type) {
    case 'anchor': {
      const anchor = readPayload('anchor', payload);
      return anchor && { title: anchor.title, detail: pieces(spanWords(anchor.startAt, anchor.endAt, timeZone), areaNames(anchor.areas, names)) };
    }
    case 'deadline': {
      const deadline = readPayload('deadline', payload);
      return deadline && {
        title: deadline.title,
        detail: pieces(
          `due ${instantWords(deadline.dueAt, timeZone)}`,
          deadline.estimateMin === null ? null : `takes ${minutesWords(deadline.estimateMin)}`,
          areaNames(deadline.areas, names)
        ),
      };
    }
    case 'constraint': {
      const constraint = readPayload('constraint', payload);
      return constraint && {
        title: constraint.label,
        detail: pieces(
          constraint.startDay === constraint.endDay
            ? dayWords(constraint.startDay)
            : `${dayWords(constraint.startDay)} through ${dayWords(constraint.endDay)}`,
          constraint.effect,
          constraint.heading,
          areaNames(constraint.areas, names)
        ),
      };
    }
  }
}

/**
 * The inbox as rows. `timeZone` is the owner's: times read in it, whatever zone
 * the source keeps.
 */
export function previewInbox(args: InboxArgs & { timeZone: string; names?: Names }): InboxLine[] {
  const { receipts, timeZone, names = DEFAULT_AREA_LABELS } = args;
  const byId = new Map(receipts.map((row) => [row.id, row]));
  /** The item a correction or cancellation is about: the one here, or the one it came with. */
  const subjectRow = ({ origin, payload }: Envelope<'correction' | 'cancel'>): ExchangeRow | undefined => {
    const id = exchangeRowId(origin, payload.target);
    const here = byId.get(id);
    if (here !== undefined && here.revision >= payload.targetRevision) return here;
    const beside = args.batch.find(
      (other) => isSubject(other) && itemKey(other) === id && other.revision === payload.targetRevision
    );
    return beside !== undefined && isSubject(beside) ? receiptFor(beside, 'applied', beside.occurredAt) : here;
  };
  const wordsOf = (row: ExchangeRow | undefined) => {
    const type = row === undefined ? null : subjectTypeOf(row);
    return row === undefined || type === null ? null : subjectWords(type, row.payload, timeZone, names);
  };

  return classifyInbox(args).map(({ at, envelope, verdict, reason, choices }) => {
    const accepts = choices.some((choice) => choice.id === 'accept');
    const line: InboxLine = {
      key: `${itemKey(envelope)}@${envelope.revision}`,
      at,
      envelope,
      verdict,
      kind: isInbound(envelope) ? KIND_WORDS[envelope.type] : 'Our own summary',
      title: NOTHING_KNOWN,
      detail: '',
      before: null,
      effect: accepts && isInbound(envelope) ? EFFECT_WORDS[envelope.type] : null,
      reason,
      from: envelope.origin,
      choices,
    };
    if (isSubject(envelope)) {
      const words = subjectWords(envelope.type, envelope.payload, timeZone, names);
      const here = accepts ? wordsOf(byId.get(itemKey(envelope))) : null;
      return { ...line, ...words, before: here?.detail ?? null };
    }
    if (envelope.type === 'correction' || envelope.type === 'cancel') {
      const row = subjectRow(envelope);
      const here = wordsOf(row);
      line.title = here?.title ?? NOTHING_KNOWN;
      line.before = here?.detail ?? null;
      const type = row === undefined ? null : subjectTypeOf(row);
      if (envelope.type === 'correction' && row !== undefined && type !== null) {
        const corrected = correctedPayload(type, row.payload, envelope.payload.changes);
        const after = corrected === null ? null : subjectWords(type, corrected, timeZone, names);
        line.detail = after === null ? '' : after.title === here?.title ? after.detail : `${after.title} · ${after.detail}`;
      }
    } else {
      line.title = 'A summary or a question';
    }
    return line;
  });
}

// ============================================================================
// Applying
// ============================================================================

export type InboundOutcome =
  /** Written, once. */
  | { status: 'applied' | 'dismissed'; id: string }
  /** It had been decided already. Nothing was written. */
  | { status: 'already'; id: string }
  /** It is no longer something that can be accepted, and why. Nothing was written. */
  | { status: 'refused'; verdict: InboxVerdict; reason: string };

/** The ref an accepted item is known by everywhere else: `exchange:<origin>:<originId>`. */
export function exchangeRef(id: string): string {
  return `exchange:${id}`;
}

type Change = { journal: EventDraft[]; device: ProfileTier | null };

/** A receipt as it should now read. Only the fields that move are written. */
function receiptDraft(next: ExchangeRow, receipts: ReadonlyMap<string, ExchangeRow>): EventDraft[] {
  const existing = receipts.get(next.id);
  const fields = existing === undefined ? fieldsOf(next) : changedFields(fieldsOf(next) as Fields, existing);
  if (Object.keys(fields).length === 0) return [];
  return [{ entity: ENTITY.exchange, entityId: next.id, type: 'upsert', fields: { ...fields } }];
}

function receiptFor(envelope: InboundEnvelope, status: ExchangeRow['status'], nowIso: string): ExchangeRow {
  return {
    id: itemKey(envelope),
    origin: envelope.origin,
    originId: envelope.originId,
    revision: envelope.revision,
    type: envelope.type,
    status,
    occurredAt: envelope.occurredAt,
    zone: envelope.zone,
    expiresAt: envelope.expiresAt,
    correlationId: envelope.correlationId,
    payload: { ...envelope.payload },
    decidedAt: nowIso,
    doneAt: null,
  };
}

/**
 * A constraint as the context it becomes, in whichever tier already holds it.
 *
 * Always soft. An assistant can say the owner is away; it cannot make a fixed
 * commitment on their behalf that then conflicts with a real one. Accepting a
 * later version starts it again if it had been ended — that is what was just
 * accepted.
 */
function contextChange(tiers: Tiers, id: string, payload: ConstraintPayload, zone: string, nowIso: string): Change {
  const contextId = exchangeRef(id);
  const holder = holderOf(tiers, 'contexts', contextId);
  const stored = holder === null ? undefined : ownValue(tiers[holder].contexts, contextId);
  const existing = stored === undefined ? null : toContextRow(contextId, stored);
  const { label, heading, startDay, endDay, areas, window, effect } = payload;
  const input: ContextInput = { label, heading, startDay, endDay, zone, areas, window, effect };
  if (existing === null) input.provenance = { source: 'exchange', ref: contextId };

  const next = { ...nextContextRow(contextId, input, existing, zone, nowIso), endedAt: null };
  const fields = existing === null ? fieldsOf(next) : changedFields(fieldsOf(next) as Fields, existing);
  return writeContext(tiers, contextId, fields as Fields, holder ?? 'journal');
}

/** Ending rather than deleting: the owner can see that it was there, and that it is over. */
function endedContext(tiers: Tiers, id: string, nowIso: string): Change {
  const contextId = exchangeRef(id);
  const holder = holderOf(tiers, 'contexts', contextId);
  const row = holder === null ? null : toContextRow(contextId, tiers[holder].contexts[contextId]);
  if (holder === null || row === null || row.endedAt !== null) return { journal: [], device: null };
  return writeContext(tiers, contextId, { endedAt: nowIso }, holder);
}

function writeContext(tiers: Tiers, contextId: string, fields: Fields, scope: 'journal' | 'device'): Change {
  if (Object.keys(fields).length === 0) return { journal: [], device: null };
  if (scope === 'device') return { journal: [], device: withRecord(tiers.device, 'contexts', contextId, fields) };
  return { journal: [{ entity: ENTITY.context, entityId: contextId, type: 'upsert', fields: { ...fields } }], device: null };
}

/** Everything accepting one item writes. */
function changeFor(
  envelope: InboundEnvelope,
  receipts: ReadonlyMap<string, ExchangeRow>,
  tiers: Tiers,
  nowIso: string
): Change {
  const own = receiptFor(envelope, 'applied', nowIso);
  switch (envelope.type) {
    case 'anchor':
    case 'deadline':
      return { journal: receiptDraft(own, receipts), device: null };

    case 'constraint': {
      const context = contextChange(tiers, own.id, envelope.payload, envelope.zone, nowIso);
      return { journal: [...receiptDraft(own, receipts), ...context.journal], device: context.device };
    }

    case 'correction': {
      const subject = receipts.get(exchangeRowId(envelope.origin, envelope.payload.target));
      const type = subject === undefined ? null : subjectTypeOf(subject);
      if (subject === undefined || type === null) return { journal: [], device: null };
      const corrected = correctedPayload(type, subject.payload, envelope.payload.changes);
      if (corrected === null) return { journal: [], device: null };
      const context =
        type === 'constraint'
          ? contextChange(tiers, subject.id, corrected as ConstraintPayload, subject.zone ?? envelope.zone, nowIso)
          : { journal: [], device: null };
      const amended: ExchangeRow = { ...subject, payload: { ...corrected }, decidedAt: nowIso, doneAt: null };
      return {
        journal: [...receiptDraft(own, receipts), ...receiptDraft(amended, receipts), ...context.journal],
        device: context.device,
      };
    }

    case 'cancel': {
      const { target, targetRevision } = envelope.payload;
      const id = exchangeRowId(envelope.origin, target);
      const subject = receipts.get(id);
      // A cancellation can overtake what it cancels. It is kept under the
      // item's own name either way, so the item finds it waiting.
      const cancelled: ExchangeRow =
        subject === undefined
          ? { ...own, id, originId: target, revision: targetRevision, status: 'cancelled', payload: {} }
          : { ...subject, revision: Math.max(subject.revision, targetRevision), status: 'cancelled', decidedAt: nowIso };
      const context = endedContext(tiers, id, nowIso);
      return {
        journal: [...receiptDraft(own, receipts), ...receiptDraft(cancelled, receipts), ...context.journal],
        device: context.device,
      };
    }
  }
}

/**
 * Judge one item against what is stored now, inside the write queue.
 *
 * `reconsider` is the owner going back to something they set aside. It is then
 * judged as if it had never been answered — which can still end in a no: what
 * it corrects may have moved on in the meantime.
 */
async function decide(
  envelope: Envelope,
  nowMs: number,
  reconsider: boolean,
  act: (item: InboxItem, inbound: InboundEnvelope, receipts: ReadonlyMap<string, ExchangeRow>, tiers: Tiers) => Change & { result: InboundOutcome }
): Promise<InboundOutcome> {
  return amendProfile(async (tiers) => {
    const rows = readExchangeRows();
    const receipts = new Map(rows.map((row) => [row.id, row]));
    const known = receipts.get(itemKey(envelope));
    const again = known?.revision === envelope.revision;
    const setAside = again && known.status === 'dismissed';
    const judged = setAside && reconsider ? rows.filter((row) => row !== known) : rows;
    const [item] = classifyInbox({ receipts: judged, batch: [envelope], nowMs });
    const still = (result: InboundOutcome) => ({ journal: [], device: null, result });
    if (!isInbound(envelope)) return still({ status: 'refused', verdict: item.verdict, reason: item.reason });
    if (again && item.verdict === 'duplicate') return still({ status: 'already', id: known.id });
    return act(item, envelope, receipts, tiers);
  });
}

/**
 * Accept one item, after the owner has.
 *
 * Judged again here, so accepting something twice — a double tap, a stale
 * screen, the other device — writes once and answers `already`. An `ambiguous`
 * item is applied only when `answer` says the owner answered it; accepting the
 * screenful without reading the question is not an answer. The same word takes
 * back up something they had set aside.
 */
export async function applyInbound(
  envelope: Envelope,
  options: { nowMs: number; answer?: 'accept' }
): Promise<InboundOutcome> {
  const { nowMs, answer } = options;
  return decide(envelope, nowMs, answer === 'accept', (item, inbound, receipts, tiers) => {
    const accepts = item.choices.some((choice) => choice.id === 'accept');
    if (!accepts || (item.verdict === 'ambiguous' && answer !== 'accept')) {
      return { journal: [], device: null, result: { status: 'refused', verdict: item.verdict, reason: item.reason } };
    }
    const change = changeFor(inbound, receipts, tiers, new Date(nowMs).toISOString());
    if (change.journal.length === 0) {
      // A correction whose target came in the same batch and has not been
      // accepted yet: there is still nothing here to lay it over.
      return { ...change, result: { status: 'refused', verdict: item.verdict, reason: item.reason } };
    }
    return { ...change, result: { status: 'applied', id: itemKey(inbound) } };
  });
}

/**
 * Decline one item, so that it is not offered again.
 *
 * Declining a later version of something already accepted keeps what was
 * accepted: only the revision moves, to say that this version was seen and
 * answered.
 */
export async function dismissInbound(envelope: Envelope, options: { nowMs: number }): Promise<InboundOutcome> {
  const { nowMs } = options;
  return decide(envelope, nowMs, false, (item, inbound, receipts) => {
    if (item.choices.length === 0) {
      return { journal: [], device: null, result: { status: 'refused', verdict: item.verdict, reason: item.reason } };
    }
    const nowIso = new Date(nowMs).toISOString();
    const known = receipts.get(itemKey(inbound));
    // What was declined is remembered by name and number only. Its words have
    // no further use here, so they are not kept.
    const next: ExchangeRow =
      known === undefined
        ? { ...receiptFor(inbound, 'dismissed', nowIso), payload: {} }
        : { ...known, revision: inbound.revision, decidedAt: nowIso };
    return { journal: receiptDraft(next, receipts), device: null, result: { status: 'dismissed', id: next.id } };
  });
}
