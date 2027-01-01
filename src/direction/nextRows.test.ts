/**
 * The rows of NEXT.md's table of tests that the engine answers for, each under
 * its own name. Invented people, invented days, and a clock that is handed in.
 */

import { describe, expect, it } from 'vitest';

import { lightDetail } from './detail';
import { explain } from './explain';
import { calendar, commitment, completed, context, event, fact, profile, report, sgt } from './fixtures';
import { habit, moment, note, span, tap } from './habitFixtures';
import { habitMonth, habitSummaries } from './habitView';
import { readHabits } from './habits';
import { project } from './project';
import { AREAS } from './types';
import type { Goal, Preferences, ProjectionInput } from './types';

const weekly = (count: number, unit?: string) => ({ cadence: { count, per: 'week' as const, ...(unit ? { unit } : {}) } });
const daily = { cadence: { count: 1, per: 'day' as const } };

describe('A weekly limit of two occasions, one unknown week, one explicitly covered week, one breach', () => {
  const late = habit('late', { name: 'Lamps left on', kind: 'limit', limit: { max: 2, per: 'week', unit: 'days' } }, 'self');
  const covered = [...span('2026-12-28', '2027-01-01').map(day => tap('late', day, 'missed')), tap('late', '2027-01-02'), tap('late', '2027-01-03')];
  const breach = ['2027-01-04', '2027-01-05', '2027-01-06'].map(day => tap('late', day));
  const others = [habit('whittle', daily), habit('ring', weekly(1), 'family')];
  const at = (now: string, said: typeof covered) => moment(now, [late, ...others], said);
  const value = (now: string, said: typeof covered) => project(at(now, said)).levels?.self.contributions[0].value;

  it('gives no unearned compliance: an unknown week is neither kept nor broken', () => {
    expect(value('2026-12-27 21:00', [])).toBe(0.5);
    const [row] = lightDetail(at('2027-01-03 21:00', covered), 'self').habits ?? [];
    expect(row.streak).toMatchObject({ unit: 'week', current: 0 });
    // The week ends, every day of it spoken for, two used of two: kept.
    const book = readHabits(at('2027-01-04 09:00', covered));
    expect(habitMonth(book, 'late', '2026-12')?.runs).toEqual([{ from: '2026-12-28', to: '2027-01-03' }]);
  });

  it('never invites using what is allowed', () => {
    for (const said of [[], covered, covered.slice(0, 5)]) {
      const input = at('2027-01-02 11:00', said);
      const words = JSON.stringify([habitSummaries(readHabits(input), 'self').map(({ period, month }) => [period, month]), lightDetail(input, 'self').facts]);
      expect(words).not.toContain('"of"');
      expect(project({ ...input, calendar: calendar() }).direction.title).not.toBe(late.text);
    }
  });

  it('is broken in the week it was broken in, can be put right, and leaves every other light alone', () => {
    const broken = [...covered, ...breach];
    expect(value('2027-01-06 21:00', broken)).toBe(0);
    expect(value('2027-01-06 21:00', broken.slice(0, -1))).toBe(value('2027-01-05 21:00', broken.slice(0, -1)));
    expect(value('2027-01-06 21:00', broken.slice(0, -1))).toBeGreaterThan(0);
    const [before, after] = [covered, broken].map(said => project(at('2027-01-06 21:00', said)));
    for (const area of AREAS) {
      if (area === 'self') continue;
      expect(after.levels?.[area]).toEqual(before.levels?.[area]);
      expect(after.lights[area]).toEqual(before.lights[area]);
    }
    expect(after.lights.self.state).not.toBe('attention');
    // A new week is a new week, from nothing known.
    expect(readHabits(at('2027-01-11 09:00', broken)).of('late')?.on('2027-01-11').shown.status).toBe('unknown');
  });
});

