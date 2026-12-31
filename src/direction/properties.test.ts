/**
 * What must hold for any input at all.
 *
 * The other tests ask whether particular moments read well. These build a few
 * hundred improbable ones — every status, clashing times, duplicate refs,
 * contexts on top of each other — and ask only for the promises that have no
 * exceptions: the order of the input never shows, nothing is ever shouted,
 * nothing is claimed that cannot be traced to a record, and the input itself
 * is left alone. The generator is seeded, so a failure is the same failure
 * every time.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { calendar, commitment, context, event, fact, goal, input, preferences, profile, report, sgt, shuffled } from './fixtures';
import { explain, lightDetail, presentNow, project } from './index';
import { addDays, clockLabel } from './time';
import { AREAS } from './types';
import type { Area, CalendarInput, Commitment, Context, Evidence, Goal, LastCommand, ProjectionInput } from './types';

const MOMENTS = 200;

/** Lehmer's generator: small, seeded and the same on every machine. */
function dice(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  const below = (limit: number) => Math.floor(next() * limit);
  const pick = <T,>(items: readonly T[]): T => items[below(items.length)];
  const chance = (odds: number) => next() < odds;
  const some = <T,>(items: readonly T[]): T[] => items.filter(() => chance(0.4));
  const many = <T,>(limit: number, make: (index: number) => T): T[] => Array.from({ length: below(limit + 1) }, (_, i) => make(i));
  return { below, pick, chance, some, many };
}

/** An improbable but well-formed moment. Titles are colours; nothing here means anything. */
function anyMoment(seed: number): ProjectionInput {
  const { below, pick, chance, some, many } = dice(seed * 7919 + 1);
  const day = addDays('2027-01-12', below(3) * 5);
  const near = (spread: number) => addDays(day, below(spread * 2 + 1) - spread);
  const time = () => `${String(below(24)).padStart(2, '0')}:${String(pick([0, 15, 30, 45, 59])).padStart(2, '0')}`;
  const words = ['Amber', 'Birch', 'Cobalt', 'Dune', 'Ember', 'Fern', 'Garnet', 'Heath and hill and hollow beyond the harbour'];
  const window = () => {
    const startMin = below(20) * 60;
    return { startMin, endMin: startMin + 60 * (1 + below(5)), ...(chance(0.5) ? { days: some([1, 2, 3, 4, 5, 6, 7]) } : {}) };
  };

  const events = many(6, index => {
    const start = sgt(`${near(1)} ${time()}`);
    const made = event(pick(words), '2027-01-12 09:00', '2027-01-12 10:00', some(AREAS));
    return { ...made, ref: `cal:${pick(['x', 'y', index])}`, startMs: start, endMs: start + below(30) * 600_000 };
  });
  const items = many(7, (index): Commitment => {
    const base = commitment(pick(words), { ref: `tower:${index}`, areas: some(AREAS), pinned: chance(0.15), isEvent: chance(0.15) });
    return {
      ...base,
      status: pick(['open', 'open', 'open', 'done', 'waiting', 'held']),
      ...(chance(0.5) ? { dueMs: sgt(`${near(1)} ${time()}`) } : {}),
      ...(chance(0.3) ? { dueDay: near(2) } : {}),
      ...(chance(0.6) ? { estimateMin: pick([10, 20, 45, 90, 240]) } : {}),
      ...(chance(0.3) ? { doneAtMs: sgt(`${near(3)} ${time()}`) } : {}),
    };
  });
  const evidence = many(14, (index): Evidence => {
    const when = `${near(12)} ${time()}`;
    const link = {
      ...(chance(0.2) ? { sameAs: pick(['cal:x', 'cal:y', 'pulse:0', 'pulse:1']) } : {}),
      ...(chance(0.15) ? { supersedes: pick(['pulse:0', 'pulse:1', 'pulse:2', 'pulse:3']) } : {}),
      ...(chance(0.3) ? { tags: { activity: pick(['walk', 'meal']) } } : {}),
      ...(chance(0.3) ? { measure: { unit: pick(['minutes', 'kcal'] as const), value: below(900), quality: pick(['stated', 'estimated'] as const) } } : {}),
    };
    if (chance(0.3)) {
      const stance = pick(['ease', 'strain', 'attention', 'enough', 'rest'] as const);
      return report(`${index}`, when, some(AREAS), chance(0.4) ? { morningPart: pick(['a', 'b', 'all']) } : { stance });
    }
    return fact(`${index}`, when, some(AREAS), { kind: pick(['confirmed', 'reported', 'planned', 'estimated', 'corrected']), ...link });
  });
  const contexts = many(5, (index): Context => {
    const from = near(6);
    return context(pick(words), from, chance(0.6) ? addDays(from, below(9)) : null, {
      id: `context-${index}`,
      areas: some(AREAS),
      effect: pick(['protect', 'emphasise', 'ease']),
      strength: pick(['soft', 'soft', 'commitment']),
      pinned: chance(0.2),
      ...(chance(0.4) ? { heading: pick(words) } : {}),
      ...(chance(0.4) ? { window: window() } : {}),
      ...(chance(0.15) ? { endedAtMs: sgt(`${near(1)} ${time()}`) } : {}),
    });
  });
  const goals = many(5, (index): Goal => {
    const kind = pick(['commitment', 'wish', 'limit'] as const);
    return goal(pick(words), pick(AREAS), {
      id: `goal-${index}`,
      kind,
      active: chance(0.85),
      ...(kind !== 'limit' && chance(0.5) ? { cadence: { count: 1 + below(4), per: pick(['day', 'week'] as const) } } : {}),
      ...(kind === 'limit' ? { limit: { max: below(4), per: 'week' as const } } : {}),
      ...(chance(0.3) ? { window: window() } : {}),
      ...(chance(0.2) ? { intentionYear: pick([2026, 2027]) } : {}),
    });
  });
  const listed: CalendarInput = calendar(events, {
    status: pick(['current', 'current', 'stale', 'unavailable']),
    allDay: many(2, index => ({ ref: `cal:day-${index}`, title: pick(words), calendar: 'fixture' })),
    ...(chance(0.2) ? { coversFromDay: near(3), coversToDay: near(3) } : {}),
  });
  const done = items.find(item => item.status === 'done');
  const lastCommand: LastCommand | null =
    done === undefined || chance(0.5)
      ? null
      : {
          id: 'command:0',
          kind: 'complete',
          ref: done.ref,
          title: done.title,
          areas: done.areas,
          atMs: sgt(`${day} 00:05`),
          prior: { status: 'open', rev: 'r0' },
          revAfter: pick([done.rev, 'other']),
        };
  const workMorning = chance(0.6)
    ? { enabled: chance(0.9), window: { startMin: 480, endMin: 840, days: [1, 2, 3, 4, 5] }, parts: [{ id: 'a', label: 'Amber' }, { id: 'b', label: 'Birch' }] }
    : null;

  return input(sgt(`${day} ${time()}`) + below(60_000), {
    profile: profile({ preferences: preferences({ workMorning }), goals, contexts }),
    evidence,
    commitments: items,
    calendar: listed,
    lastCommand,
  });
}

