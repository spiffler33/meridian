/**
 * Whether what came back can be used, statement by statement.
 *
 * A provider is asked for a shape and may still answer with anything: an id it
 * made up, a week that ends before it begins, a swim tomorrow that is already
 * done. Everything is checked against the request it answers and against the
 * note as it is now, and what does not pass is refused with a reason from a
 * closed list. Nothing is ever repaired. A range that runs into the future is
 * not trimmed to today, a day that is not a date is not read some other way,
 * and of two statements that contradict each other neither is believed: each
 * of those would be this code deciding what the owner meant.
 *
 * One bad statement does not lose the good ones beside it. They were said
 * separately and stand or fall separately. What does lose the whole reply is
 * being about another note, or about words that have since been changed.
 *
 * The words themselves are never looked at here. What a statement quotes is
 * measured and carried, and compared with nothing.
 */

import { isArea } from '../direction/types';
import { canonicalAreas, isFields, isLocalDay, oneOf } from '../exchange/reading';
import type { Fields } from '../exchange/reading';
import {
  MAX_AMOUNT,
  MAX_DAYS_AWAY,
  MAX_DAYS_PER_NOTE,
  MAX_LABEL_CHARS,
  MAX_RANGE_DAYS,
  MAX_STATEMENTS,
  MAX_TIMES,
  MAX_TITLE_CHARS,
  MAX_WORDING_CHARS,
  READING_LISTS,
} from './contract';
import type {
  Basis,
  Interpretation,
  InterpretationRequest,
  ReadingList,
  RequestGoal,
  SaidAmount,
  SaidCommitment,
  SaidContext,
  SaidIntention,
  SaidMorning,
  SaidObservation,
  When,
} from './contract';
import { daysFrom, eachDay } from './days';

// ============================================================================
// Reasons
// ============================================================================

/**
 * Why one statement was not used.
 *
 *  - `malformed`      not the shape that was asked for
 *  - `unknown-goal`   names a goal that was not in the request
 *  - `unknown-part`   names a part of the morning that was not in the request
 *  - `not-a-day`      a date that is not one
 *  - `backwards`      a stretch that ends before it begins
 *  - `unbounded`      a stretch with one of its ends missing
 *  - `too-long`       a stretch, or a note, that speaks for more days than one can
 *  - `too-far`        a day so far off that it is the wrong year
 *  - `not-yet`        says a day that has not come is already done
 *  - `gone-by`        says something is due on a day that has passed
 *  - `wrong-unit`     an amount in a unit the goal is not counted in
 *  - `conflict`       another statement says the opposite of the same goal and day
 */
export type StatementRefusal =
  | 'malformed'
  | 'unknown-goal'
  | 'unknown-part'
  | 'not-a-day'
  | 'backwards'
  | 'unbounded'
  | 'too-long'
  | 'too-far'
  | 'not-yet'
  | 'gone-by'
  | 'wrong-unit'
  | 'conflict';

/** A statement that was not used: which list it was in, where, and why. Never what it said. */
export type Refused = { list: ReadingList; at: number; why: StatementRefusal };

/**
 * Why a whole reply was not used.
 *
 *  - `gone`         the note is no longer there
 *  - `stale`        the note's words have changed since they were sent
 *  - `another-note` it answers something else
 *  - `malformed`    it is not a reading at all
 */
export type ReplyRefusal = 'gone' | 'stale' | 'another-note' | 'malformed';

export type Validated =
  | { ok: true; interpretation: Interpretation; refused: Refused[] }
  | { ok: false; why: ReplyRefusal };

/** Thrown inside one statement, caught at its edge. Carries a word and nothing else. */
class Refusal extends Error {
  readonly why: StatementRefusal;

  constructor(why: StatementRefusal) {
    super(why);
    this.why = why;
  }
}

// ============================================================================
// Values
// ============================================================================

function fields(value: unknown): Fields {
  if (!isFields(value)) throw new Refusal('malformed');
  return value;
}

function choice<T extends string>(value: unknown, options: readonly T[]): T {
  const found = oneOf(value, options);
  if (found === undefined) throw new Refusal('malformed');
  return found;
}

