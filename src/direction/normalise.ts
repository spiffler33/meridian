/**
 * What is known, counted once.
 *
 * The same walk can arrive as a calendar entry, a spoken note that claimed it
 * and a correction made the next morning. That is one walk. This is where
 * records become occurrences, and where the two rules every light depends on
 * are kept: a plan is never attendance, and nothing is counted twice.
 */

import { compareCodeUnits } from '../lib/order';
import { MINUTE_MS, addDays, startOfDayMs } from './time';
import { AREAS } from './types';
import type { Area, Commitment, Evidence, EvidenceKind, Stance } from './types';

/** One thing that happened, or is planned, however many records describe it. */
export type Fact = {
  /** The strongest record's ref, and the one an explanation opens. */
  ref: string;
  kind: EvidenceKind;
  observedAt: number;
  /** In the fixed area order. */
  areas: Area[];
  label?: string;
  /** Every machine tag any of its records carried. */
  tags: NonNullable<Evidence['tags']>[];
  measure?: Evidence['measure'];
  /**
   * False when all it says is how an area is going. "Work is a strain" is a
   * report about work, not a piece of it, and must not count toward a goal of
   * doing more.
   */
  activity: boolean;
  /**
   * A corrected figure that names no record it replaces. Which of the day's
   * other figures it already includes is then unknown, and must not be guessed.
   */
  looseCorrection: boolean;
  /** The goal it was said about, for what comes from a habit's own record (`moment.ts`). */
  goalId?: string;
};

/** An explicit report from the owner: how areas are going, or that part of a work morning is covered. */
export type Report = {
  ref: string;
  areas: Area[];
  observedAt: number;
  kind: EvidenceKind;
  stance?: Stance;
  morningPart?: string;
  label?: string;
};

/** Strongest first. A correction outranks everything it could be compared with; a plan, nothing. */
const STRENGTH: Readonly<Record<EvidenceKind, number>> = {
  corrected: 0,
  confirmed: 1,
  reported: 2,
  estimated: 3,
  planned: 4,
};

/**
 * How far ahead of this device's clock a note may be and still have happened.
 * Two devices disagree by seconds or minutes; ten covers that and is far
 * shorter than any real plan.
 */
const CLOCK_SKEW_MS = 10 * MINUTE_MS;

/**
 * Resolves records into occurrences and explicit reports. Order in never shows
 * in the order out.
 *
 * `sinceMs` is where the view begins. An older record is still read when it is
 * tied to another — a correction dated last month can replace a note from this
 * week — and left out when it stands alone, so that a year of history costs
 * nothing to look past.
 */
export function normaliseEvidence(
  evidence: readonly Evidence[],
  nowMs: number,
  sinceMs: number
): { facts: Fact[]; reports: Report[] } {
  const tied = new Set(evidence.flatMap(item => [item.sameAs, item.supersedes]));
  const usable = evidence
    .filter(item => Number.isFinite(item.observedAt))
    .filter(
      item => item.observedAt >= sinceMs || item.sameAs !== undefined || item.supersedes !== undefined || tied.has(item.ref)
    )
    .map(item => asObserved(item, nowMs));
  const records = distinctByRef(usable, compareRecords).sort(compareRecords);
  const standing = withoutSuperseded(records);
  return {
    facts: occurrences(records, standing),
    reports: standing.filter(isReport).map(toReport),
  };
}

/**
 * A note whose time has not come is a plan, whatever it was filed as.
 *
 * "Gym at six", said at two, can reach here as a report dated 18:00. Only
 * untouched notes are judged this way: a tick and a report are explicit acts,
 * and one recorded against a day rather than a time may sit later in it.
 */
function asObserved(item: Evidence, nowMs: number): Evidence {
  const fromNote = item.kind === 'reported' || item.kind === 'estimated';
  if (!fromNote || isReport(item) || item.observedAt <= nowMs + CLOCK_SKEW_MS) return item;
  return { ...item, kind: 'planned' };
}

function isReport(item: Evidence): boolean {
  return item.kind !== 'planned' && (item.stance !== undefined || item.morningPart !== undefined);
}

function toReport(item: Evidence): Report {
  return {
    ref: item.ref,
    areas: inAreaOrder(item.areas),
    observedAt: item.observedAt,
    kind: item.kind,
    stance: item.stance,
    morningPart: item.morningPart,
    label: item.label,
  };
}

/** The records nothing later replaced. */
function withoutSuperseded(records: readonly Evidence[]): Evidence[] {
  const present = new Map(records.map(record => [record.ref, record]));
  const replaces = (record: Evidence): Evidence | undefined =>
    record.supersedes === undefined || record.supersedes === record.ref ? undefined : present.get(record.supersedes);

  const targets = new Set<string>();
  for (const record of records) {
    const target = replaces(record);
    if (target !== undefined) targets.add(target.ref);
  }

  const kept: Evidence[] = [];
  const settled = new Set<string>();
  const keep = (record: Evidence) => {
    kept.push(record);
    // Everything behind it is replaced too: a correction of a correction
    // leaves only the last word.
    for (let at: Evidence | undefined = record; at !== undefined && !settled.has(at.ref); at = replaces(at)) {
      settled.add(at.ref);
    }
  };
  for (const record of records) if (!targets.has(record.ref)) keep(record);
  // Records that replace each other in a circle have no last word. The
  // strongest stands, rather than all of them vanishing.
  for (const record of records) if (!settled.has(record.ref)) keep(record);
  return kept;
}

