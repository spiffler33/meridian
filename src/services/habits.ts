/**
 * The live ports: what a light's sheet, a habit's month and a spoken note are
 * given to read and write habits with (`now/habitPorts.ts`).
 *
 * **Reading** is synchronous, because a sheet asks on every render. The answers
 * come from a snapshot of the whole profile and everything ever said about it,
 * taken again whenever the journal or the device-only profile changes, and each
 * answer is worked out once per snapshot and day.
 *
 * **Writing** is one turn of one queue: read what is recorded now, decide, and
 * commit whatever differs in a single commit. So
 *
 *  - a promise resolves only when the change is in the outbox and these answers
 *    show it, and one that rejects has changed nothing;
 *  - asking twice writes once. Every record is filed under its identity — the
 *    goal and the day, and for a note the note as well — so two taps, a retry,
 *    a replay and two devices all land on the same one;
 *  - a tap, a note and a tick in the old checklist are separate records. Taking
 *    back any of them leaves the others exactly where they were.
 *
 * What is recorded always goes to the journal, which is the owner's own private
 * repository, and so does one about a goal that is kept on this device only.
 * It holds the goal's id, the day and, for a note, its words: never what the
 * goal says.
 */

import {
  habitMonth,
  habitSummaries,
  WHOLE_MORNING,
  WORK_MORNING_ID,
  hearsNotes,
  isHabit,
  isMorningOn,
  localDay,
  readHabits,
} from '../direction';
import type { HabitBook } from '../direction';
import { manualObservationId, pulseObservationId } from '../direction/habitTypes';
import type { HabitDay, HabitKind, Observation, ObservationState } from '../direction/habitTypes';
import { AREAS } from '../direction/types';
import type { Area, Goal, Profile } from '../direction/types';
import { queued } from '../lib/async';
import { isLocalDay, noteIdOf, noteReadId, noteRef, readAreaReportRows, readNoteReadRows, readObservationRows } from '../lib/directionRows';
import type { AreaReportRow, ObservationRow } from '../lib/directionRows';
import { ENTITY, commit, hydrate, readHabits as readChecklist, readPulseRows, recordsOf, subscribeSession } from '../lib/entities';
import type { EventDraft } from '../lib/entities';
import { scheduleFlush } from '../lib/sync';
import type { HabitsPort, NoteFact, NoteFactsPort } from '../now/habitPorts';
import { addAreaReport, morningReportId, profileFrom, readDeviceTier, sameValue, subscribeDeviceTier } from './direction';
import { dayHistory, firstMonth, monthHistory, monthsFrom } from './habitHistory';
import type { DayHistory, HistorySource, MonthHistory } from './habitHistory';
import { checklistNames, observationsOf, readHabitRecords, reportRef, toObservation } from './habitsRead';

/** Every habit that was asked for, done or spoken of on one local day. */
export type HabitOnDay = { goalId: string; area: Area; title: string; kind: HabitKind; day: HabitDay };

export interface LiveHabits {
  habits: HabitsPort;
  facts: NoteFactsPort;
  /** One habit on any local day there has been, however long ago, or null when there is no such habit. */
  day: (goalId: string, day: string) => HabitDay | null;
  /** Every habit on one local day, area by area, in the order the sheets list them. */
  onDay: (day: string) => HabitOnDay[];
  /** What is on the record for one local day, the old checklist's ticks among it. For a day sheet. */
  recordedOn: (day: string) => DayHistory;
  /** What each month from one to another held, area by area, oldest first. `YYYY-MM`, both included. */
  months: (from: string, to: string) => MonthHistory[];
  /** The month of the earliest thing on the record, or null where there is none. */
  firstMonth: () => string | null;
  /** Resolves once the first answers are in. Before that every area reads as empty. */
  ready: () => Promise<void>;
  /** Stop listening to the store. For a test, or for a surface that is done with its own. */
  dispose: () => void;
}

const HABIT_ERRORS = {
  goal: 'there is no such habit',
  day: 'that is not a day anything can have happened on yet',
  word: 'that cannot be said of the work morning',
} as const;

/** What was asked for cannot be recorded. Fixed words: a day and a goal are the owner's, and belong in no error. */
export class HabitError extends Error {
  /** `word`: the work morning is covered or it is not known to be. There is no "not done" to record of it. */
  readonly kind: 'goal' | 'day' | 'word';

  constructor(kind: HabitError['kind']) {
    super(HABIT_ERRORS[kind]);
    this.name = 'HabitError';
    this.kind = kind;
  }
}

