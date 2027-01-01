/**
 * Hand-written stand-ins for the two things a note's reading stands between: a
 * service that reads notes, and the place facts about habits are kept. Tests
 * only; nothing in the app imports this.
 *
 * The service answers over the real HTTP shape (`interpret/wire.ts`), checks
 * what it is sent as strictly as a real one would have to, and writes down every
 * request, because a request is what is paid for. What it "understands" is
 * written out by hand in each test. It is not evidence about any real one.
 *
 * The habits are the contract of `now/habitPorts.ts` kept in a map: one status
 * for a day out of every assertion about it, a note's facts replaced as a whole,
 * and a tap that nothing but a tap can undo.
 */

import { manualObservationId, pulseObservationId } from '../direction/habitTypes';
import type { DayStatus, HabitDay, HabitMonth, HabitSourceNote, Observation } from '../direction/habitTypes';
import type { InterpretationRequest } from '../interpret/contract';
import { eachDay } from '../interpret/days';
import { INTERPRETATIONS_PATH, REFUSALS } from '../interpret/wire';
import type { WireRefusal } from '../interpret/wire';
import type { HabitsPort, NoteFact, NoteFactsPort } from '../now/habitPorts';

// ============================================================================
// A service that reads notes
// ============================================================================

export const READER_ADDRESS = 'https://reader.example.invalid';
export const READER_KEY = 'not-a-real-key-and-long-enough-to-be-one';
export const READER_URL = `${READER_ADDRESS}${INTERPRETATIONS_PATH}`;

/** What it makes of one note: a reading, a refusal by name, or a whole response of its own. */
export type Understanding = object | WireRefusal | Response | Promise<Response>;