/** Groups what describes one occurrence, by explicit link only, and keeps the strongest of each. */
function occurrences(records: readonly Evidence[], standing: readonly Evidence[]): Fact[] {
  const parent = new Map<string, string>();
  const rootOf = (key: string): string => {
    let root = key;
    for (let up = parent.get(root); up !== undefined; up = parent.get(root)) root = up;
    return root;
  };
  const link = (a: string, b: string) => {
    const from = rootOf(a);
    const to = rootOf(b);
    if (from !== to) parent.set(from, to);
  };
  // A replaced record still links: a correction of the note that claimed an
  // event is about that same event.
  for (const record of records) {
    if (record.sameAs !== undefined) link(record.ref, record.sameAs);
    if (record.supersedes !== undefined) link(record.ref, record.supersedes);
  }

  const groups = new Map<string, Evidence[]>();
  for (const record of standing) {
    const root = rootOf(record.ref);
    const group = groups.get(root);
    if (group === undefined) groups.set(root, [record]);
    else group.push(record);
  }
  return [...groups.values()].map(group => toFact([...group].sort(compareRecords)));
}

function toFact(group: readonly Evidence[]): Fact {
  const [strongest] = group;
  const observed = group.filter(record => record.kind !== 'planned');
  // An explicit correction says what the areas are. Otherwise what each record
  // knows is added together: the note says it happened, the calendar it was on
  // says which part of life it belongs to.
  const stated = strongest.kind === 'corrected' && strongest.areas.length > 0;
  return {
    ref: strongest.ref,
    kind: strongest.kind,
    observedAt: strongest.observedAt,
    areas: inAreaOrder(stated ? strongest.areas : group.flatMap(record => record.areas)),
    label: group.find(record => record.label !== undefined)?.label,
    tags: observed.flatMap(record => (record.tags === undefined ? [] : [record.tags])),
    // One measure per occurrence, however many records carried one. Never a
    // planned one: an hour in the calendar is not an hour spent.
    measure: observed.find(record => record.measure !== undefined)?.measure,
    activity: observed.some(record => record.stance === undefined || record.morningPart !== undefined),
    looseCorrection: strongest.kind === 'corrected' && strongest.supersedes === undefined,
  };
}

function compareRecords(a: Evidence, b: Evidence): number {
  if (a.kind !== b.kind) return STRENGTH[a.kind] - STRENGTH[b.kind];
  if (a.observedAt !== b.observedAt) return b.observedAt - a.observedAt;
  return compareCodeUnits(a.ref, b.ref);
}

/** Newest first, then by ref: the order facts are listed and explained in. */
export function compareNewestFirst(a: { observedAt: number; ref: string }, b: { observedAt: number; ref: string }): number {
  if (a.observedAt !== b.observedAt) return b.observedAt - a.observedAt;
  return compareCodeUnits(a.ref, b.ref);
}

/**
 * One of each ref. Where two rows claim the same one, `compare` picks, and
 * their own serialised content settles what it cannot — so which was listed
 * first never decides anything.
 */
export function distinctByRef<T extends { ref: string }>(items: readonly T[], compare: (a: T, b: T) => number): T[] {
  const byRef = new Map<string, T>();
  for (const item of items) {
    const held = byRef.get(item.ref);
    if (held === undefined) {
      byRef.set(item.ref, item);
      continue;
    }
    const order = compare(item, held) || compareCodeUnits(JSON.stringify(item), JSON.stringify(held));
    if (order < 0) byRef.set(item.ref, item);
  }
  return [...byRef.values()];
}

/** The areas named, each once, in the fixed order. */
export function inAreaOrder(areas: readonly Area[]): Area[] {
  return AREAS.filter(area => areas.includes(area));
}

// ============================================================================
// Commitments
// ============================================================================

/**
 * One of each commitment, with only the times and minutes that were really
 * recorded, in the one order they are ever considered in: pinned, then the
 * earliest known deadline, then the ref.
 *
 * An unreadable due time or an estimate of nothing is an absent one — it must
 * not reach the arithmetic as a number. A day with no time on it is due by the
 * end of that day, so anything due at a time that day comes before it.
 */
export function normaliseCommitments(commitments: readonly Commitment[], zone: string): Commitment[] {
  return distinctByRef(commitments, () => 0)
    .map(recorded)
    .map(item => ({ item, deadline: deadlineOf(item, zone) }))
    .sort((a, b) => {
      if (a.item.pinned !== b.item.pinned) return a.item.pinned ? -1 : 1;
      if (a.deadline !== b.deadline) return a.deadline - b.deadline;
      return compareCodeUnits(a.item.ref, b.item.ref);
    })
    .map(({ item }) => item);
}

function recorded({ dueMs, estimateMin, ...rest }: Commitment): Commitment {
  return {
    ...rest,
    ...(dueMs !== undefined && Number.isFinite(dueMs) ? { dueMs } : {}),
    ...(estimateMin !== undefined && Number.isFinite(estimateMin) && estimateMin > 0 ? { estimateMin } : {}),
  };
}

function deadlineOf(item: Commitment, zone: string): number {
  if (item.dueMs !== undefined) return item.dueMs;
  if (item.dueDay === undefined) return Number.POSITIVE_INFINITY;
  const end = startOfDayMs(addDays(item.dueDay, 1), zone);
  return Number.isFinite(end) ? end : Number.POSITIVE_INFINITY;
}

/**
 * What finished commitments prove. Marking one done is an explicit act, so it
 * is a confirmed fact in its areas at the moment it was done — under the same
 * ref the source uses, which is what stops it counting twice if the source
 * reports it too.
 */
export function completions(commitments: readonly Commitment[]): Evidence[] {
  return commitments.flatMap(item =>
    item.status === 'done' && item.doneAtMs !== undefined
      ? [{ ref: item.ref, areas: item.areas, observedAt: item.doneAtMs, kind: 'confirmed' as const, label: item.title }]
      : []
  );
}