describe('Ten days away', () => {
  const goals = [habit('whittle', daily), habit('ferry', weekly(3)), habit('none', { kind: 'limit', limit: { max: 0, per: 'day' } }, 'self')];
  const said = [...span('2026-12-20', '2027-01-02').map(day => tap('whittle', day)), tap('ferry', '2026-12-30'), ...span('2026-12-28', '2027-01-02').map(day => tap('none', day, 'missed'))];
  const back = moment('2027-01-12 09:00', goals, said, { calendar: calendar() });

  it('owes nothing, and has filled nothing in', () => {
    const { lights, levels, direction } = project(back);
    for (const area of AREAS) {
      expect(lights[area].state).not.toBe('attention');
      expect(levels?.[area].brightness).toBeGreaterThanOrEqual(0.65);
    }
    expect(direction.kind).not.toBe('commitment');
    const book = readHabits(back);
    for (const { on } of book.habits) for (const day of span('2027-01-03', '2027-01-11')) expect(on(day).shown).toMatchObject({ status: 'unknown', times: 0, sources: [] });
    expect(habitSummaries(book, 'health').find(({ goalId }) => goalId === 'whittle')?.streak).toMatchObject({ current: 0, last: { length: 14, endedBy: 'unknown' } });
  });

  it('begins again with one check, beside the run there was', () => {
    const book = readHabits({ ...back, observations: [...said, tap('whittle', '2027-01-12', 'done', '08:00')] });
    expect(habitSummaries(book, 'health').find(({ goalId }) => goalId === 'whittle')?.streak).toMatchObject({ current: 1, last: { length: 14 } });
  });

  it('brings no list of its own to an empty profile', () => {
    for (const area of AREAS) expect(lightDetail(moment('2027-01-12 09:00', [], []), area)).toMatchObject({ habits: [], sentences: [], facts: [] });
  });
});

describe('No context, then three overlapping contexts with arbitrary names and different scopes', () => {
  const now = '2027-01-12 11:00';
  const guests = context('Regatta guests', '2027-01-10', '2027-01-14', { heading: 'Long table', areas: ['family'] });
  const slipway = context('The slipway', '2027-01-11', '2027-01-20', { effect: 'ease', areas: ['health'] });
  const kiln = context('Kiln week', '2027-01-12', '2027-01-15', {
    effect: 'ease', areas: ['build'], window: { startMin: 540, endMin: 720 },
  });
  const decision = commitment('Release the blue glaze', { areas: ['build'], dueMs: sgt('2027-01-12 12:00'), estimateMin: 15 });
  const with_ = (contexts: (typeof guests)[], more: Partial<ProjectionInput> = {}): ProjectionInput =>
    moment(now, [], [], { calendar: calendar(), ...more, profile: profile({ contexts, goals: more.profile?.goals ?? [] }) });

  it('asks for none, and knows no list of names', () => {
    expect(project(with_([])).influences).toEqual([]);
    expect(project(with_([guests, slipway, kiln])).influences).toHaveLength(3);
  });

  it('lets a real decision through protected time, and lets go when it is made', () => {
    expect(project(with_([guests, slipway, kiln])).direction.title).toBe('Long table');
    const open = project(with_([guests, slipway, kiln], { commitments: [decision] }));
    expect(open.direction).toMatchObject({ kind: 'commitment', title: 'Release the blue glaze', actionRef: decision.ref });
    const { item, command } = completed(decision, '2027-01-12 10:59');
    expect(project(with_([guests, slipway, kiln], { commitments: [item], lastCommand: command })).direction.title).toBe('Long table');
  });

  it('ends one and leaves the others as they were', () => {
    const ended = { ...guests, endedAtMs: sgt('2027-01-12 10:00') };
    expect(project(with_([ended, slipway, kiln])).influences.sort()).toEqual([slipway.id, kiln.id].sort());
  });

  it('excuses its own area, and only for what its own hours cover', () => {
    const shape = habit('shape', { ...daily, window: { startMin: 600, endMin: 660 } }, 'build');
    const sand = habit('sand', daily, 'build');
    const whittle = habit('whittle', daily);
    const read = habit('read', daily, 'self');
    const book = readHabits(with_([guests, slipway, kiln], { profile: profile({ goals: [shape, sand, whittle, read] }) }));
    const status = (id: string) => book.of(id)?.on('2027-01-12').shown.status;
    // The kiln takes the morning. What can be done that evening is still asked.
    expect([status('shape'), status('sand'), status('whittle'), status('read')]).toEqual(['excused', 'unknown', 'excused', 'unknown']);
  });
});