function text(value: unknown): string {
  const said = typeof value === 'string' ? value.trim() : '';
  if (said.length === 0) throw new Refusal('malformed');
  return said;
}

/** What something is to be called: one line, no longer than a name may be. */
function name(value: unknown, max: number): string {
  const said = text(value);
  if (said.length > max) throw new Refusal('malformed');
  for (const character of said) {
    // A control character or a line break. A name has neither, and a document pasted into one has both.
    if ((character.codePointAt(0) ?? 0) < 0x20) throw new Refusal('malformed');
  }
  return said;
}

/**
 * The words a statement rests on. The one thing here that is shortened rather
 * than refused: it is shown beside a fact and decides nothing, and quoting too
 * much is no reason to lose the fact.
 */
function quoted(value: unknown): string {
  const characters = Array.from(text(value));
  if (characters.length <= MAX_WORDING_CHARS) return characters.join('');
  return `${characters.slice(0, MAX_WORDING_CHARS - 1).join('').trimEnd()}…`;
}

function list(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new Refusal('malformed');
  return value;
}

/** Absent and null both mean that it was not said. */
function optional<T>(value: unknown, read: (value: unknown) => T): T | null {
  return value === undefined || value === null ? null : read(value);
}

const HOURS = 24;
const MINUTES = 60;
const two = (count: number): string => String(count).padStart(2, '0');

/** `17:00` as minutes from midnight. A machine's format, and held to it by writing the answer back out. */
function clockMinute(value: unknown): number {
  if (typeof value !== 'string') throw new Refusal('malformed');
  const hour = Number(value.slice(0, 2));
  const minute = Number(value.slice(3));
  const onTheClock = hour >= 0 && hour < HOURS && minute >= 0 && minute < MINUTES;
  if (!onTheClock || `${two(hour)}:${two(minute)}` !== value) throw new Refusal('malformed');
  return hour * MINUTES + minute;
}

// ============================================================================
// Statements
// ============================================================================

/** What the statements of one reply are checked against. */
class Statements {
  private readonly today: string;
  private readonly goals: ReadonlyMap<string, RequestGoal>;
  private readonly parts: ReadonlySet<string>;

  constructor(request: InterpretationRequest) {
    this.today = request.day;
    this.goals = new Map(request.goals.map((goal) => [goal.id, goal]));
    this.parts = new Set(request.morning.map((part) => part.id));
  }

  private goal(value: unknown): RequestGoal {
    const goal = typeof value === 'string' ? this.goals.get(value) : undefined;
    if (goal === undefined) throw new Refusal('unknown-goal');
    return goal;
  }

  private day(value: unknown): string {
    if (!isLocalDay(value)) throw new Refusal('not-a-day');
    if (Math.abs(daysFrom(this.today, value)) > MAX_DAYS_AWAY) throw new Refusal('too-far');
    return value;
  }

  /** A day that can hold something that has happened. */
  private pastDay(value: unknown): string {
    const day = this.day(value);
    if (day > this.today) throw new Refusal('not-yet');
    return day;
  }

  private when(value: unknown): When {
    const { extent, from, to } = fields(value);
    switch (choice(extent, ['day', 'every-day', 'unstated'])) {
      case 'unstated':
        // Whatever dates came with it are not read. It says itself that it has none.
        return { extent: 'unstated' };
      case 'day': {
        const day = this.day(from);
        // One day, said twice, is still one day. Two different ones are a stretch under the wrong name.
        if (to !== undefined && to !== null && to !== day) throw new Refusal('malformed');
        return { extent: 'day', day };
      }
      case 'every-day': {
        if (from === undefined || from === null || to === undefined || to === null) throw new Refusal('unbounded');
        const first = this.day(from);
        const last = this.day(to);
        if (last < first) throw new Refusal('backwards');
        if (daysFrom(first, last) >= MAX_RANGE_DAYS) throw new Refusal('too-long');
        return { extent: 'every-day', from: first, to: last };
      }
    }
  }

