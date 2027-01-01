/**
 * What is sent out about one note, and everything that is not.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import type { Goal } from '../direction/types';
import { MAX_NOTE_CHARS, WHOLE_MORNING } from './contract';
import { AT, goal, GOALS, MORNING_PARTS, note, profile, TODAY, ZONE } from './fixtures';
import { hearsNotes } from '../direction/habits';
import { askAbout, heardGoals, morningParts } from './request';
import { revisionOf } from './revision';

const ask = (goals: readonly Goal[] = GOALS, over = {}) => askAbout(note('swam to the point', over), profile(goals));

describe('the request', () => {
  it('is the note, when and where it was said, and what the owner calls things', () => {
    expect(ask([GOALS[0], GOALS[3]])?.request).toEqual({
      format: 'meridian.interpretation',
      version: 1,
      noteId: 'note-1',
      revision: revisionOf('swam to the point'),
      text: 'swam to the point',
      at: AT,
      zone: ZONE,
      day: TODAY,
      goals: [
        { id: 'swim', area: 'health', title: 'Swim', aliases: ['the harbour'], counted: 'target', unit: null },
        { id: 'sleep', area: 'health', title: 'Sleep', aliases: [], counted: 'target', unit: 'hours' },
      ],
      morning: [{ id: WHOLE_MORNING, label: 'the whole work morning' }, ...MORNING_PARTS],
    });
  });

  it('carries nothing else of the profile, whatever is in it', () => {
    const private_ = goal({
      id: 'rope',
      name: 'Splice rope',
      text: 'PRIVATE the reason for it',
      cadence: { count: 731, per: 'week', unit: 'days' },
      measure: { unit: 'fathoms', atLeast: 733 },
      importance: 'essential',
      intentionYear: 2027,
      counts: { activities: ['PRIVATE tag'], domains: ['PRIVATE domain'] },
      days: [2],
      startDay: '2026-07-31',
      provenance: { source: 'import', ref: 'PRIVATE ref', atMs: 1 },
    });
    const owner = profile([private_]);
    owner.preferences.labels.work = 'PRIVATE employer';
    owner.preferences.mappings.calendars = { 'PRIVATE calendar': ['work'] };
    owner.contexts = [
      { id: 'PRIVATE', label: 'PRIVATE context', startMs: 1, zone: ZONE, startDay: TODAY, areas: [], effect: 'ease', strength: 'soft', pinned: false, affirmedAtMs: 1, scope: 'device', provenance: { source: 'direction', atMs: 1 } },
    ];
    const sent = JSON.stringify(askAbout(note('spliced some rope'), owner)?.request);
    for (const word of ['PRIVATE', '731', '733', 'essential', 'intentionYear', '2026-07-31', 'pulse']) expect(sent).not.toContain(word);
    expect(JSON.parse(sent).goals).toEqual([
      { id: 'rope', area: 'health', title: 'Splice rope', aliases: [], counted: 'target', unit: 'fathoms' },
    ]);
  });

  it('leaves out a goal notes are told to leave alone, a sentence that is no habit, and one that is paused or over', () => {
    const ids = heardGoals(
      profile([
        ...GOALS,
        goal({ id: 'paused', cadence: { count: 1, per: 'week' }, active: false }),
        goal({ id: 'last-year', cadence: { count: 1, per: 'week' }, intentionYear: 2026 }),
        goal({ id: 'this-year', cadence: { count: 1, per: 'week' }, intentionYear: 2027 }),
      ]),
      TODAY
    ).map((one) => one.id);
    expect(ids).toEqual(['swim', 'walk', 'row', 'sleep', 'breakfast', 'sweets', 'supper', 'knots', 'sketch', 'this-year']);
  });

  /*
   * Who decides is the owner, by what they let notes do. Not how the goal is
   * counted: a habit with no number, no limit and no amount is the plainest
   * there is, and for a while it was the one that could not be spoken about.
   */
  it('goes by what the owner lets notes do for a goal, and never by how it is counted', () => {
    const heard = (over: Partial<Goal>) => hearsNotes(goal({ id: 'a', ...over }));
    const counts: Partial<Goal>[] = [
      {},
      { cadence: { count: 3, per: 'week' } },
      { measure: { unit: 'hours', atLeast: 7 } },
      { kind: 'limit', limit: { max: 2, per: 'week' } },
      { kind: 'limit' },
    ];
    for (const counted of counts) {
      expect(heard({ ...counted, sources: { manual: true, pulse: 'direct' } })).toBe(true);
      expect(heard({ ...counted, sources: { manual: false, pulse: 'ask' } })).toBe(true);
      expect(heard({ ...counted, sources: { manual: true, pulse: 'off' } })).toBe(false);
    }
  });

  it('takes nothing said about that as the contract has it, which is to ask, and leaves a bare sentence alone', () => {
    const [heard] = heardGoals(profile([goal({ id: 'a', cadence: { count: 3, per: 'week' } }), goal({ id: 'b' })]), TODAY);
    expect(heard).toMatchObject({ id: 'a', pulse: 'ask' });
    expect(hearsNotes(goal({ id: 'b' }))).toBe(false);
  });

  it('means by "today" the day the note was begun, where its owner is', () => {
    expect(ask(GOALS, { at: '2027-01-14T10:59:00.000Z' })?.request.day).toBe('2027-01-14');
    expect(ask(GOALS, { at: '2027-01-14T11:01:00.000Z' })?.request.day).toBe('2027-01-15');
  });

  it('is not made for a note with no readable time, or one longer than a note', () => {
    expect(ask(GOALS, { at: 'some time ago' })).toBeNull();
    expect(askAbout(note('a'.repeat(MAX_NOTE_CHARS)), profile())).not.toBeNull();
    expect(askAbout(note('a'.repeat(MAX_NOTE_CHARS + 1)), profile())).toBeNull();
  });
});

