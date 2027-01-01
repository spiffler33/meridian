/** Habit fields and observations as they are kept: what reads, what is dropped, and what is left alone. */

import { describe, expect, it } from 'vitest';

import { toDirectionPrefsRow, toGoalRow, toNoteReadRow, toObservationRow } from './directionRows';

const AT = '2027-01-12T00:00:00.000Z';
const GOAL = { area: 'health', kind: 'wish', text: 'Move', cadence: { count: 3, per: 'week' }, at: AT };

describe('a goal', () => {
  it('from before any of this reads exactly as it did', () => {
    expect(toGoalRow('g', GOAL)).toEqual({
      id: 'g', area: 'health', kind: 'wish', text: 'Move', cadence: { count: 3, per: 'week' }, limit: null, window: null,
      counts: null, intentionYear: null, active: true, source: 'direction', sourceRef: null, at: AT,
    });
  });

  it('keeps each field that reads and drops only the one that does not', () => {
    const fields = {
      name: 'Mast', aliases: ['rigging'], importance: 'essential', days: [1, 3], measure: { unit: 'hours', atLeast: 1 },
      outcome: true, sources: { manual: true, pulse: 'direct' }, startDay: '2027-01-04',
    };
    expect(toGoalRow('g', { ...GOAL, ...fields })).toMatchObject(fields);
    const bad = { name: 7, aliases: 'x', importance: 'vital', days: [9], measure: { unit: '' }, outcome: 'yes', sources: { pulse: 'loud' }, startDay: 'soon' };
    for (const [key, value] of Object.entries(bad)) {
      const row = toGoalRow('g', { ...GOAL, ...fields, [key]: value });
      const { [key as keyof typeof fields]: dropped, ...rest } = fields;
      expect(dropped).toBeDefined();
      expect(row).toMatchObject(rest);
      expect(row).not.toHaveProperty(key);
    }
  });

  it('reads months, units and a bounded cap', () => {
    expect(toGoalRow('g', { ...GOAL, cadence: { count: 10, per: 'month', unit: 'hours' } })?.cadence).toEqual({ count: 10, per: 'month', unit: 'hours' });
    const limit = (cap: unknown) => toGoalRow('g', { ...GOAL, kind: 'limit', limit: { max: 2, per: 'week', cap } })?.limit;
    expect(limit(0.4)).toEqual({ max: 2, per: 'week', cap: 0.4 });
    for (const cap of [0.1, 2, '1']) expect(limit(cap)).toEqual({ max: 2, per: 'week' });
  });
});

describe('preferences', () => {
  it('hold a start of the week and weights only where they read', () => {
    expect(toDirectionPrefsRow('direction', {})).not.toHaveProperty('weekStart');
    expect(toDirectionPrefsRow('direction', { weekStart: 7, weights: { essential: 8 } })).toMatchObject({ weekStart: 7, weights: { essential: 8 } });
    expect(toDirectionPrefsRow('direction', { weekStart: 0 })).not.toHaveProperty('weekStart');
  });
});

describe('an observation', () => {
  const TAP = { goalId: 'g', day: '2027-01-12', state: 'done', source: 'manual', at: AT };

  it('reads under its own identity and no other', () => {
    expect(toObservationRow('m:g:2027-01-12', TAP)).toMatchObject({ goalId: 'g', state: 'done', withdrawn: false });
    expect(toObservationRow('m:g:2027-01-13', TAP)).toBeNull();
    const note = { ...TAP, source: 'pulse', sourceRef: 'pulse:n' };
    expect(toObservationRow('p:n:g:2027-01-12', note)).not.toBeNull();
    expect(toObservationRow('p:other:g:2027-01-12', note)).toBeNull();
  });

  it('is nothing without a goal, a real day, a state and a source', () => {
    for (const key of ['goalId', 'day', 'state', 'source']) expect(toObservationRow('m:g:2027-01-12', { ...TAP, [key]: 'x y' })).toBeNull();
    expect(toObservationRow('m:g:2027-01-12', { withdrawn: true })).toBeNull();
  });

  it('calls a figure of unknown standing an estimate, and drops one that is not a number', () => {
    const amount = (value: unknown) => toObservationRow('m:g:2027-01-12', { ...TAP, amount: value })?.amount;
    expect(amount({ value: 8, unit: 'hours' })).toMatchObject({ quality: 'estimated', total: false });
    expect(amount({ value: 'lots', unit: 'hours' })).toBeNull();
  });

  it('is never mistaken for the receipt of a note, nor the reverse', () => {
    const read = { sourceRef: 'pulse:n', revision: 'r1' };
    expect(toNoteReadRow('n:n', read)).not.toBeNull();
    expect(toObservationRow('n:n', read)).toBeNull();
    expect(toNoteReadRow('m:g:2027-01-12', TAP)).toBeNull();
  });
});