  private amount(value: unknown, unit: string): SaidAmount {
    const said = fields(value);
    const { value: size } = said;
    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0 || size > MAX_AMOUNT) throw new Refusal('malformed');
    if (said.unit !== unit) throw new Refusal('wrong-unit');
    return { value: size, unit, quality: choice(said.quality, ['stated', 'estimated', 'corrected']), total: said.total === true };
  }

  observation(value: unknown): SaidObservation {
    const said = fields(value);
    const goal = this.goal(said.goalId);
    const others = new Set(list(said.alsoPossible ?? []).map((id) => this.goal(id).id));
    others.delete(goal.id);

    const state = choice(said.state, ['done', 'not-done']);
    const basis: Basis = choice(said.basis, ['stated', 'implied', 'mentioned']);
    const when = this.when(said.when);
    // Said of a day that has not come, it is a plan, and a plan has a list of
    // its own. Neither is trimmed to today: "this week" on a Wednesday is the
    // reader's to end on Wednesday.
    const last = when.extent === 'day' ? when.day : when.extent === 'every-day' ? when.to : this.today;
    if (last > this.today) throw new Refusal('not-yet');

    const times = optional(said.times, (count) => {
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > MAX_TIMES) throw new Refusal('malformed');
      return count;
    });
    // An amount nobody counts stays in the words. It is no reason to lose the
    // fact that it happened.
    const amount = goal.unit === null ? null : optional(said.amount, (size) => this.amount(size, goal.unit ?? ''));
    // "Did not, three times" is not a thing that can be recorded, or meant.
    if (state === 'not-done' && (times !== null || amount !== null)) throw new Refusal('malformed');

    return {
      goalId: goal.id,
      alsoPossible: [...others],
      state,
      basis,
      when,
      times,
      amount,
      wording: quoted(said.wording),
    };
  }

  intention(value: unknown): SaidIntention {
    const said = fields(value);
    return {
      goalId: optional(said.goalId, (id) => this.goal(id).id),
      when: this.when(said.when),
      wording: quoted(said.wording),
    };
  }

  morning(value: unknown): SaidMorning {
    const said = fields(value);
    const partIds = new Set(
      list(said.partIds).map((id) => {
        if (typeof id !== 'string' || !this.parts.has(id)) throw new Refusal('unknown-part');
        return id;
      })
    );
    if (partIds.size === 0) throw new Refusal('malformed');
    return { partIds: [...partIds], day: this.pastDay(said.day), wording: quoted(said.wording) };
  }

  context(value: unknown): SaidContext {
    const said = fields(value);
    const from = this.day(said.from);
    const to = optional(said.to, (day) => this.day(day));
    if (to !== null && to < from) throw new Refusal('backwards');
    const areas = list(said.areas);
    if (!areas.every(isArea)) throw new Refusal('malformed');
    return {
      label: name(said.label, MAX_LABEL_CHARS),
      from,
      to,
      areas: canonicalAreas(areas),
      effect: choice(said.effect, ['protect', 'emphasise', 'ease']),
      wording: quoted(said.wording),
    };
  }

  commitment(value: unknown): SaidCommitment {
    const said = fields(value);
    const change = choice(said.change, ['finished', 'new', 'moved']);
    const dueDay = optional(said.dueDay, (day) => this.day(day));
    const dueMinute = optional(said.dueTime, clockMinute);
    // A time with no day is due nowhere, and something moved has to be moved to somewhere.
    if ((dueMinute !== null || change === 'moved') && dueDay === null) throw new Refusal('malformed');
    if (change !== 'finished' && dueDay !== null && dueDay < this.today) throw new Refusal('gone-by');
    return {
      change,
      title: name(said.title, MAX_TITLE_CHARS),
      dueDay,
      dueMinute,
      wording: quoted(said.wording),
    };
  }
}

// ============================================================================
// Statements against each other
// ============================================================================

/** The days a statement would put something on. None for one that only mentions, or names no day. */
export function daysOf({ basis, when }: Pick<SaidObservation, 'basis' | 'when'>): string[] {
  if (basis === 'mentioned' || when.extent === 'unstated') return [];
  return when.extent === 'day' ? [when.day] : eachDay(when.from, when.to);
}

type Placed = { at: number; said: SaidObservation };