export interface StandInReader {
  /** Every request it was sent, oldest first, whatever came of it. */
  requests: InterpretationRequest[];
  /** What it makes of notes from now on. */
  understands: (answer: (request: InterpretationRequest) => Understanding) => void;
  /** Leave the next request unanswered. Returns the way to answer it. */
  hold: () => { answer: (understanding: object | WireRefusal) => void };
  /** One request, answered as the service would. */
  handle: (url: string, init: RequestInit | undefined) => Promise<Response>;
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const refuse = (why: WireRefusal): Response => json(REFUSALS[why], { error: why });

const NOTHING = { observations: [], intentions: [], morning: [], contexts: [], commitments: [] };

export function standInReader(): StandInReader {
  const requests: InterpretationRequest[] = [];
  let understand: (request: InterpretationRequest) => Understanding = () => ({});
  let held: Promise<object | WireRefusal> | null = null;

  const respond = async (request: InterpretationRequest, understanding: Understanding): Promise<Response> => {
    const made = await understanding;
    if (made instanceof Response) return made;
    if (typeof made === 'string') return refuse(made as WireRefusal);
    return json(200, { noteId: request.noteId, revision: request.revision, reading: { ...NOTHING, ...made } });
  };

  return {
    requests,
    understands: (answer) => {
      understand = answer;
    },
    hold: () => {
      let answer: (understanding: object | WireRefusal) => void = () => undefined;
      held = new Promise((resolve) => {
        answer = resolve;
      });
      return { answer: (understanding) => answer(understanding) };
    },
    handle: async (url, init) => {
      if (url !== READER_URL) return refuse('not_found');
      if (init?.method !== 'POST') return refuse('method_not_allowed');
      const headers = new Headers(init.headers);
      if (headers.get('content-type') !== 'application/json') return refuse('unsupported_media_type');
      const request = JSON.parse(String(init.body)) as InterpretationRequest;
      requests.push(request);
      if (headers.get('authorization') !== `Bearer ${READER_KEY}`) return refuse('unauthorized');

      const waiting = held;
      held = null;
      if (waiting === null) return respond(request, understand(request));
      // A browser that gives up on a request hears nothing more about it.
      return new Promise<Response>((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
        void waiting.then((understanding) => respond(request, understanding)).then(resolve, reject);
      });
    },
  };
}

// ============================================================================
// Somewhere to keep what is known about habits
// ============================================================================

export interface MemoryHabits {
  facts: NoteFactsPort;
  habits: Pick<HabitsPort, 'month' | 'check' | 'uncheck' | 'retract'>;
  /** What one day of one habit comes to. */
  on: (goalId: string, day: string) => HabitDay;
  /** Every assertion standing, by its id. */
  ids: () => string[];
  /** How many times anything was written. The same facts again are not a write. */
  writes: () => number;
  /** Refuse to store anything until told otherwise. */
  fail: (failing: boolean) => void;
  /** Keep the next note's facts from landing until told to. */
  hold: () => { waiting: () => number; land: () => void };
}

const LABELS: Readonly<Record<Observation['source'], string>> = {
  manual: 'You checked it',
  pulse: 'From a note',
  connected: 'Connected',
  legacy: 'From the old checklist',
};

/** The first and last day of a `YYYY-MM`. */
function daysIn(month: string): string[] {
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
  return eachDay(`${month}-01`, last);
}

export function memoryHabits(others: readonly Observation[] = []): MemoryHabits {
  const standing = new Map<string, Observation>(others.map((one) => [one.id, one]));
  let writes = 0;
  let failing = false;
  let held: { landed: Promise<void>; reached: () => void } | null = null;

  const assertWorking = () => {
    if (failing) throw new Error('the device is full');
  };
  const write = (change: () => void) => {
    assertWorking();
    writes += 1;
    change();
  };
  const ofNote = (pulseId: string) => [...standing.values()].filter((one) => one.sourceRef === `pulse:${pulseId}`);

  const on = (goalId: string, day: string): HabitDay => {
    const about = [...standing.values()].filter((one) => one.goalId === goalId && one.day === day);
    const behind = (state: Observation['state']) => about.filter((one) => one.state === state);
    const found = (['done', 'missed', 'excused'] as const).find((state) => behind(state).length > 0);
    const status: DayStatus = found === undefined ? 'unknown' : found === 'done' ? 'confirmed' : found;
    const sources = (found === undefined ? [] : behind(found))
      .sort((a, b) => b.assertedAtMs - a.assertedAtMs)
      .map((one): HabitSourceNote => {
        const note: HabitSourceNote = { source: one.source, observationId: one.id, label: LABELS[one.source], atMs: one.assertedAtMs };
        if (one.sourceRef !== undefined) note.sourceRef = one.sourceRef;
        if (one.wording !== undefined) note.wording = one.wording;
        return note;
      });
    return {
      day,
      status,
      // However many say so, it is one day. Only a number somebody gave is more.
      times: status === 'confirmed' ? Math.max(1, ...behind('done').map((one) => one.times ?? 1)) : 0,
      sources,
      checkedByHand: sources.some((one) => one.source === 'manual'),
    };
  };

  const observationOf = (note: { pulseId: string; revision: string; atMs: number }, fact: NoteFact): Observation => ({
    ...fact,
    id: pulseObservationId(note.pulseId, fact.goalId, fact.day),
    source: 'pulse',
    sourceRef: `pulse:${note.pulseId}`,
    revision: note.revision,
    assertedAtMs: note.atMs,
  });

  return {
    on,
    ids: () => [...standing.keys()].sort(),
    writes: () => writes,
    fail: (next) => {
      failing = next;
    },
    hold: () => {
      let waiting = 0;
      let land: () => void = () => undefined;
      const landed = new Promise<void>((resolve) => {
        land = resolve;
      });
      held = { landed, reached: () => (waiting += 1) };
      return { waiting: () => waiting, land: () => land() };
    },
    facts: {
      applyFromNote: async (note, facts) => {
        const gate = held;
        held = null;
        gate?.reached();
        await gate?.landed;
        assertWorking();
        const next = new Map(facts.map((fact) => observationOf(note, fact)).map((one) => [one.id, one]));
        const now = new Map(ofNote(note.pulseId).map((one) => [one.id, one]));
        const same = next.size === now.size && [...next].every(([id, one]) => JSON.stringify(now.get(id)) === JSON.stringify(one));
        if (same) return;
        write(() => {
          for (const id of now.keys()) standing.delete(id);
          for (const [id, one] of next) standing.set(id, one);
        });
      },
      retractNote: async (pulseId) => {
        assertWorking();
        const now = ofNote(pulseId);
        if (now.length === 0) return;
        write(() => now.forEach((one) => standing.delete(one.id)));
      },
      recordedFrom: (pulseId) => ofNote(pulseId),
    },
    habits: {
      month: (goalId, month): HabitMonth => {
        const days = daysIn(month).map((day) => on(goalId, day));
        return {
          goalId,
          month,
          title: goalId,
          days,
          firstWeekday: 1,
          counts: { days: days.filter((one) => one.status === 'confirmed').length, times: 0, missed: 0 },
          streak: { unit: 'day', current: 0 },
          facts: [],
          hasPrevious: false,
          hasNext: false,
        };
      },
      check: async (goalId, day) => {
        const id = manualObservationId(goalId, day);
        assertWorking();
        if (standing.has(id)) return;
        write(() => standing.set(id, { id, goalId, day, state: 'done', source: 'manual', assertedAtMs: Date.now() }));
      },
      uncheck: async (goalId, day) => {
        write(() => standing.delete(manualObservationId(goalId, day)));
      },
      retract: async (id) => {
        assertWorking();
        if (!standing.has(id)) return;
        write(() => standing.delete(id));
      },
    },
  };
}
