/**
 * The handoff — a day or a week, in a few lines the owner can read, edit and
 * give to whoever they choose.
 *
 * It exists so that a longer conversation can happen somewhere better suited to
 * it. The owner picks where. This app does not know, does not ask, and never
 * says "sent": it can only say that the text was handed to the share sheet, or
 * copied, or neither.
 *
 * **What is left out is the point.** Nothing the owner wrote is in it — no note,
 * no title, no name for an area, no name of a context, no person. A commitment
 * is "something due at 17:00", a meeting is a time. Where a line is leaving
 * words out it says which (`withheld`), and the owner can put that one line's
 * words back. That is a choice made about a line in front of them, not a
 * setting.
 *
 * The envelope that goes beside the text is built from the lines that are still
 * there. Taking a line out takes it out of both, and the envelope never carries
 * words even where the owner put them back in the text.
 */

import { AREAS, DEFAULT_AREA_LABELS } from '../direction/types';
import type { Area, CalendarAnchor, Commitment, ProjectionInput } from '../direction/types';
import { dayKey } from '../lib/calendar';
import { startOfLocalDayMs } from '../lib/ledger';
import { addDays } from '../utils/dates';
import { ENVELOPE_FORMAT, ENVELOPE_VERSION, OWN_ORIGIN, QUESTION_MAX, SUMMARY_MAX_ENTRIES } from './envelope';
import type { Envelope, SummaryPayload, Uncertainty } from './envelope';
import { areaNames, dayWords, instantWords, minutesWords, spanWords } from './words';

const DAYS_IN: Readonly<Record<SummaryPayload['span'], number>> = { day: 1, week: 7 };

export type HandoffLine = {
  /** Stable for this input: what `removed` and `revealed` name. */
  id: string;
  kind: 'range' | 'area' | 'commitment' | 'fixed' | 'uncertain' | 'question';
  /** Exactly what would be shared. */
  text: string;
  /** The words this line is leaving out, for the owner's eyes. Null when it leaves out nothing. */
  withheld: string | null;
  /** False once the owner has taken it out. */
  included: boolean;
};

export type HandoffOptions = {
  /** The day so far and what is due today; or the seven days ending today and what is due in the next seven. */
  span: SummaryPayload['span'];
  question?: string;
  /** Ids of lines the owner took out. */
  removed?: readonly string[];
  /** Ids of lines whose withheld words the owner put back. */
  revealed?: readonly string[];
};

export type Handoff = {
  lines: HandoffLine[];
  /** The included lines, one to a row. Empty when there are none, and then there is nothing to share. */
  text: string;
  /** The same lines as data. Never any words. */
  envelope: Envelope<'summary'>;
};

/** A line, and what it puts in the envelope while it is still there. */
type Draft = Omit<HandoffLine, 'included' | 'text'> & {
  text: (revealed: boolean) => string;
  add: (payload: SummaryPayload) => void;
};

/** Whitespace of any kind closed up to single spaces, and cut to what an envelope can hold. */
function oneLine(text: string): string {
  const words: string[] = [];
  let word = '';
  for (const character of text) {
    if (character.trim().length > 0) {
      word += character;
    } else if (word.length > 0) {
      words.push(word);
      word = '';
    }
  }
  if (word.length > 0) words.push(word);
  const line = words.join(' ');
  if (line.length <= QUESTION_MAX) return line;
  let cut = '';
  for (const character of line) {
    if (cut.length + character.length >= QUESTION_MAX) break;
    cut += character;
  }
  return `${cut}…`;
}

/** Local days with anything recorded, per area and at all. A plan is not a record. */
function recordedDays(input: ProjectionInput, days: ReadonlySet<string>): { any: Set<string>; byArea: Map<Area, Set<string>> } {
  const { timeZone } = input.profile.preferences;
  const any = new Set<string>();
  const byArea = new Map<Area, Set<string>>(AREAS.map((area) => [area, new Set<string>()]));
  for (const fact of input.evidence) {
    if (fact.kind === 'planned' || !Number.isFinite(fact.observedAt)) continue;
    const day = dayKey(fact.observedAt, timeZone);
    if (!days.has(day)) continue;
    any.add(day);
    for (const area of fact.areas) byArea.get(area)?.add(day);
  }
  return { any, byArea };
}

/** Open, dated, and due before the horizon — or already late. The day somebody hoped for counts as a day, not a time. */
function dueBefore(commitments: readonly Commitment[], horizonMs: number, lastDay: string): Commitment[] {
  const when = (item: Commitment) => item.dueMs ?? (item.dueDay === undefined ? Number.POSITIVE_INFINITY : Date.parse(`${item.dueDay}T23:59:59Z`));
  return commitments
    .filter((item) => item.status === 'open' && !item.isEvent)
    .filter((item) => (item.dueMs === undefined ? item.dueDay !== undefined && item.dueDay <= lastDay : item.dueMs < horizonMs))
    .sort((a, b) => when(a) - when(b) || (a.ref < b.ref ? -1 : 1))
    .slice(0, SUMMARY_MAX_ENTRIES);
}