describe('Completed morning, later call, free afternoon', () => {
  const lens: Preferences['workMorning'] = {
    enabled: true,
    window: { startMin: 510, endMin: 750 },
    parts: [{ id: 'orders', label: 'Orders' }, { id: 'glaze', label: 'Glaze notes' }],
  };
  const call = event('Supplier call', '2027-01-12 16:00', '2027-01-12 16:30', ['work']);
  const goals: Goal[] = [habit('ferry', weekly(3)), habit('bench', weekly(10, 'hours'), 'work')];
  const at = (time: string, more: Partial<ProjectionInput> = {}, workMorning = lens): ProjectionInput => {
    const input = moment(`2027-01-12 ${time}`, goals, [], { calendar: calendar([call]), ...more });
    input.profile.preferences.workMorning = workMorning;
    return input;
  };
  const all = report('m', '2027-01-12 09:40', ['work'], { morningPart: 'all' });

  it('one report covers the agreed work, or each part its own', () => {
    expect(project(at('09:30')).direction).toMatchObject({ title: 'Work', detail: 'Orders · Glaze notes' });
    expect(project(at('10:00', { evidence: [{ ...all, morningPart: 'orders' }] })).direction.detail).toBe('Glaze notes');
    for (const evidence of [[all], ['orders', 'glaze'].map(part => ({ ...all, ref: `report:${part}`, morningPart: part }))]) {
      const { direction, lights } = project(at('10:00', { evidence }));
      expect(direction).toMatchObject({ kind: 'open', title: 'Open until 16:00' });
      expect(lights.work.state).toBe('enough');
    }
  });

  it('finished early, the time is given back, and nothing is found to fill it', () => {
    for (const time of ['10:00', '12:29', '13:00', '15:00']) {
      const input = at(time, { evidence: [all] });
      const projection = project(input);
      expect(projection.direction).toMatchObject({ kind: 'open', title: 'Open until 16:00' });
      expect(explain(input, projection).reason).toContain('Nothing is due');
    }
    // Asked for, it is not filler.
    const asked = report('a', '2027-01-12 12:45', ['health'], { stance: 'attention' });
    expect(project(at('13:00', { evidence: [all, asked] })).direction.title).toBe('ferry');
  });

  it('keeps the real call, and a real obligation', () => {
    expect(project(at('13:00', { evidence: [all] })).anchor?.ref).toBe(call.ref);
    expect(project(at('16:10', { evidence: [all] })).direction.title).toBe('Supplier call');
    const due = commitment('Send the invoice', { areas: ['work'], dueMs: sgt('2027-01-12 15:00') });
    expect(project(at('13:00', { evidence: [all], commitments: [due] })).direction.title).toBe('Send the invoice');
  });

  it('is covered by what was said, and not by hours, a calendar or somebody’s note', () => {
    const evidence = [fact('n', '2027-01-12 08:30', ['work'], { measure: { value: 200, unit: 'minutes', quality: 'stated' } })];
    expect(project(at('12:00', { evidence, calendar: calendar([event('Desk', '2027-01-12 08:30', '2027-01-12 11:30', ['work'])]) })).direction.title).toBe('Work');
  });

  it('stops asking at the cut-off the owner chose', () => {
    expect(project(at('12:29')).direction.title).toBe('Work');
    expect(project(at('12:31')).direction.title).not.toBe('Work');
    expect(project(at('11:00', {}, { ...lens, window: { startMin: 510, endMin: 600 } })).direction.title).not.toBe('Work');
  });

  it('more hours earn the light nothing further', () => {
    // What the row in the Work light is read from is the same report.
    const morning = { id: 'report:m', goalId: 'work-morning', day: '2027-01-12', state: 'done' as const, source: 'manual' as const, sourceRef: 'report:m', part: 'all', assertedAtMs: all.observedAt };
    const worked = (hours: number) => [morning, note('w', 'bench', '2027-01-12', { amount: { value: hours, unit: 'hours', quality: 'stated' } })];
    const level = (hours: number) => project(at('20:00', { evidence: [all], observations: worked(hours) })).levels?.work;
    expect(level(10)).toMatchObject({ brightness: 1, height: 1 });
    expect(level(16)).toEqual(level(10));
  });
});
