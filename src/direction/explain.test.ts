/**
 * "Why now?" — the sentence has to be true of what is on the screen.
 *
 * A reason that is slightly wrong is worse than none: it is the one place the
 * owner looks to decide whether to trust the rest. So each kind of direction is
 * pinned to the sentence that explains it, how firm its ground is said to be,
 * and the records it opens.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import {
  calendar,
  commitment,
  completed,
  context,
  event,
  goal,
  input,
  noCalendar,
  preferences,
  profile,
  report,
  sgt,
  signOffAfternoon,
  winterBreakMorning,
} from './fixtures';
import { explain, project } from './index';
import type { Commitment, ProjectionInput } from './types';

const why = (moment: ProjectionInput) => explain(moment, project(moment));
const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
const at = (overrides: Partial<ProjectionInput>, now = '2027-01-12 14:15') =>
  why(input(now, { calendar: calendar([gym]), ...overrides }));

describe('a commitment', () => {
  it('is explained by what was recorded about it, and opens it and the anchor it was measured against', () => {
    expect(why(signOffAfternoon())).toEqual({
      reason: 'It is due by 17:00, and its 20 minutes fit before Gym at 16:00.',
      confidence: 'verified',
      refs: [
        { ref: 'tower:project-sign-off', label: 'Project sign-off', day: '2027-01-12', kind: 'commitment' },
        { ref: 'cal:gym', label: 'Gym', day: '2027-01-12', kind: 'anchor' },
      ],
      influences: [],
    });
  });

  const said = (overrides: Partial<Commitment>, now?: string) =>
    at({ commitments: [commitment('Field report', overrides)] }, now).reason;

  it('says only what is known', () => {
    expect(said({ dueMs: sgt('2027-01-12 17:00') })).toBe('It is due by 17:00.');
    expect(said({ dueDay: '2027-01-12' })).toBe('It is due today, with no time recorded.');
    expect(said({ pinned: true })).toBe('You pinned it.');
    expect(said({ pinned: true, dueMs: sgt('2027-01-13 09:00') })).toBe('You pinned it, and it is due by 09:00 tomorrow.');
    expect(said({ dueMs: sgt('2027-01-12 09:00') })).toBe('It was due at 09:00 and is still open.');
    expect(said({ dueMs: sgt('2027-01-11 09:00') })).toBe('It was due yesterday and is still open.');
    expect(said({ dueMs: sgt('2027-01-08 09:00') })).toBe('It was due on 8 January and is still open.');
    expect(said({ dueMs: sgt('2027-01-12 18:00'), isEvent: true })).toBe('It is at 18:00.');
    expect(said({ dueDay: '2027-01-12', isEvent: true })).toBe('It is today.');
  });

  it('states the trade-off as arithmetic', () => {
    const due = (time: string, estimateMin: number, now?: string) =>
      said({ dueMs: sgt(`2027-01-12 ${time}`), estimateMin }, now);
    expect(due('17:00', 120)).toBe('It is due by 17:00, and its 2 hours will not fit before Gym.');
    expect(due('22:00', 120)).toBe('It is due by 22:00, and its 2 hours fit after Gym, not before.');
    expect(due('15:00', 60)).toBe('It is due by 15:00, and its 1 hour would run past that.');
    expect(due('17:30', 20, '2027-01-12 16:10')).toBe('It is due by 17:30, and its 20 minutes fit after Gym.');
    expect(due('17:10', 20, '2027-01-12 16:10')).toBe('It is due by 17:10, and its 20 minutes will not fit after Gym.');
    expect(due('21:00', 20, '2027-01-12 18:00')).toBe('It is due by 21:00, and its 20 minutes fit before then.');
  });

  it('does not vouch for time a calendar cannot, and says why', () => {
    const report20 = commitment('Field report', { dueMs: sgt('2027-01-12 17:00'), estimateMin: 20 });
    expect(at({ commitments: [report20], calendar: noCalendar() })).toMatchObject({
      reason: 'It is due by 17:00.',
      calendarNote: 'calendar not connected',
    });
  });
});

describe('a conflict', () => {
  const due = (title: string, overrides: Partial<Commitment> = {}) =>
    commitment(title, { dueMs: sgt('2027-01-12 17:00'), estimateMin: 90, ...overrides });

  it('is the sum and the room there is for it', () => {
    const { reason, confidence, refs } = at({ commitments: [due('Field report'), due('Grant letter')] });
    expect(reason).toBe('Together they need 3 hours, with 1 hour 45 minutes left before 17:00.');
    expect(confidence).toBe('verified');
    expect(refs.map(ref => ref.label)).toEqual(['Field report', 'Grant letter']);
  });

  it('calls the room a ceiling when no calendar can say otherwise', () => {
    const commitments = [due('Field report'), due('Grant letter')];
    expect(at({ commitments, calendar: noCalendar() }).reason).toBe(
      'Together they need 3 hours, with at most 2 hours 45 minutes left before 17:00.'
    );
  });

  it('with a fixed time names the due and the fixed time', () => {
    const school = context('School run', '2027-01-12', '2027-01-12', { strength: 'commitment', areas: ['family'] });
    const clinic = context('Clinic visit', '2027-01-12', '2027-01-12', { strength: 'commitment', areas: ['health'] });
    const fixed = at({ profile: profile({ contexts: [school] }), commitments: [due('Field report')] });
    expect(fixed.reason).toBe('One is due by 17:00, and this time is fixed for the other.');
    expect(fixed.refs.map(ref => ref.kind)).toEqual(['commitment', 'context']);
    expect(at({ profile: profile({ contexts: [school, clinic] }) }).reason).toBe('You fixed this time for both.');
  });
});

describe('a heading', () => {
  it('from a context says the owner set it, through when, and where it can be changed', () => {
    expect(why(winterBreakMorning())).toEqual({
      reason: 'You set this time aside through Monday, 4 January.',
      confidence: 'broad',
      refs: [{ ref: 'context:winter-break', label: 'Winter break', day: '2026-12-31', kind: 'context' }],
      influences: [{ contextId: 'winter-break', label: 'Winter break', through: 'Monday, 4 January', source: 'direction' }],
    });
  });

  it('from hours of its own says which', () => {
    const study = context('Evening study', '2027-01-01', '2027-02-26', {
      effect: 'emphasise',
      window: { startMin: 1200, endMin: 1290 },
      provenance: { source: 'pulse', atMs: sgt('2026-12-30 09:00') },
    });
    const { reason, influences } = at({ profile: profile({ contexts: [study] }) }, '2027-01-12 20:15');
    expect(reason).toBe('You asked to lean this way from 20:00 to 21:30, through Friday, 26 February.');
    expect(influences[0].source).toBe('pulse');
  });

  it('with no end says when it lets go', () => {
    const open = context('Quiet week', '2027-01-10', null);
    expect(at({ profile: profile({ contexts: [open] }) })).toMatchObject({
      reason: 'You set this time aside, with no end date; it fades after Sunday, 17 January.',
      influences: [{ contextId: 'quiet-week', label: 'Quiet week', source: 'direction' }],
    });
    const fixed = { ...open, strength: 'commitment' as const };
    expect(at({ profile: profile({ contexts: [fixed] }) }).reason).toBe('You set this time aside, until you end it.');
  });

  it('lists every influence in force, strongest first, and none that is not', () => {
    const contexts = [
      context('Winter break', '2026-12-31', '2027-01-04'),
      context('Field season', '2027-01-01', '2027-01-31', { effect: 'emphasise', areas: ['build'] }),
      context('Recovery', '2027-01-10', '2027-01-20', { effect: 'ease', areas: ['work', 'health'] }),
    ];
    expect(at({ profile: profile({ contexts }) }).influences.map(item => item.label)).toEqual(['Field season', 'Recovery']);
  });

  it('from the work morning says how long it runs and what is already covered', () => {
    const workMorning = {
      enabled: true,
      window: { startMin: 480, endMin: 840 },
      parts: [
        { id: 'a', label: 'Replies' },
        { id: 'b', label: 'Team direction' },
      ],
    };
    const lens = profile({ preferences: preferences({ workMorning }) });
    expect(at({ profile: lens }, '2027-01-12 09:00')).toMatchObject({
      reason: 'Your work morning runs until 14:00.',
      confidence: 'broad',
      refs: [],
    });
    const mark = report('m', '2027-01-12 08:30', ['work'], { morningPart: 'a' });
    expect(at({ profile: lens, evidence: [mark] }, '2027-01-12 09:00')).toMatchObject({
      reason: 'Your work morning runs until 14:00, with Replies already covered.',
      confidence: 'reported',
      refs: [{ ref: 'report:m', label: 'Replies covered', day: '2027-01-12', kind: 'reported' }],
    });
  });

  it('from a goal says whose words it is and what room there is, and counts nothing', () => {
    const goals = [goal('Read something', 'self', { cadence: { count: 5, per: 'week' } })];
    expect(at({ profile: profile({ goals }) })).toEqual({
      reason: 'You named this for Self, and nothing is on the calendar before Gym at 16:00.',
      confidence: 'broad',
      refs: [
        { ref: 'goal:read-something', label: 'Read something', day: '2026-12-20', kind: 'goal' },
        { ref: 'cal:gym', label: 'Gym', day: '2027-01-12', kind: 'anchor' },
      ],
      influences: [],
    });
  });

  it('from a goal on an empty day leaves the calendar to its own note', () => {
    const goals = [goal('Read something', 'self', { cadence: { count: 5, per: 'week' } })];
    expect(at({ profile: profile({ goals }), calendar: calendar() })).toMatchObject({
      reason: 'You named this for Self.',
      calendarNote: 'nothing on the calendar today',
    });
  });

  it('from something under way says it is the calendar speaking', () => {
    expect(at({}, '2027-01-12 16:20')).toMatchObject({ reason: 'It is on the calendar until 17:00.', confidence: 'verified' });
  });
});

describe('openness', () => {
  it('rests on nothing being due and the calendar being clear', () => {
    expect(at({})).toMatchObject({
      reason: 'Nothing is due, and nothing is on the calendar before Gym at 16:00.',
      confidence: 'verified',
    });
    expect(at({}, '2027-01-12 21:00').reason).toBe('Nothing is due, and nothing else is on the calendar today.');
    expect(at({ calendar: calendar() })).toMatchObject({
      reason: 'Nothing is due.',
      calendarNote: 'nothing on the calendar today',
    });
  });

  it('does not say nothing is due beside a light that says something is', () => {
    const commitments = [commitment('Seed list', { areas: ['build'], dueDay: '2027-01-08' })];
    expect(at({ commitments }).reason).toBe('Nothing is on the calendar before Gym at 16:00.');
    expect(at({ commitments, calendar: calendar() }).reason).toBe('Nothing is fixed for this time.');
  });

  it('is only as firm as the report that released the morning', () => {
    const workMorning = { enabled: true, window: { startMin: 480, endMin: 840 }, parts: [{ id: 'a', label: 'Replies' }] };
    const evidence = [report('m', '2027-01-12 09:00', ['work'], { morningPart: 'all' })];
    const { confidence, refs } = at({ profile: profile({ preferences: preferences({ workMorning }) }), evidence }, '2027-01-12 09:30');
    expect(confidence).toBe('reported');
    expect(refs.map(ref => ref.label)).toEqual(['Gym', 'Work morning covered']);
    // By the afternoon the morning is over either way, and has nothing to do with it.
    const later = at({ profile: profile({ preferences: preferences({ workMorning }) }), evidence }, '2027-01-12 15:00');
    expect(later).toMatchObject({ confidence: 'verified', refs: [{ label: 'Gym' }] });
  });
});

describe('not knowing', () => {
  it('is said plainly, with what the calendar cannot say', () => {
    expect(at({ calendar: noCalendar() })).toEqual({
      reason: 'Nothing is recorded for this moment.',
      confidence: 'none',
      refs: [],
      influences: [],
      calendarNote: 'calendar not connected',
    });
  });

  it('does not say nothing is recorded directly above a context that is in force', () => {
    // A context that only leans steers nothing without a calendar to rest on,
    // so the direction is still unknown. It is in force all the same.
    const leaning = context('Quiet fortnight', '2027-01-10', '2027-01-20', { effect: 'ease', areas: ['self'] });
    const said = at({ calendar: noCalendar(), profile: profile({ contexts: [leaning] }) });
    expect(said.confidence).toBe('none');
    expect(said.influences.map(influence => influence.label)).toEqual(['Quiet fortnight']);
    expect(said.reason).toBe('Quiet fortnight is in force, and nothing else is recorded for this moment.');
  });

  it('names an entry that takes the whole day', () => {
    const trip = event('Island trip', '2027-01-11 18:00', '2027-01-14 12:00');
    expect(at({ calendar: calendar([trip]) }).reason).toBe('Island trip is on the calendar all day.');
  });
});

describe('what it is handed', () => {
  it('is the projection on the screen, even after the source has changed underneath', () => {
    const before = signOffAfternoon();
    const shown = project(before);
    const { item, command } = completed(before.commitments[0], '2027-01-12 14:15');
    const later = explain({ ...before, commitments: [item], lastCommand: command }, shown);
    expect(later.refs[0]).toMatchObject({ ref: 'tower:project-sign-off', kind: 'confirmed' });
    expect(later.confidence).toBe('verified');
  });
});