/**
 * Build the handoff from the facts, not from what the app concluded about them.
 *
 * Pure: the same input and options give the same lines, ids included, so the
 * owner can take lines out one at a time and watch the text change.
 */
export function buildHandoff(input: ProjectionInput, options: HandoffOptions): Handoff {
  const { nowMs, calendar, commitments } = input;
  const { timeZone } = input.profile.preferences;
  const { span, removed = [], revealed = [] } = options;

  const today = dayKey(nowMs, timeZone);
  const count = DAYS_IN[span];
  const days = Array.from({ length: count }, (_, at) => addDays(today, at + 1 - count));
  const lastDueDay = span === 'day' ? today : addDays(today, count);
  const horizonMs = startOfLocalDayMs(addDays(lastDueDay, 1), timeZone);
  const drafts: Draft[] = [];

  drafts.push({
    id: 'range',
    kind: 'range',
    text: () => (span === 'day' ? `My day, ${dayWords(today)}` : `My week, ${dayWords(days[0])} to ${dayWords(today)}`),
    withheld: null,
    add: () => undefined,
  });

  const { any, byArea } = recordedDays(input, new Set(days));
  const quiet: Area[] = [];
  for (const area of AREAS) {
    const recorded = byArea.get(area)?.size ?? 0;
    if (recorded === 0) {
      quiet.push(area);
      continue;
    }
    drafts.push({
      id: `area:${area}`,
      kind: 'area',
      text: () =>
        `${DEFAULT_AREA_LABELS[area]}: ${span === 'day' ? 'something recorded today' : `something recorded on ${recorded} of ${count} days`}`,
      withheld: null,
      add: (payload) => payload.areas.push({ area, days: recorded }),
    });
  }

  for (const item of dueBefore(commitments, horizonMs, lastDueDay)) {
    const { ref, title, areas, dueMs, dueDay, estimateMin } = item;
    const dueAt = dueMs === undefined ? null : new Date(dueMs).toISOString();
    const late = dueMs !== undefined && dueMs <= nowMs;
    const due =
      dueAt !== null ? `${late ? 'was due' : 'due'} ${instantWords(dueAt, timeZone)}` : `hoped for by ${dayWords(dueDay ?? today)}`;
    const length = estimateMin === undefined ? '' : `, takes ${minutesWords(estimateMin)}`;
    const area = areas.length === 0 ? '' : ` (${areaNames(areas, DEFAULT_AREA_LABELS)})`;
    drafts.push({
      id: `commitment:${ref}`,
      kind: 'commitment',
      text: (shown) => `${shown ? title : 'Something'}${area} ${due}${length}`,
      withheld: title,
      add: (payload) =>
        payload.commitments.push({ areas, dueAt, dueDay: dueAt === null ? (dueDay ?? null) : null, estimateMin: estimateMin ?? null }),
    });
  }

  const ahead = calendar.events
    .filter((event) => event.endMs > nowMs && event.startMs < startOfLocalDayMs(addDays(today, span === 'day' ? 1 : 2), timeZone))
    .slice(0, SUMMARY_MAX_ENTRIES);
  for (const event of ahead) drafts.push(fixedLine(event, timeZone));

  const uncertain = (id: Uncertainty, text: string): void => {
    drafts.push({ id: `uncertain:${id}`, kind: 'uncertain', text: () => text, withheld: null, add: (payload) => payload.uncertain.push(id) });
  };
  if (calendar.status === 'unavailable') {
    uncertain('calendar-unavailable', 'The calendar could not be read, so free time is not known.');
  } else if (calendar.status === 'stale') {
    uncertain('calendar-stale', 'The calendar has not refreshed lately and may be out of date.');
  }
  if (quiet.length > 0) {
    drafts.push({
      id: 'uncertain:areas',
      kind: 'uncertain',
      text: () => `Nothing recorded for ${areaNames(quiet, DEFAULT_AREA_LABELS)}. That is not known, rather than none.`,
      withheld: null,
      add: (payload) => payload.areas.push(...quiet.map((area) => ({ area, days: 0 }))),
    });
  }
  const blank = count - any.size;
  if (span === 'week' && blank > 0) {
    uncertain('days-unrecorded', `Nothing at all recorded on ${blank} of these ${count} days.`);
  }

  const question = oneLine(options.question ?? '');
  if (question.length > 0) {
    drafts.push({
      id: 'question',
      kind: 'question',
      text: () => `Question: ${question}`,
      withheld: null,
      add: (payload) => {
        payload.question = question;
      },
    });
  }

  const payload: SummaryPayload = {
    span,
    fromDay: days[0],
    toDay: today,
    areas: [],
    commitments: [],
    fixed: [],
    uncertain: [],
    question: null,
  };
  const lines = drafts.map(({ id, kind, text, withheld, add }): HandoffLine => {
    const included = !removed.includes(id);
    if (included) add(payload);
    return { id, kind, text: text(revealed.includes(id)), withheld, included };
  });
  payload.areas.sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area));

  return {
    lines,
    text: lines.filter((line) => line.included).map((line) => line.text).join('\n'),
    envelope: {
      format: ENVELOPE_FORMAT,
      version: ENVELOPE_VERSION,
      origin: OWN_ORIGIN,
      // One summary per span per day. Building it again is a later version of
      // the same one, which is what a rising revision says.
      originId: `summary:${span}:${today}`,
      revision: nowMs,
      type: 'summary',
      occurredAt: new Date(nowMs).toISOString(),
      zone: timeZone,
      expiresAt: new Date(horizonMs).toISOString(),
      correlationId: null,
      payload,
    },
  };
}