/**
 * The statements that say two different things about one goal on one day.
 *
 * Both sides of it, whole. Keeping the rest of a week whose Wednesday is in
 * dispute would be reading it better than whoever wrote it. One that could be
 * about several goals takes no side: it is going to be a question anyway.
 */
function contradicted(placed: readonly Placed[]): ReadonlySet<number> {
  const first = new Map<string, Placed>();
  const against = new Set<number>();
  for (const one of placed) {
    if (one.said.alsoPossible.length > 0) continue;
    for (const day of daysOf(one.said)) {
      const key = `${one.said.goalId} ${day}`;
      const other = first.get(key);
      if (other === undefined) {
        first.set(key, one);
      } else if (!agree(other.said, one.said)) {
        against.add(other.at);
        against.add(one.at);
      }
    }
  }
  return against;
}

/** Two accounts of one day agree unless one says it did not happen, or each gives a different total for it. */
function agree(a: SaidObservation, b: SaidObservation): boolean {
  if (a.state !== b.state) return false;
  const totals = a.amount?.total === true && b.amount?.total === true;
  return !totals || a.amount?.value === b.amount?.value;
}

/** The statements past the point where one note is speaking for more days than one can. */
function overlong(placed: readonly Placed[]): ReadonlySet<number> {
  const over = new Set<number>();
  let total = 0;
  for (const { at, said } of placed) {
    const days = daysOf(said).length;
    if (total + days > MAX_DAYS_PER_NOTE) over.add(at);
    else total += days;
  }
  return over;
}

// ============================================================================
// The whole reply
// ============================================================================

/**
 * Check a reply against the request it answers and the note as it is now.
 *
 * `standing` is the revision of the note's words at this moment, or null when
 * the note is gone. It is asked again here, and not taken from when the request
 * was sent, because an answer can be minutes late and the owner has not been
 * waiting for it.
 */
export function validateReply(reply: unknown, request: InterpretationRequest, standing: string | null): Validated {
  if (standing === null) return { ok: false, why: 'gone' };
  if (!isFields(reply)) return { ok: false, why: 'malformed' };
  if (reply.noteId !== request.noteId) return { ok: false, why: 'another-note' };
  if (reply.revision !== request.revision || request.revision !== standing) return { ok: false, why: 'stale' };
  return readReading(reply.reading, request);
}

function readReading(reading: unknown, request: InterpretationRequest): Validated {
  if (!isFields(reading)) return { ok: false, why: 'malformed' };
  const lists: Partial<Record<ReadingList, readonly unknown[]>> = {};
  let any = false;
  for (const list of READING_LISTS) {
    const said = reading[list];
    // A list left out is one with nothing in it. All of them left out is not a reading.
    if (said === undefined) continue;
    if (!Array.isArray(said) || said.length > MAX_STATEMENTS) return { ok: false, why: 'malformed' };
    lists[list] = said;
    any = true;
  }
  if (!any) return { ok: false, why: 'malformed' };

  const check = new Statements(request);
  const refused: Refused[] = [];
  const read = <T>(list: ReadingList, one: (value: unknown) => T): { at: number; said: T }[] => {
    const kept: { at: number; said: T }[] = [];
    (lists[list] ?? []).forEach((value, at) => {
      try {
        kept.push({ at, said: one(value) });
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        refused.push({ list, at, why: error.why });
      }
    });
    return kept;
  };

  let observations = read('observations', (value) => check.observation(value));
  const setAside = (at: ReadonlySet<number>, why: StatementRefusal) => {
    for (const index of at) refused.push({ list: 'observations', at: index, why });
    observations = observations.filter((one) => !at.has(one.at));
  };
  setAside(contradicted(observations), 'conflict');
  setAside(overlong(observations), 'too-long');

  return {
    ok: true,
    interpretation: {
      noteId: request.noteId,
      revision: request.revision,
      observations: observations.map(({ said }) => said),
      intentions: read('intentions', (value) => check.intention(value)).map(({ said }) => said),
      morning: read('morning', (value) => check.morning(value)).map(({ said }) => said),
      contexts: read('contexts', (value) => check.context(value)).map(({ said }) => said),
      commitments: read('commitments', (value) => check.commitment(value)).map(({ said }) => said),
    },
    refused,
  };
}
