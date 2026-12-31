/**
 * Records becoming occurrences.
 *
 * What is pinned here is what would silently inflate a week: one gym session
 * told three ways, a corrected lunch counted beside the lunch it corrects, a
 * plan that turned into attendance because its time went by. Each still
 * renders a perfectly plausible light.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { commitment, fact, sgt, shuffled } from './fixtures';
import { completions, normaliseCommitments, normaliseEvidence } from './normalise';
import type { Evidence } from './types';

const NOW = sgt('2027-01-12 14:15');
const SINCE = sgt('2026-12-16 00:00');
const facts = (evidence: Evidence[]) => normaliseEvidence(evidence, NOW, SINCE).facts;
const reports = (evidence: Evidence[]) => normaliseEvidence(evidence, NOW, SINCE).reports;

const gym: Evidence = {
  ref: 'cal:gym',
  areas: ['health'],
  observedAt: sgt('2027-01-11 16:00'),
  kind: 'planned',
  label: 'Gym',
};

describe('one occurrence', () => {
  it('is counted once however many records describe it, and the strongest speaks', () => {
    const note = fact('a', '2027-01-11 17:10', ['health'], { sameAs: 'cal:gym', label: 'done at the gym' });
    const tick: Evidence = { ...note, ref: 'habit:strength:2027-01-11', kind: 'confirmed', label: 'Strength' };
    const [only, ...rest] = facts([gym, note, tick]);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ ref: 'habit:strength:2027-01-11', kind: 'confirmed', areas: ['health'] });
  });

  it('keeps what each record knew: the areas, the tags, one measure', () => {
    const note = fact('a', '2027-01-11 17:10', [], {
      sameAs: 'cal:gym',
      tags: { activity: 'gym' },
      measure: { unit: 'minutes', value: 50, quality: 'estimated' },
    });
    const tick: Evidence = {
      ref: 'habit:strength:2027-01-11',
      areas: ['self'],
      observedAt: sgt('2027-01-11 18:00'),
      kind: 'confirmed',
      sameAs: 'cal:gym',
      tags: { habit: 'strength' },
    };
    const [only] = facts([gym, note, tick]);
    expect(only.areas).toEqual(['health', 'self']);
    expect(only.tags).toEqual([{ habit: 'strength' }, { activity: 'gym' }]);
    expect(only.measure).toEqual({ unit: 'minutes', value: 50, quality: 'estimated' });
  });

  it('is linked by ref and never by what two labels say', () => {
    const a = fact('a', '2027-01-11 17:10', ['health'], { label: 'Gym' });
    const b = fact('b', '2027-01-11 17:10', ['health'], { label: 'Gym' });
    expect(facts([a, b])).toHaveLength(2);
  });

  it('takes the first word on a repeated ref from the stronger record, not from the list order', () => {
    const planned = fact('a', '2027-01-11 17:10', ['health'], { kind: 'planned' });
    const reported = fact('a', '2027-01-11 17:10', ['health']);
    expect(facts([planned, reported])).toEqual(facts([reported, planned]));
    expect(facts([planned, reported])[0].kind).toBe('reported');
  });
});

describe('a plan', () => {
  it('stays a plan after its time has gone by', () => {
    expect(facts([gym])[0].kind).toBe('planned');
  });

  it('carries no measure across to the note that confirmed it', () => {
    const planned: Evidence = { ...gym, measure: { unit: 'minutes', value: 60, quality: 'stated' } };
    const note = fact('a', '2027-01-11 17:10', ['health'], { sameAs: 'cal:gym' });
    expect(facts([planned, note])[0]).toMatchObject({ kind: 'reported', measure: undefined });
  });

  it('is what a note about later today is, whatever it was filed as', () => {
    const later = fact('a', '2027-01-12 18:00', ['health']);
    expect(facts([later])[0].kind).toBe('planned');
    // A few minutes is two clocks disagreeing, and a tick is an explicit act.
    expect(facts([fact('b', '2027-01-12 14:20', ['health'])])[0].kind).toBe('reported');
    expect(facts([fact('c', '2027-01-12 18:00', ['health'], { kind: 'confirmed' })])[0].kind).toBe('confirmed');
  });
});

describe('a correction', () => {
  const lunch = fact('lunch', '2027-01-11 12:30', ['health'], {
    measure: { unit: 'kcal', value: 900, quality: 'estimated' },
  });
  const corrected = fact('lunch-2', '2027-01-11 12:30', ['health'], {
    kind: 'corrected',
    supersedes: 'pulse:lunch',
    measure: { unit: 'kcal', value: 640, quality: 'stated' },
  });

  it('replaces the figure it corrects', () => {
    const [only, ...rest] = facts([lunch, corrected]);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ ref: 'pulse:lunch-2', measure: { value: 640, quality: 'stated' }, looseCorrection: false });
  });

  it('of a correction leaves only the last word', () => {
    const again = fact('lunch-3', '2027-01-11 12:30', ['health'], { kind: 'corrected', supersedes: 'pulse:lunch-2' });
    expect(facts([lunch, corrected, again]).map(item => item.ref)).toEqual(['pulse:lunch-3']);
  });

  it('of a note that claimed an event is still about that event', () => {
    const note = fact('a', '2027-01-11 17:10', ['health'], { sameAs: 'cal:gym' });
    const fix = fact('b', '2027-01-11 17:10', ['family'], { kind: 'corrected', supersedes: 'pulse:a' });
    const [only, ...rest] = facts([gym, note, fix]);
    expect(rest).toEqual([]);
    // It says what the areas are, so the calendar's guess does not come back in.
    expect(only).toMatchObject({ ref: 'pulse:b', areas: ['family'] });
  });

  it('stands on its own when what it replaces is not here', () => {
    expect(facts([corrected])).toHaveLength(1);
    expect(facts([{ ...corrected, supersedes: undefined }])[0].looseCorrection).toBe(true);
  });

  it('replaces a note from this week even when it is dated before the view begins', () => {
    const moved = { ...corrected, observedAt: sgt('2026-11-02 12:30') };
    expect(facts([lunch, moved]).map(item => item.ref)).toEqual(['pulse:lunch-2']);
  });

  it('keeps one of two records that replace each other, rather than losing both', () => {
    const a = fact('a', '2027-01-11 12:30', ['health'], { supersedes: 'pulse:b' });
    const b = fact('b', '2027-01-11 12:40', ['health'], { supersedes: 'pulse:a' });
    expect(facts([a, b]).map(item => item.ref)).toEqual(['pulse:b']);
    expect(facts([b, a]).map(item => item.ref)).toEqual(['pulse:b']);
  });
});

describe('a report', () => {
  it('is kept whole even when the note it was said in is the same occurrence', () => {
    const note = fact('a', '2027-01-12 09:00', ['work']);
    const mark = fact('m', '2027-01-12 09:00', ['work'], { ref: 'report:m', sameAs: 'pulse:a', morningPart: 'all' });
    expect(facts([note, mark])).toHaveLength(1);
    expect(reports([note, mark])).toMatchObject([{ ref: 'report:m', morningPart: 'all' }]);
  });

  it('of how an area is going is not a thing done in it', () => {
    const strain = fact('s', '2027-01-12 09:00', ['work'], { stance: 'strain' });
    const walk = fact('w', '2027-01-12 09:00', ['health']);
    expect(facts([strain])[0].activity).toBe(false);
    expect(facts([walk])[0].activity).toBe(true);
  });
});

describe('what is left out', () => {
  it('is a record with no readable instant, and one older than the view', () => {
    expect(facts([fact('a', 'not a time', ['health'])])).toEqual([]);
    expect(facts([fact('b', '2026-11-02 12:30', ['health'])])).toEqual([]);
  });
});

describe('order', () => {
  it('of the input never shows', () => {
    const evidence = [
      gym,
      fact('a', '2027-01-11 17:10', ['health'], { sameAs: 'cal:gym' }),
      fact('b', '2027-01-11 17:10', ['family'], { sameAs: 'cal:gym' }),
      fact('c', '2027-01-10 08:00', ['self'], { supersedes: 'pulse:d' }),
      fact('d', '2027-01-10 08:00', ['self']),
    ];
    const refs = (items: Evidence[]) => facts(items).map(item => `${item.ref} ${item.areas.join('+')}`).sort();
    for (let seed = 1; seed <= 20; seed += 1) expect(refs(shuffled(evidence, seed))).toEqual(refs(evidence));
  });
});

describe('commitments', () => {
  it('come once each: pinned, then the earliest deadline, then the ref', () => {
    const items = [
      commitment('Undated'),
      commitment('Day only', { dueDay: '2027-01-12' }),
      commitment('Evening', { dueMs: sgt('2027-01-12 21:00') }),
      commitment('Late pin', { pinned: true, dueMs: sgt('2027-01-20 09:00') }),
      commitment('Morning', { dueMs: sgt('2027-01-12 09:00') }),
      commitment('Morning', { dueMs: sgt('2027-01-12 09:00') }),
      commitment('Another undated'),
    ];
    const titles = normaliseCommitments(items, 'Asia/Singapore').map(item => item.title);
    expect(titles).toEqual(['Late pin', 'Morning', 'Evening', 'Day only', 'Another undated', 'Undated']);
  });

  it('lose a due time or an estimate that is not a number, and never gain one', () => {
    const [item] = normaliseCommitments([commitment('Odd', { dueMs: Number.NaN, estimateMin: 0 })], 'Asia/Singapore');
    expect(item.dueMs).toBeUndefined();
    expect(item.estimateMin).toBeUndefined();
  });

  it('prove something only once they are done', () => {
    const open = commitment('Open', { areas: ['build'] });
    const done = commitment('Done', { areas: ['build'], status: 'done', doneAtMs: NOW });
    const undated = commitment('Undated', { areas: ['build'], status: 'done' });
    expect(completions([open, done, undated])).toEqual([
      { ref: 'tower:done', areas: ['build'], observedAt: NOW, kind: 'confirmed', label: 'Done' },
    ]);
  });
});
