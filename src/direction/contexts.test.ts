/**
 * Which influences are in force, and which speaks first.
 *
 * Two promises are easy to break here without anything looking wrong. A dated
 * context must run to its last included day however old it is, and an
 * open-ended one must let go by itself — a wish from three weeks ago that is
 * still steering the sky is exactly the stale season this design refused.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { context, preferences, profile, sgt, shuffled } from './fixtures';
import { activeContexts, compareInfluence } from './contexts';
import type { Context } from './types';

const inForce = (contexts: Context[], now: string, overrides = {}) =>
  activeContexts(profile({ contexts, preferences: preferences(overrides) }), sgt(now)).map(active => active.context.id);

describe('dates', () => {
  const ending = context('Winter break', '2026-12-31', '2027-01-04');

  it('include the first and the last day whole, and nothing after', () => {
    expect(inForce([ending], '2026-12-30 23:59')).toEqual([]);
    expect(inForce([ending], '2026-12-31 00:00')).toEqual(['winter-break']);
    expect(inForce([ending], '2027-01-04 23:59')).toEqual(['winter-break']);
    expect(inForce([ending], '2027-01-05 00:00')).toEqual([]);
  });

  it('are never cut short by how long ago it was affirmed', () => {
    const long = context('Field season', '2027-01-01', '2027-03-31', { affirmedAtMs: sgt('2026-10-01 09:00') });
    expect(inForce([long], '2027-03-31 12:00')).toEqual(['field-season']);
  });

  it('stop mattering the moment the owner ends it, and matter again when they take that back', () => {
    const ended = { ...ending, endedAtMs: sgt('2027-01-02 10:00') };
    expect(inForce([ended], '2027-01-02 10:01')).toEqual([]);
    // Ended on a phone whose clock runs fast: it is still ended here.
    expect(inForce([ended], '2027-01-02 09:55')).toEqual([]);
    expect(inForce([{ ...ended, endedAtMs: undefined }], '2027-01-02 10:01')).toEqual(['winter-break']);
  });
});

describe('an open-ended wish', () => {
  const gentle = context('Go gently', '2027-01-01', null, { effect: 'ease' });

  it('has its whole influence through seven local days after it was affirmed, and none after', () => {
    expect(inForce([gentle], '2027-01-08 23:59')).toEqual(['go-gently']);
    expect(inForce([gentle], '2027-01-09 00:00')).toEqual([]);
  });

  it('starts again from the last explicit affirmation', () => {
    const affirmed = { ...gentle, affirmedAtMs: sgt('2027-01-07 21:00') };
    expect(inForce([affirmed], '2027-01-14 12:00')).toEqual(['go-gently']);
    expect(inForce([affirmed], '2027-01-15 00:00')).toEqual([]);
  });

  it('counts from its start when it was recorded ahead of time', () => {
    const ahead = context('Quiet month', '2027-01-20', null, { affirmedAtMs: sgt('2027-01-02 09:00') });
    expect(inForce([ahead], '2027-01-19 12:00')).toEqual([]);
    expect(inForce([ahead], '2027-01-27 12:00')).toEqual(['quiet-month']);
    expect(inForce([ahead], '2027-01-28 00:00')).toEqual([]);
  });

  it('fades on the horizon the owner chose', () => {
    expect(inForce([gentle], '2027-01-03 12:00', { openContextFadeDays: 2 })).toEqual(['go-gently']);
    expect(inForce([gentle], '2027-01-04 00:00', { openContextFadeDays: 2 })).toEqual([]);
    expect(inForce([gentle], '2027-01-01 12:00', { openContextFadeDays: 0 })).toEqual(['go-gently']);
    expect(inForce([gentle], '2027-01-08 12:00', { openContextFadeDays: Number.NaN })).toEqual(['go-gently']);
  });

  it('does not fade when it was recorded as a commitment', () => {
    const fixed = { ...gentle, strength: 'commitment' as const };
    expect(inForce([fixed], '2027-06-01 12:00')).toEqual(['go-gently']);
  });
});

describe('a part of the day', () => {
  const study = context('Evening study', '2027-01-01', '2027-02-28', {
    effect: 'emphasise',
    areas: ['self'],
    window: { startMin: 19 * 60 + 30, endMin: 21 * 60, days: [1, 2, 3, 4] },
  });

  it('is the only part it touches', () => {
    expect(inForce([study], '2027-01-04 19:29')).toEqual([]);
    expect(inForce([study], '2027-01-04 19:30')).toEqual(['evening-study']);
    expect(inForce([study], '2027-01-04 21:00')).toEqual([]);
    expect(inForce([study], '2027-01-08 20:00')).toEqual([]);
  });

  it('is read on the clock where the owner is now', () => {
    // 20:00 in Singapore is noon in London: not evening there.
    expect(inForce([study], '2027-01-04 20:00', { timeZone: 'Europe/London' })).toEqual([]);
    expect(inForce([study], '2027-01-05 03:45', { timeZone: 'Europe/London' })).toEqual(['evening-study']);
  });
});

describe('strongest first', () => {
  const base = context('Base', '2027-01-01', '2027-01-31', { areas: ['health', 'self'] });

  it.each<[string, Partial<Context>]>([
    ['a commitment over a wish', { strength: 'commitment' }],
    ['the one the owner pinned', { pinned: true }],
    ['the narrower part of the day', { window: { startMin: 0, endMin: 1439 } }],
    ['the fewer areas', { areas: ['self'] }],
    ['the one affirmed last', { affirmedAtMs: base.affirmedAtMs + 1 }],
    ['the lower id, when nothing else tells them apart', { id: 'aaa' }],
  ])('%s', (_, stronger) => {
    const other = { ...base, id: 'other', ...stronger };
    expect(compareInfluence(other, base)).toBeLessThan(0);
    expect(compareInfluence(base, other)).toBeGreaterThan(0);
  });

  it('weighs a pin above a narrower window, and a narrower window above fewer areas', () => {
    const pinned = { ...base, id: 'pinned', pinned: true };
    const narrow = { ...base, id: 'narrow', window: { startMin: 480, endMin: 1200 } };
    const focused = { ...base, id: 'focused', areas: ['self' as const], affirmedAtMs: sgt('2027-01-10 09:00') };
    const all = [base, focused, narrow, pinned];
    for (let seed = 1; seed <= 10; seed += 1) {
      expect(inForce(shuffled(all, seed), '2027-01-12 14:15')).toEqual(['pinned', 'narrow', 'focused', 'base']);
    }
  });
});

describe('what it says about each', () => {
  const describeAt = (item: Context, now: string) =>
    activeContexts(profile({ contexts: [item] }), sgt(now)).map(({ ref, areas, why }) => ({ ref, areas, why }));

  it('spells out the areas and why it is in force', () => {
    expect(describeAt(context('Winter break', '2026-12-31', '2027-01-04'), '2027-01-01 08:15')).toEqual([
      { ref: 'context:winter-break', areas: ['health', 'work', 'family', 'build', 'self'], why: 'through Monday, 4 January' },
    ]);
    expect(
      describeAt(context('Go gently', '2027-01-01', null, { areas: ['self', 'health'], window: { startMin: 480, endMin: 600 } }), '2027-01-01 08:15')
    ).toEqual([
      { ref: 'context:go-gently', areas: ['health', 'self'], why: '08:00 to 10:00 · no end date, fades after Friday, 8 January' },
    ]);
  });
});