/** Everything the answers are worked out from, as of one moment. */
type Snapshot = {
  profile: Profile;
  observations: Observation[];
  /** What is recorded from notes, for `recordedFrom`. */
  recorded: readonly ObservationRow[];
  completions: HistorySource['completions'];
  /** What the old checklist's habits were called. */
  names: HistorySource['names'];
};

/**
 * Ports over the journal. The app uses the one pair `liveHabits` keeps; a test
 * makes its own.
 */
export function createHabitPorts(now: () => number = Date.now): LiveHabits {
  // ── Reading ───────────────────────────────────────────────────────────────

  let snapshot: Snapshot | null = null;
  const listeners = new Set<() => void>();
  /** Which reading of the store was asked for last. An earlier one that ends later is out of date. */
  let asked = 0;
  let latest: Promise<void> | null = null;

  function refresh(): Promise<void> {
    asked += 1;
    const mine = asked;
    const reading = (async (): Promise<void> => {
      // The device first and the session last, with nothing awaited between
      // hydrating and reading: see `loadTiers` in `direction.ts`.
      const device = await readDeviceTier();
      await hydrate();
      if (mine !== asked) {
        await latest;
        return;
      }
      const profile = profileFrom(device);
      const records = readHabitRecords();
      snapshot = {
        profile,
        observations: observationsOf(records, profile, now()),
        recorded: records.observations,
        completions: records.completions,
        names: checklistNames(readChecklist()),
      };
      for (const listener of Array.from(listeners)) listener();
    })();
    latest = reading;
    return reading;
  }

  /** Something may have changed. What is on the screen stays until it is known what, and a store that cannot be read changes nothing. */
  const onChange = () => {
    refresh().catch(() => undefined);
  };
  const stops = [subscribeSession(onChange), subscribeDeviceTier(onChange)];

  let worked: { book: HabitBook; answers: Map<string, unknown> } | null = null;

  /** One answer, worked out once for as long as nothing it rests on has moved: the store, or the day. */
  function answer<T>(key: string, empty: T, work: (book: HabitBook) => T): T {
    if (snapshot === null) {
      if (latest === null) onChange();
      return empty;
    }
    const book = readHabits({ nowMs: now(), ...snapshot });
    if (worked?.book !== book) worked = { book, answers: new Map() };
    const { answers } = worked;
    if (!answers.has(key)) answers.set(key, work(book));
    return answers.get(key) as T;
  }

  const summaries = (area: Area) => answer(`area ${area}`, [], (book) => habitSummaries(book, area));

  const habitOf = (book: HabitBook, goalId: string) => {
    const habit = book.of(goalId);
    return habit !== undefined && isHabit(habit.goal) ? habit : undefined;
  };

  const onDay = (day: string): HabitOnDay[] =>
    answer(`day ${day}`, [], (book) =>
      AREAS.flatMap((area) =>
        habitSummaries(book, area).flatMap(({ goalId, title, kind }) => {
          const habit = habitOf(book, goalId);
          return habit === undefined ? [] : [{ goalId, area, title, kind, day: habit.on(day).shown }];
        })
      )
    );

  const historyOf = (book: HabitBook): HistorySource => ({
    book,
    completions: snapshot?.completions ?? [],
    names: snapshot?.names ?? new Map(),
    mappings: snapshot?.profile.preferences.mappings.habits ?? {},
  });
  const nothingOn = (day: string): DayHistory => ({ day, habits: [], checklist: [] });

  // ── Writing ───────────────────────────────────────────────────────────────

  const serialize = queued();

  type Recorded = {
    goals: Map<string, Goal>;
    today: string;
    rows: Map<string, ObservationRow>;
    /** What a day comes to on what is recorded now, which may be later than what is on the screen. */
    shown: (goalId: string, day: string) => HabitDay | undefined;
  };

  /** One decision over what is recorded now, and the one commit it calls for. */
  function write(decide: (recorded: Recorded) => EventDraft[]): Promise<void> {
    return serialize(async () => {
      const device = await readDeviceTier();
      await hydrate();
      const profile = profileFrom(device);
      const drafts = decide({
        goals: new Map(profile.goals.filter(isHabit).map((goal) => [goal.id, goal])),
        today: localDay(now(), profile.preferences.timeZone),
        rows: new Map(readObservationRows().map((row) => [row.id, row])),
        shown: (goalId, day) => {
          const observations = observationsOf(readHabitRecords(), profile, now());
          return readHabits({ nowMs: now(), profile, observations }).of(goalId)?.on(day).shown;
        },
      });
      if (drafts.length > 0) {
        await commit(drafts);
        scheduleFlush();
      }
      // It is recorded whatever becomes of reading it back.
      await refresh().catch(() => undefined);
    });
  }

  /** The owner's own word on a day, one way or the other. */
  const say = (goalId: string, day: string, state: ObservationState): Promise<void> =>
    write(({ goals, today, rows, shown }) => {
      if (!goals.has(goalId)) throw new HabitError('goal');
      if (!isLocalDay(day) || day > today) throw new HabitError('day');
      const id = manualObservationId(goalId, day);
      const held = rows.get(id);
      // Said already, and still what the day goes by. Said, and overruled since
      // by something else, it is being said again.
      const isSaid = held !== undefined && held.state === state && !held.withdrawn;
      if (isSaid && shown(goalId, day)?.sources.some((one) => one.observationId === id)) return [];
      return [record({ ...BLANK, id, goalId, day, state, source: 'manual', at: isoOf(now()) })];
    });

  // ── The work morning ──────────────────────────────────────────────────────

  /**
   * It has no record of its own. Its days are the reports the lens reads, so
   * covering one here writes the report that "The whole morning" writes in
   * Direction, through the same door and under the same name.
   */
  const coverMorning = (day: string): Promise<void> =>
    serialize(async () => {
      const device = await readDeviceTier();
      await hydrate();
      const { timeZone, workMorning } = profileFrom(device).preferences;
      if (!isMorningOn(workMorning)) throw new HabitError('goal');
      if (!isLocalDay(day) || day > localDay(now(), timeZone)) throw new HabitError('day');
      // Said already, by whatever said it: one morning is one fact.
      if (!readAreaReportRows().some((report) => isWholeMorning(report, day))) {
        await addAreaReport({ id: morningReportId(day, WHOLE_MORNING), areas: ['work'], morningPart: WHOLE_MORNING, day, atMs: now() });
      }
      await refresh().catch(() => undefined);
    });

  const uncoverMorning = (day: string): Promise<void> =>
    write(() => reportRemovals((report) => isWholeMorning(report, day) && report.sourceRef === null));

  const habits: HabitsPort = {
    summaries,
    month: (goalId, month) => answer(`month ${month} ${goalId}`, null, (book) => habitMonth(book, goalId, month)),
    check: (goalId, day) => (goalId === WORK_MORNING_ID ? coverMorning(day) : say(goalId, day, 'done')),
    markMissed: (goalId, day) =>
      goalId === WORK_MORNING_ID ? Promise.reject(new HabitError('word')) : say(goalId, day, 'missed'),
    uncheck: (goalId, day) =>
      goalId === WORK_MORNING_ID ? uncoverMorning(day) : write(() => removals([manualObservationId(goalId, day)])),
    retract: (observationId) =>
      write(({ rows }) => {
        const held = rows.get(observationId);
        if (held?.source === 'manual') return removals([observationId]);
        if (held !== undefined) return held.withdrawn ? [] : [record({ ...held, withdrawn: true })];
        // Worked out, and not recorded: the old checklist, or a label the coder
        // put on a note. It will be worked out again, so that it is wrong has
        // to be on the record.
        const said = snapshot?.observations.find(({ id }) => id === observationId);
        if (said === undefined) return [];
        if (said.goalId === WORK_MORNING_ID) return reportRemovals((report) => reportRef(report.id) === observationId);
        const { id, goalId, day, state, source, sourceRef = null, assertedAtMs } = said;
        return [record({ ...BLANK, id, goalId, day, state, source, sourceRef, withdrawn: true, at: isoOf(assertedAtMs) })];
      }),
    subscribe: (listener) => {
      listeners.add(listener);
      if (latest === null) onChange();
      return () => {
        listeners.delete(listener);
      };
    },
  };

  // ── Notes ─────────────────────────────────────────────────────────────────

  const facts: NoteFactsPort = {
    applyFromNote: ({ pulseId, revision, atMs }, said) =>
      write(({ goals, today, rows }) => {
        // Nothing can rest on a note that is not there.
        if (!readPulseRows().some(({ id }) => id === pulseId)) return [];
        const wanted = new Map(
          said
            .filter(({ goalId, day }) => {
              const goal = goals.get(goalId);
              return goal !== undefined && hearsNotes(goal) && isLocalDay(day) && day <= today;
            })
            .map((fact) => rowOf(pulseId, revision, atMs, fact))
            .map((row) => [row.id, row])
        );
        const mine = [...rows.values()].filter((row) => isFrom(row, pulseId));
        // What the owner has said is wrong stays wrong, however often the same note says it.
        const gone = mine.filter((row) => !row.withdrawn && !wanted.has(row.id));
        const changed = [...wanted.values()].filter((row) => {
          const held = rows.get(row.id);
          return held === undefined || (!held.withdrawn && !sameValue(held, row));
        });
        const drafts = [...removals(gone.map(({ id }) => id)), ...changed.map(record)];
        // A note with nothing left in it has to say that it was read, or the
        // labels the coder put on it would go on speaking for it.
        const stands = changed.length > 0 || mine.some((row) => row.revision !== null && !gone.includes(row));
        const known = readNoteReadRows().some((row) => row.id === noteReadId(pulseId) && row.revision === revision);
        return stands || known ? drafts : [...drafts, receipt(pulseId, revision)];
      }),
    retractNote: (pulseId) =>
      write(({ rows }) =>
        removals([...[...rows.values()].filter((row) => isFrom(row, pulseId)).map(({ id }) => id), noteReadId(pulseId)])
      ),
    recordedFrom: (pulseId) =>
      (snapshot?.recorded ?? []).filter((row) => isFrom(row, pulseId) && !row.withdrawn).map(toObservation),
  };

  return {
    habits,
    facts,
    day: (goalId, day) =>
      answer(`on ${day} ${goalId}`, null, (book) => (isLocalDay(day) ? (habitOf(book, goalId)?.on(day).shown ?? null) : null)),
    onDay,
    recordedOn: (day) => answer(`recorded ${day}`, nothingOn(day), (book) => dayHistory(historyOf(book), day)),
    months: (from, to) =>
      monthsFrom(from, to).flatMap((month) => answer<MonthHistory[]>(`history ${month}`, [], (book) => [monthHistory(historyOf(book), month)])),
    firstMonth: () => answer('first month', null, (book) => firstMonth(historyOf(book))),
    ready: () => latest ?? refresh(),
    dispose: () => {
      for (const stop of stops) stop();
      listeners.clear();
    },
  };
}