function fixedLine(event: CalendarAnchor, timeZone: string): Draft {
  const startAt = new Date(event.startMs).toISOString();
  const endAt = new Date(event.endMs).toISOString();
  return {
    id: `fixed:${event.ref}`,
    kind: 'fixed',
    text: (shown) => `${shown ? event.title : 'A fixed time'}, ${spanWords(startAt, endAt, timeZone)}`,
    withheld: event.title,
    add: (payload) => payload.fixed.push({ startAt, endAt }),
  };
}

/** A question on its own, for the assistant to answer with a confirmed time, a deadline or a constraint. */
export function buildRequest(args: {
  /** A fresh id. An answer carries it back as its `correlationId`. */
  id: string;
  question: string;
  areas?: readonly Area[];
  neededBy?: string | null;
  nowMs: number;
  timeZone: string;
}): { text: string; envelope: Envelope<'request'> } {
  const { id, neededBy = null, nowMs, timeZone } = args;
  const question = oneLine(args.question);
  const areas = AREAS.filter((area) => args.areas?.includes(area));
  const about = areas.length === 0 ? [] : [`About: ${areaNames(areas, DEFAULT_AREA_LABELS)}`];
  const by = neededBy === null ? [] : [`Useful until: ${dayWords(neededBy)}`];
  return {
    text: [question, ...about, ...by].join('\n'),
    envelope: {
      format: ENVELOPE_FORMAT,
      version: ENVELOPE_VERSION,
      origin: OWN_ORIGIN,
      originId: `request:${id}`,
      revision: nowMs,
      type: 'request',
      occurredAt: new Date(nowMs).toISOString(),
      zone: timeZone,
      expiresAt: neededBy === null ? null : new Date(startOfLocalDayMs(addDays(neededBy, 1), timeZone)).toISOString(),
      correlationId: `request:${id}`,
      payload: { question, areas, neededBy },
    },
  };
}

// ============================================================================
// Sharing
// ============================================================================

/**
 *  - `shared`    — the system share sheet took it. Where it went is the owner's business;
 *  - `copied`    — it is on the clipboard;
 *  - `cancelled` — the owner closed the sheet;
 *  - `failed`    — neither worked, and the text is still on screen to select.
 *
 * There is no "sent". Nothing here can know that.
 */
export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

export const SHARE_WORDS: Readonly<Record<ShareOutcome, string>> = {
  shared: 'Handed to the app you chose.',
  copied: 'Copied. Paste it where you want it.',
  cancelled: 'Not shared.',
  failed: 'Could not share or copy. The text above can be selected by hand.',
};

/** What this device offers. Passed in, so a phone with no share sheet can be tested on a laptop. */
export type SharePort = {
  share?: (text: string) => Promise<void>;
  copy?: (text: string) => Promise<void>;
};

export function browserSharePort(): SharePort {
  const port: SharePort = {};
  const browser: Partial<Navigator> = navigator;
  if (typeof browser.share === 'function') {
    port.share = (text) => {
      const refusesText = typeof navigator.canShare === 'function' && !navigator.canShare({ text });
      return refusesText ? Promise.reject(new Error('this device cannot share text')) : navigator.share({ text });
    };
  }
  const clipboard = browser.clipboard;
  if (clipboard !== undefined && typeof clipboard.writeText === 'function') port.copy = (text) => clipboard.writeText(text);
  return port;
}

const isAbort = (error: unknown): boolean => (error as { name?: unknown } | null)?.name === 'AbortError';

/**
 * Offer the text to the share sheet, or put it on the clipboard.
 *
 * Must be called from the owner's tap: both of these are refused otherwise.
 * Closing the sheet is an answer, so it ends there. Copying anyway would put
 * the text somewhere the owner had just decided not to put it.
 */
export async function shareText(text: string, port: SharePort = browserSharePort()): Promise<ShareOutcome> {
  if (text.length === 0) return 'failed';
  if (port.share !== undefined) {
    try {
      await port.share(text);
      return 'shared';
    } catch (error) {
      if (isAbort(error)) return 'cancelled';
    }
  }
  if (port.copy === undefined) return 'failed';
  try {
    await port.copy(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