describe('how a goal is described', () => {
  const described = (over: Partial<Goal>) =>
    heardGoals(profile([goal({ id: 'a', sources: { manual: true, pulse: 'ask' }, ...over })]), TODAY)[0];

  it('by its short name, or by the owner’s sentence when it has none', () => {
    expect(described({ name: ' Swim ', text: 'In the harbour' }).title).toBe('Swim');
    expect(described({ name: '  ', text: ' In the harbour ' }).title).toBe('In the harbour');
  });

  it('as something to do, something to stay under, or plainly done or not', () => {
    expect(described({ cadence: { count: 3, per: 'week' } }).counted).toBe('target');
    expect(described({ measure: { unit: 'hours', atLeast: 7 } }).counted).toBe('target');
    expect(described({ kind: 'limit', limit: { max: 2, per: 'week' } }).counted).toBe('ceiling');
    expect(described({ kind: 'limit' }).counted).toBe('plain');
    expect(described({ outcome: true }).counted).toBe('plain');
    expect(described({}).counted).toBe('plain');
  });

  it('with a unit only when it is counted in an amount', () => {
    const unit = (over: Partial<Goal>) => heardGoals(profile([goal({ id: 'a', ...over })]), TODAY)[0].unit;
    expect(unit({ cadence: { count: 3, per: 'week', unit: 'days' } })).toBeNull();
    expect(unit({ cadence: { count: 3, per: 'week', unit: 'times' } })).toBeNull();
    expect(unit({ cadence: { count: 10, per: 'week', unit: 'hours' } })).toBe('hours');
    expect(unit({ kind: 'limit', limit: { max: 14, per: 'week', unit: 'cups' } })).toBe('cups');
    expect(unit({ cadence: { count: 5, per: 'week', unit: 'days' }, measure: { unit: 'g', atLeast: 100 } })).toBe('g');
  });

  it('with no morning when the owner keeps none, or has put it away', () => {
    const owner = profile();
    expect(morningParts(owner)).toHaveLength(4);
    if (owner.preferences.workMorning !== null) owner.preferences.workMorning.enabled = false;
    expect(morningParts(owner)).toEqual([]);
    owner.preferences.workMorning = null;
    expect(morningParts(owner)).toEqual([]);
  });
});