// ============================================================================
// Records
// ============================================================================

const BLANK = { times: null, amount: null, sourceRef: null, revision: null, wording: null, sameAs: null, withdrawn: false };

/**
 * The whole record, every time. One device may have taken it back while this
 * one was changing it, and a record brought back by a change holds only what
 * that change wrote.
 */
function record({ id, ...fields }: ObservationRow): EventDraft {
  return { entity: ENTITY.observation, entityId: id, type: 'upsert', fields };
}

/** Takes back whatever is on record under these names, and writes nothing for a name that is not. */
function removals(ids: readonly string[]): EventDraft[] {
  const held = recordsOf(ENTITY.observation);
  return ids
    .filter((id) => Object.hasOwn(held, id))
    .map((entityId) => ({ entity: ENTITY.observation, entityId, type: 'delete' }));
}

function isWholeMorning({ day, morningPart }: AreaReportRow, on: string): boolean {
  return day === on && morningPart === WHOLE_MORNING;
}

function reportRemovals(isGone: (report: AreaReportRow) => boolean): EventDraft[] {
  return readAreaReportRows()
    .filter(isGone)
    .map(({ id }) => ({ entity: ENTITY.areaReport, entityId: id, type: 'delete' }));
}

function receipt(pulseId: string, revision: string): EventDraft {
  const fields = { sourceRef: noteRef(pulseId), revision };
  return { entity: ENTITY.observation, entityId: noteReadId(pulseId), type: 'upsert', fields };
}

function isFrom({ source, sourceRef }: ObservationRow, pulseId: string): boolean {
  return source === 'pulse' && noteIdOf(sourceRef) === pulseId;
}

/** One fact of a note's, said when the note was: working it out later does not make it a later word. */
function rowOf(pulseId: string, revision: string, atMs: number, fact: NoteFact): ObservationRow {
  const { goalId, day, state, times = null, amount, wording = null, sameAs = null } = fact;
  return {
    id: pulseObservationId(pulseId, goalId, day),
    goalId,
    day,
    state,
    times,
    amount: amount === undefined ? null : { ...amount, total: amount.total === true },
    source: 'pulse',
    sourceRef: noteRef(pulseId),
    revision,
    wording,
    sameAs,
    withdrawn: false,
    at: isoOf(atMs),
  };
}

function isoOf(ms: number): string {
  return new Date(Number.isFinite(ms) ? ms : 0).toISOString();
}

// ============================================================================
// The app's own
// ============================================================================

let live: LiveHabits | null = null;

/** The one pair of ports the app shares, made when it is first asked for. */
export function liveHabits(): LiveHabits {
  live ??= createHabitPorts();
  return live;
}
