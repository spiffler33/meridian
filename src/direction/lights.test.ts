/**
 * Five lights, four states, and only explicit reasons for the loud one.
 *
 * The failure to fear here is a kind one: a light that says "needs attention"
 * because an area has been quiet. Nothing about silence, a low count or a
 * limit may ever produce it, and every state has to be able to name the
 * records it came from.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { commitment, context, event, calendar, fact, goal, input, preferences, profile, report } from './fixtures';
import { project } from './index';
import type { Area, Evidence, Light, Profile, ProjectionInput } from './types';

const NOW = '2027-01-12 14:15';

function light(area: Area, evidence: Evidence[], overrides: Partial<ProjectionInput> = {}): Light {
  return project(input(NOW, { evidence, ...overrides })).lights[area];
}

const withProfile = (overrides: Partial<Profile>) => ({ profile: profile(overrides) });

describe('unknown', () => {
  it('is what every light is with nothing recorded', () => {
    const { lights } = project(input(NOW));
    expect(Object.keys(lights)).toEqual(['health', 'work', 'family', 'build', 'self']);
    for (const state of Object.values(lights)) expect(state).toEqual({ state: 'unknown', refs: [] });
  });

  it('is where a light stays when all there is is a plan', () => {
    const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
    expect(light('health', [], { calendar: calendar([gym]) })).toEqual({ state: 'unknown', refs: [] });
    const past = fact('p', '2027-01-10 07:00', ['health'], { kind: 'planned' });
    expect(light('health', [past])).toEqual({ state: 'unknown', refs: [] });
  });

  it('is where it stays for a note in no area', () => {
    const { lights } = project(input(NOW, { evidence: [fact('a', '2027-01-12 09:00', [])] }));
    for (const state of Object.values(lights)) expect(state.state).toBe('unknown');
  });
});

describe('some', () => {
  it('takes one fact in the last seven local days, whatever kind of knowing it is', () => {
    for (const kind of ['confirmed', 'reported', 'estimated', 'corrected'] as const) {
      expect(light('self', [fact('a', '2027-01-06 00:00', ['self'], { kind })])).toEqual({ state: 'some', refs: ['pulse:a'] });
    }
    expect(light('self', [fact('a', '2027-01-05 23:59', ['self'])]).state).toBe('unknown');
  });

  it('credits one walk to both areas it was in', () => {
    const walk = fact('walk', '2027-01-11 18:00', ['family', 'health']);
    expect(light('health', [walk])).toEqual({ state: 'some', refs: ['pulse:walk'] });
    expect(light('family', [walk])).toEqual({ state: 'some', refs: ['pulse:walk'] });
  });

  it('names its facts newest first', () => {
    const evidence = [fact('a', '2027-01-09 08:00', ['self']), fact('b', '2027-01-12 08:00', ['self'])];
    expect(light('self', evidence).refs).toEqual(['pulse:b', 'pulse:a']);
  });
});

describe('enough', () => {
  const often = goal('Move on most days', 'health', { cadence: { count: 3, per: 'week' } });
  const moved = (day: string, overrides: Partial<Evidence> = {}) =>
    fact(day, `${day} 07:00`, ['health'], { kind: 'confirmed', ...overrides });
  const three = [moved('2027-01-07'), moved('2027-01-09'), moved('2027-01-11')];

  it('is what the owner says it is', () => {
    expect(light('family', [report('r', '2027-01-08 20:00', ['family'], { stance: 'enough' })])).toEqual({
      state: 'enough',
      refs: ['report:r'],
    });
    expect(light('self', [report('r', '2027-01-08 20:00', ['self'], { stance: 'rest' })]).state).toBe('enough');
  });

  it('is a cadence met in the last seven days', () => {
    expect(light('health', three, withProfile({ goals: [often] }))).toEqual({
      state: 'enough',
      refs: ['pulse:2027-01-11', 'pulse:2027-01-09', 'pulse:2027-01-07'],
    });
    expect(light('health', three.slice(1), withProfile({ goals: [often] })).state).toBe('some');
  });

  it('is not met by an estimate, a plan or a report of how things are going', () => {
    const last = (overrides: Partial<Evidence>) => [...three.slice(0, 2), moved('2027-01-11', overrides)];
    for (const overrides of [{ kind: 'estimated' }, { kind: 'planned' }, { kind: 'reported', stance: 'ease' }] as const) {
      expect(light('health', last(overrides), withProfile({ goals: [often] })).state).toBe('some');
    }
  });

  it('counts by a goal’s own tags when it has them, and by the area when it does not', () => {
    const lifts = { ...often, counts: { habits: ['strength'], activities: [] } };
    expect(light('health', three, withProfile({ goals: [lifts] })).state).toBe('some');
    const tagged = three.map(item => ({ ...item, tags: { habit: 'strength' } }));
    expect(light('health', tagged, withProfile({ goals: [lifts] })).state).toBe('enough');
    const empty = { ...often, counts: { habits: [], activities: [] } };
    expect(light('health', three, withProfile({ goals: [empty] })).state).toBe('enough');
  });

  it('asks a daily cadence of today only, so a missed Tuesday does not last a week', () => {
    const daily = goal('Read something', 'self', { cadence: { count: 1, per: 'day' } });
    const today = fact('a', '2027-01-12 07:00', ['self']);
    const yesterday = fact('b', '2027-01-11 07:00', ['self']);
    expect(light('self', [today], withProfile({ goals: [daily] })).state).toBe('enough');
    expect(light('self', [yesterday], withProfile({ goals: [daily] })).state).toBe('some');
  });

  it('is never reached through a limit, a switched-off goal, last year’s intention or a cadence of nothing', () => {
    const goals = [
      goal('At most three late calls', 'health', { kind: 'limit', cadence: { count: 1, per: 'week' }, limit: { max: 3, per: 'week' } }),
      goal('Switched off', 'health', { active: false, cadence: { count: 1, per: 'week' } }),
      goal('Last year', 'health', { intentionYear: 2026, cadence: { count: 1, per: 'week' } }),
      goal('Nothing asked', 'health', { cadence: { count: 0, per: 'week' } }),
    ];
    expect(light('health', three, withProfile({ goals })).state).toBe('some');
    expect(light('health', [], withProfile({ goals })).state).toBe('unknown');
  });

  it('is today’s work morning covered', () => {
    const covered = report('m', '2027-01-12 11:00', ['work'], { morningPart: 'all' });
    expect(light('work', [covered])).toEqual({ state: 'enough', refs: ['report:m'] });
    expect(light('work', [report('m', '2027-01-11 11:00', ['work'], { morningPart: 'all' })]).state).toBe('some');
  });
});

describe('attention', () => {
  it('is what the owner asked for, until a later word settles it', () => {
    const strain = report('s', '2027-01-09 20:00', ['work'], { stance: 'strain' });
    expect(light('work', [strain])).toEqual({ state: 'attention', refs: ['report:s'] });

    const eased = report('e', '2027-01-10 20:00', ['work'], { stance: 'ease' });
    expect(light('work', [strain, eased])).toEqual({ state: 'some', refs: ['report:e', 'report:s'] });

    const enough = report('n', '2027-01-10 20:00', ['work'], { stance: 'enough' });
    expect(light('work', [strain, enough]).state).toBe('enough');

    const again = report('a', '2027-01-11 20:00', ['work'], { stance: 'attention' });
    expect(light('work', [strain, enough, again])).toEqual({ state: 'attention', refs: ['report:a'] });
  });

  it('does not come of two reports at the same instant', () => {
    const at = '2027-01-10 20:00';
    const pair = [report('a', at, ['work'], { stance: 'strain' }), report('z', at, ['work'], { stance: 'ease' })];
    expect(light('work', pair).state).toBe('some');
    expect(light('work', [...pair].reverse()).state).toBe('some');
  });

  it('is settled in one area without settling another', () => {
    const strain = report('s', '2027-01-09 20:00', ['work', 'self'], { stance: 'strain' });
    const rest = report('r', '2027-01-10 20:00', ['self'], { stance: 'rest' });
    expect(light('work', [strain, rest]).state).toBe('attention');
    expect(light('self', [strain, rest]).state).toBe('enough');
  });

  it('is an open commitment due today or before, and nothing else about one', () => {
    const due = (overrides = {}) => ({ commitments: [commitment('Seed list', { areas: ['build'], ...overrides })] });
    const state = (overrides = {}) => light('build', [], due(overrides)).state;
    expect(state({ dueDay: '2027-01-12' })).toBe('attention');
    expect(state({ dueDay: '2027-01-08' })).toBe('attention');
    expect(state({ dueDay: '2027-01-13' })).toBe('unknown');
    expect(state({ pinned: true })).toBe('unknown');
    expect(state({ dueDay: '2027-01-12', status: 'waiting' })).toBe('unknown');
    expect(state({ dueDay: '2027-01-12', status: 'held' })).toBe('unknown');
    expect(state({ dueDay: '2027-01-12', isEvent: true })).toBe('attention');
    // Something to show up to is over when its day is. It is not late.
    expect(state({ dueDay: '2027-01-08', isEvent: true })).toBe('unknown');
  });

  it('is suppressed while less is being asked of the area, and only there', () => {
    const easing = context('Recovery', '2027-01-10', '2027-01-20', { effect: 'ease', areas: ['work'] });
    const strain = report('s', '2027-01-11 20:00', ['work', 'self'], { stance: 'strain' });
    const shown = withProfile({ contexts: [easing] });
    expect(light('work', [strain], shown).state).toBe('some');
    expect(light('self', [strain], shown).state).toBe('attention');
    const due = { ...shown, commitments: [commitment('Seed list', { areas: ['work'], dueDay: '2027-01-12' })] };
    expect(light('work', [], due).state).toBe('unknown');
  });

  it('is never said by silence, however long', () => {
    const goals = [goal('Move on most days', 'health', { kind: 'commitment', cadence: { count: 5, per: 'week' } })];
    const morning = { enabled: true, window: { startMin: 480, endMin: 840 }, parts: [{ id: 'a', label: 'Replies' }] };
    for (const now of ['2027-01-12 14:15', '2027-01-22 14:15', '2027-06-30 23:59']) {
      const { lights } = project(input(now, { profile: profile({ goals, preferences: preferences({ workMorning: morning }) }) }));
      for (const state of Object.values(lights)) expect(state).toEqual({ state: 'unknown', refs: [] });
    }
  });
});