function everything(moment: ProjectionInput) {
  const projection = project(moment);
  return {
    projection,
    view: presentNow(moment, projection),
    explanation: explain(moment, projection),
    details: AREAS.map(area => lightDetail(moment, area)),
  };
}

/** Every string anywhere in a value. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(strings);
}

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) freeze(inner);
    Object.freeze(value);
  }
  return value;
}

const moments = Array.from({ length: MOMENTS }, (_, index) => freeze(anyMoment(index + 1)));
/** Each moment answered once, and read by every test below. */
const answers = moments.map(everything);

describe('any moment', () => {
  it('reads the same however its sources were listed, and changes none of them', () => {
    // The inputs are frozen, so a single write anywhere below would throw.
    moments.forEach((moment, index) => {
      const mixed: ProjectionInput = {
        ...moment,
        evidence: shuffled(moment.evidence, index + 1),
        commitments: shuffled(moment.commitments, index + 2),
        calendar: {
          ...moment.calendar,
          events: shuffled(moment.calendar.events, index + 3),
          allDay: shuffled(moment.calendar.allDay, index + 4),
        },
        profile: {
          ...moment.profile,
          goals: shuffled(moment.profile.goals, index + 5),
          contexts: shuffled(moment.profile.contexts, index + 6),
        },
      };
      expect(everything(mixed)).toEqual(answers[index]);
    });
  });

  it('is never shouted, scored or left with a hole in a sentence', () => {
    const said = new Set(answers.flatMap(strings));
    const wrong = ['!', '%', 'undefined', 'NaN', 'null', 'Invalid', '  '];
    expect([...said].filter(text => wrong.some(part => text.includes(part)))).toEqual([]);
    expect(said.size).toBeGreaterThan(500);
  });

  it('lights "attention" only from a record that says so, and never where less is being asked', () => {
    let seen = 0;
    for (const [index, moment] of moments.entries()) {
      const { lights, influences } = answers[index].projection;
      const eased = (area: Area) =>
        moment.profile.contexts.some(
          item => influences.includes(item.id) && item.effect === 'ease' && (item.areas.length === 0 || item.areas.includes(area))
        );
      for (const area of AREAS) {
        const { state, refs } = lights[area];
        expect(refs.length === 0).toBe(state === 'unknown');
        if (state !== 'attention') continue;
        seen += 1;
        expect(eased(area)).toBe(false);
        for (const ref of refs) {
          const said = moment.evidence.find(item => item.ref === ref);
          const due = moment.commitments.find(item => item.ref === ref);
          expect(said?.stance === 'strain' || said?.stance === 'attention' || due?.status === 'open').toBe(true);
          expect((said ?? due)?.areas).toContain(area);
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('takes nothing from a limit or a bare sentence: no light moves when they are taken away', () => {
    let limits = 0;
    for (const [index, moment] of moments.entries()) {
      const { goals } = moment.profile;
      const counted = goals.filter(item => item.kind !== 'limit' && item.cadence !== undefined);
      limits += goals.length - counted.length;
      const without = project({ ...moment, profile: { ...moment.profile, goals: counted } });
      expect(without.lights).toEqual(answers[index].projection.lights);
      const [ref] = answers[index].projection.direction.reasonRefs;
      expect(goals.find(item => `goal:${item.id}` === ref)?.kind).not.toBe('limit');
    }
    expect(limits).toBeGreaterThan(100);
  });

  it('traces every direction to records it was given, and offers to finish only what is open', () => {
    const kinds = new Set<string>();
    for (const [index, moment] of moments.entries()) {
      const { direction, undo } = answers[index].projection;
      kinds.add(direction.kind);
      const known = [
        ...moment.evidence.map(item => item.ref),
        ...moment.commitments.map(item => item.ref),
        ...moment.calendar.events.map(item => item.ref),
        ...moment.profile.goals.map(item => `goal:${item.id}`),
        ...moment.profile.contexts.map(item => `context:${item.id}`),
      ];
      expect(direction.title.length).toBeGreaterThan(0);
      for (const ref of direction.reasonRefs) expect(known).toContain(ref);
      expect(new Set(direction.reasonRefs).size).toBe(direction.reasonRefs.length);
      expect(direction.choices?.length ?? 2).toBe(2);
      expect(direction.choices !== undefined).toBe(direction.kind === 'conflict');
      if (direction.actionRef !== undefined) {
        const item = moment.commitments.find(candidate => candidate.ref === direction.actionRef);
        expect(item).toMatchObject({ status: 'open', isEvent: false });
      }
      if (undo !== null) expect(moment.commitments.find(item => item.ref === undo.ref)?.rev).toBe(undo.revAfter);
    }
    expect([...kinds].sort()).toEqual(['commitment', 'conflict', 'intention', 'open', 'unknown']);
  });

  it('calls time open only on the word of a current calendar with nothing under way', () => {
    for (const { projection } of answers) {
      const { direction, anchor, anchorOngoing, calendar: status } = projection;
      const claims = direction.kind === 'open' || (direction.detail ?? '').startsWith('Open until');
      if (!claims) continue;
      expect(status).toBe('current');
      expect(anchorOngoing).toBe(false);
      if (anchor !== undefined) {
        expect([direction.title, direction.detail]).toContain(`Open until ${clockLabel(anchor.startMs, 'Asia/Singapore')}`);
      }
    }
  });

  it('counts down to nothing that has ended, and is looked at again within the minute', () => {
    for (const [index, moment] of moments.entries()) {
      const { anchor, later, reevaluateAtMs } = answers[index].projection;
      expect(later[0]).toEqual(anchor);
      later.forEach((item, index) => {
        expect(Math.max(item.startMs, item.endMs ?? 0)).toBeGreaterThan(moment.nowMs);
        if (index > 0) expect(item.startMs).toBeGreaterThanOrEqual(later[index - 1].startMs);
      });
      expect(reevaluateAtMs).toBeGreaterThan(moment.nowMs);
      expect(reevaluateAtMs - moment.nowMs).toBeLessThanOrEqual(60_000);
    }
  });
});
