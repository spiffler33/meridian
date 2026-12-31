/**
 * The required regression scenarios, row by row (ACCEPTANCE.md).
 *
 * Each block is one row of the table and asserts what the owner would see: the
 * headline, the line under it, the lights. The rows this logic owns are
 * Returning, Day change, Work, Context, Scope, Evidence, Consent and Calendar.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import {
  SINGAPORE,
  calendar,
  commitment,
  completed,
  context,
  daysBefore,
  event,
  fact,
  goal,
  input,
  noCalendar,
  preferences,
  profile,
  report,
  sgt,
} from './fixtures';
import { endOfThroughDay, explain, lightDetail, presentNow, project } from './index';
import { AREAS } from './types';
import type { CalendarInput, Context, Evidence, ProjectionInput } from './types';

function see(moment: ProjectionInput) {
  const projection = project(moment);
  const view = presentNow(moment, projection);
  return {
    projection,
    view,
    kind: projection.direction.kind,
    sky: view.caption === null ? view.headline : `${view.headline} | ${view.caption}`,
    pill: view.pill.time === null ? view.pill.text : `${view.pill.time} ${view.pill.text}`,
    states: Object.fromEntries(AREAS.map(area => [area, projection.lights[area].state])),
  };
}

const QUIET = { health: 'unknown', work: 'unknown', family: 'unknown', build: 'unknown', self: 'unknown' };

const workMorning = {
  enabled: true,
  window: { startMin: 8 * 60, endMin: 14 * 60, days: [1, 2, 3, 4, 5] },
  parts: [
    { id: 'replies', label: 'Replies' },
    { id: 'team', label: 'Team direction' },
    { id: 'piece', label: 'One piece of work' },
  ],
};
const working = profile({ preferences: preferences({ workMorning }) });

// ============================================================================

describe('Returning', () => {
  // A full, ordinary profile, and a week of ordinary notes up to Friday the 8th.
  const settled = profile({
    preferences: preferences({ workMorning }),
    goals: [
      goal('Move on most days', 'health', { kind: 'commitment', cadence: { count: 4, per: 'week' } }),
      goal('Read something', 'self', { cadence: { count: 1, per: 'day' } }),
      goal('At most two late calls', 'work', { kind: 'limit', limit: { max: 2, per: 'week' } }),
    ],
  });
  const week = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'];
  const evidence = week.flatMap(day => [
    fact(`walk-${day}`, `${day} 07:00`, ['health'], { kind: 'confirmed' }),
    fact(`page-${day}`, `${day} 21:00`, ['self']),
  ]);
  const returning = (now: string, extra: Partial<ProjectionInput> = {}) =>
    input(now, { profile: settled, evidence, calendar: calendar(), ...extra });

  it('after two days away asks for nothing about them', () => {
    // Sunday evening: nothing since Friday night.
    const { sky, kind, projection, states } = see(returning('2027-01-10 20:30'));
    expect(kind).toBe('intention');
    expect(sky).toBe('Read something');
    expect(Object.values(states)).not.toContain('attention');
    expect(projection.undo).toBeNull();
  });

  it('after ten days away is the same quiet frame, with the earlier days still there', () => {
    const now = returning('2027-01-18 20:30');
    const { states, view } = see(now);
    expect(states).toEqual(QUIET);
    expect(view.choices).toEqual([]);

    const detail = lightDetail(now, 'health');
    expect(detail.account).toBe('Nothing noted this week.');
    expect(detail.week.every(cell => cell.state === 'none')).toBe(true);
    expect(detail.month.filter(cell => cell.state === 'some').map(cell => cell.day)).toEqual(week);
    expect(detail.comparison).toBeNull();
  });

  it('is met the same way after two days and after ten', () => {
    const plain = profile({ preferences: preferences({ workMorning }) });
    const at = (now: string) => {
      const { view, states, projection } = see(returning(now, { profile: plain, evidence: [] }));
      return { ...view, dateLabel: null, states, undo: projection.undo };
    };
    expect(at('2027-01-10 20:30')).toEqual(at('2027-01-18 20:30'));
    expect(at('2027-01-18 20:30')).toMatchObject({ headline: 'Open', caption: null, action: null, states: QUIET });
  });

  it('offers a goal in the owner’s words, with no count and no word about the gap', () => {
    const { sky, projection } = see(returning('2027-01-18 20:30'));
    expect(sky).toBe('Move on most days');
    expect(explain(returning('2027-01-18 20:30'), projection).reason).toBe('You named this for Health.');
  });

  it('counts a single note today at once, and says nothing about the gap', () => {
    const note = fact('back', '2027-01-18 20:15', ['self']);
    const now = returning('2027-01-18 20:30', { evidence: [...evidence, note] });
    expect(see(now).projection.lights.self).toEqual({ state: 'enough', refs: ['pulse:back'] });
    expect(lightDetail(now, 'self').account).toBe('Noted once this week.');
  });

  it('keeps an obligation that was real, said plainly', () => {
    const lease = commitment('Greenhouse lease', { areas: ['build'], dueMs: sgt('2027-01-13 12:00') });
    const { sky, states } = see(returning('2027-01-18 20:30', { commitments: [lease] }));
    expect(sky).toBe('Greenhouse lease | Was due on 13 January');
    expect(states).toEqual({ ...QUIET, build: 'attention' });
  });

  it('does not bring dates that slipped by back as a pile', () => {
    const items = ['Seed list', 'Paint order', 'Map scan'].map((title, index) =>
      commitment(title, { areas: ['build'], dueDay: `2027-01-1${index}` })
    );
    const { kind, sky, states } = see(returning('2027-01-18 20:30', { commitments: items }));
    expect(kind).toBe('intention');
    expect(sky).toBe('Move on most days');
    expect(states.build).toBe('attention');
  });
});

// ============================================================================

describe('Day change', () => {
  const morningDone = report('m', '2026-12-31 11:00', ['work'], { morningPart: 'all' });

  it('is a new day and a new year two minutes later, with nothing carried over', () => {
    const before = see(input('2026-12-31 23:59', { profile: working, evidence: [morningDone] }));
    const after = see(input('2027-01-01 00:01', { profile: working, evidence: [morningDone] }));
    expect(before.view.dateLabel).toBe('Thursday, 31 December');
    expect(after.view.dateLabel).toBe('Friday, 1 January');
    expect(before.projection.localDay).toBe('2026-12-31');
    expect(after.projection.localDay).toBe('2027-01-01');
    expect(before.states.work).toBe('enough');
    expect(after.states.work).toBe('some');
  });

  it('is looked at again exactly at midnight', () => {
    expect(project(input('2026-12-31 23:59')).reevaluateAtMs).toBe(sgt('2027-01-01 00:00'));
    expect(project(input('2026-12-31 23:59:42')).reevaluateAtMs).toBe(sgt('2027-01-01 00:00'));
    expect(project(input('2027-01-01 00:00')).reevaluateAtMs).toBe(sgt('2027-01-01 00:01'));
  });

  it('asks the new morning about itself', () => {
    const friday = input('2027-01-01 09:00', { profile: working, evidence: [morningDone], calendar: calendar() });
    expect(see(friday).sky).toBe('Work | Replies · Team direction · One piece of work');
  });

  it('does not offer to undo yesterday', () => {
    const { item, command } = completed(commitment('Seed list'), '2026-12-31 23:50');
    const at = (now: string) => project(input(now, { commitments: [item], lastCommand: command })).undo;
    expect(at('2026-12-31 23:59')).toEqual(command);
    expect(at('2027-01-01 00:01')).toBeNull();
  });

  it('turns when the owner changes zone, and turns back', () => {
    const at = (timeZone: string) =>
      see(
        input('2027-01-01 00:01', {
          profile: profile({ preferences: preferences({ workMorning, timeZone }) }),
          evidence: [morningDone],
        })
      );
    const here = at(SINGAPORE);
    const there = at('Europe/London');
    expect(there.view.dateLabel).toBe('Thursday, 31 December');
    // 11:00 in Singapore was 03:00 in London on the same date: still today's report there.
    expect(there.states.work).toBe('enough');
    expect(there.projection.reevaluateAtMs).toBe(sgt('2027-01-01 00:02'));
    expect(at(SINGAPORE)).toEqual(here);
  });

  it('retires last year’s intentions and takes up this year’s', () => {
    const goals = [
      goal('Finish the boat', 'build', { intentionYear: 2026 }),
      goal('Make something small', 'build', { intentionYear: 2027 }),
    ];
    const at = (now: string) => lightDetail(input(now, { profile: profile({ goals }) }), 'build').intention?.text;
    expect(at('2026-12-31 23:59')).toBe('Finish the boat');
    expect(at('2027-01-01 00:01')).toBe('Make something small');
  });
});

// ============================================================================

describe('Work', () => {
  const late = event('Team call', '2027-01-12 20:00', '2027-01-12 20:30', ['work']);
  const at = (now: string, evidence: Evidence[] = []) =>
    see(input(now, { profile: working, evidence, calendar: calendar([late]) }));

  it('is a brief direction while the morning is open, naming only what is left', () => {
    expect(at('2027-01-12 09:00').sky).toBe('Work | Replies · Team direction · One piece of work');
    const one = report('a', '2027-01-12 08:40', ['work'], { morningPart: 'team' });
    expect(at('2027-01-12 09:00', [one]).sky).toBe('Work | Replies · One piece of work');
    expect(at('2027-01-12 09:00').view.action).toBeNull();
  });

  it('lets go early when one report covers it, or three do', () => {
    const all = [report('a', '2027-01-12 09:30', ['work'], { morningPart: 'all' })];
    const parts = ['replies', 'team', 'piece'].map(id => report(id, '2027-01-12 09:30', ['work'], { morningPart: id }));
    for (const evidence of [all, parts]) {
      const seen = at('2027-01-12 09:45', evidence);
      expect(seen.sky).toBe('Open until 20:00');
      expect(seen.states.work).toBe('enough');
    }
  });

  it('stops at the cutoff with nothing carried forward, and keeps the late call', () => {
    expect(at('2027-01-12 13:59').kind).toBe('intention');
    const after = at('2027-01-12 14:00');
    expect(after.sky).toBe('Open until 20:00');
    expect(after.pill).toBe('20:00 Team call · in 6h');
    expect(after.states.work).toBe('unknown');
  });

  it('is asked only on its days and in its hours', () => {
    expect(at('2027-01-12 07:59').sky).toBe('Open until 20:00');
    expect(see(input('2027-01-16 09:00', { profile: working, calendar: calendar() })).sky).toBe('Open');
  });

  it('is not started again by a work goal once it is covered or over', () => {
    const both = profile({
      preferences: preferences({ workMorning }),
      goals: [goal('Two deep sessions', 'work', { cadence: { count: 2, per: 'week' } })],
    });
    const covered = [report('a', '2027-01-12 09:30', ['work'], { morningPart: 'all' })];
    const supper = event('Supper', '2027-01-12 20:00', '2027-01-12 21:00', ['family']);
    const seen = (now: string, evidence: Evidence[] = [], who = both) =>
      see(input(now, { profile: who, evidence, calendar: calendar([supper]) })).sky;
    expect(seen('2027-01-12 09:45', covered)).toBe('Open until 20:00');
    expect(seen('2027-01-12 15:00')).toBe('Open until 20:00');
    // A work goal with hours of its own keeps them. One in a life with no lens is a goal like any other.
    const review = goal('Weekly review', 'work', { window: { startMin: 15 * 60, endMin: 16 * 60, days: [2] } });
    expect(seen('2027-01-12 15:00', [], { ...both, goals: [review] })).toBe('Weekly review | Open until 20:00');
    expect(seen('2027-01-12 15:00', [], { ...both, preferences: preferences() })).toBe('Two deep sessions | Open until 20:00');
  });

  it('still lets a real commitment through after the cutoff', () => {
    const due = commitment('Budget note', { areas: ['work'], dueMs: sgt('2027-01-12 18:00'), estimateMin: 15 });
    const seen = see(input('2027-01-12 15:00', { profile: working, commitments: [due], calendar: calendar([late]) }));
    expect(seen.sky).toBe('Budget note | 15 min · Due by 18:00');
  });

  it('needs no parts, and does not run when it is switched off', () => {
    const bare = { ...workMorning, parts: [] };
    const seen = (lens: typeof workMorning) =>
      see(input('2027-01-12 09:00', { profile: profile({ preferences: preferences({ workMorning: lens }) }), calendar: calendar() })).sky;
    expect(seen(bare)).toBe('Work');
    expect(seen({ ...workMorning, enabled: false })).toBe('Open');
  });

  it('goes by whatever the owner calls work', () => {
    const labels = { health: 'Health', work: 'Studio', family: 'Family', build: 'Build', self: 'Self' };
    const renamed = profile({ preferences: preferences({ workMorning, labels }) });
    expect(see(input('2027-01-12 09:00', { profile: renamed })).view.headline).toBe('Studio');
  });
});

// ============================================================================

describe('Context', () => {
  const winter = context('Winter break', '2026-12-31', '2027-01-04', { heading: 'Time together', areas: ['family'] });
  const study = context('Evening study', '2026-12-28', '2027-02-26', {
    effect: 'emphasise',
    areas: ['self'],
    window: { startMin: 20 * 60, endMin: 21 * 60 + 30 },
  });
  const release = commitment('Release note', { areas: ['build'], dueMs: sgt('2027-01-02 12:00'), estimateMin: 10 });

  const at = (now: string, contexts: Context[] = [winter, study], extra: Partial<ProjectionInput> = {}) =>
    see(
      input(now, {
        profile: profile({ contexts, preferences: preferences({ workMorning }) }),
        calendar: calendar(),
        ...extra,
      })
    );

  it('lets the release through briefly, and gives the time back once it is done', () => {
    expect(at('2027-01-02 09:00', undefined, { commitments: [release] }).sky).toBe('Release note | 10 min · Due by 12:00');
    const { item, command } = completed(release, '2027-01-02 09:12');
    const after = at('2027-01-02 09:12', undefined, { commitments: [item], lastCommand: command });
    expect(after.sky).toBe('Time together | Release note done · Winter break');
    expect(after.view.action).toEqual({ kind: 'undo', ariaLabel: 'Undo Release note' });
  });

  it('keeps the evening’s own hours inside the break, and untouched by it', () => {
    expect(at('2027-01-02 19:59').sky).toBe('Time together | Winter break');
    expect(at('2027-01-02 20:00').sky).toBe('Evening study');
    expect(at('2027-01-02 21:30').sky).toBe('Time together | Winter break');
    expect(at('2027-01-02 20:00').projection.influences).toEqual(['evening-study', 'winter-break']);
  });

  it('changes only its own window when one is ended, and back when that is undone', () => {
    const ended = { ...winter, endedAtMs: sgt('2027-01-02 10:00') };
    expect(at('2027-01-02 10:01', [ended, study]).sky).toBe('Open');
    expect(at('2027-01-02 20:00', [ended, study]).sky).toBe('Evening study');
    expect(at('2027-01-02 10:01', [{ ...ended, endedAtMs: undefined }, study]).sky).toBe('Time together | Winter break');

    const studyEnded = { ...study, endedAtMs: sgt('2027-01-02 10:00') };
    expect(at('2027-01-02 20:00', [winter, studyEnded]).sky).toBe('Time together | Winter break');
  });

  it('moves with an edited end', () => {
    const shorter = { ...winter, endDay: '2027-01-02', endMs: endOfThroughDay('2027-01-02', SINGAPORE) };
    expect(at('2027-01-02 23:00', [shorter, study]).sky).toBe('Time together | Winter break');
    expect(at('2027-01-03 10:00', [shorter, study]).sky).toBe('Open');
  });

  it('lets routine back on the Tuesday, with the evening still in place', () => {
    expect(at('2027-01-04 09:00').sky).toBe('Time together | Winter break');
    expect(at('2027-01-05 09:00').sky).toBe('Work | Replies · Team direction · One piece of work');
    expect(at('2027-01-05 20:30').sky).toBe('Evening study');
  });

  it('holds a weekday morning against the work lens, and takes it back after a real commitment', () => {
    // Monday 4 January, 09:00: inside the lens's window on one of its days, and nothing covered.
    const both = context('Winter break', '2026-12-31', '2027-01-04', { heading: 'Time together', areas: ['family', 'self'] });
    const due = commitment('Budget note', { areas: ['work'], dueMs: sgt('2027-01-04 12:00'), estimateMin: 15 });
    const seen = (now: string, extra: Partial<ProjectionInput> = {}, contexts: Context[] = [both]) => at(now, contexts, extra);

    // Without the break this is exactly when the lens speaks.
    expect(seen('2027-01-04 09:00', {}, []).sky).toBe('Work | Replies · Team direction · One piece of work');
    for (const time of ['08:00', '09:00', '13:59', '14:00']) {
      expect(seen(`2027-01-04 ${time}`).view.headline).toBe('Time together');
    }
    expect(seen('2027-01-04 09:00').projection.influences).toEqual(['winter-break']);

    expect(seen('2027-01-04 09:00', { commitments: [due] }).sky).toBe('Budget note | 15 min · Due by 12:00');
    const { item, command } = completed(due, '2027-01-04 09:20');
    const after = seen('2027-01-04 09:20', { commitments: [item], lastCommand: command });
    expect(after.sky).toBe('Time together | Budget note done · Winter break');
    expect(after.view.action).toEqual({ kind: 'undo', ariaLabel: 'Undo Budget note' });
    // Still the heading once undo is gone, for the rest of that morning, and with nothing asked of work.
    expect(seen('2027-01-04 11:00', { commitments: [item] }).sky).toBe('Time together | Winter break');
    expect(after.states.work).toBe('some');

    // And it is this one's scope, not its name: the lens returns the first morning it no longer covers.
    expect(seen('2027-01-05 09:00').sky).toBe('Work | Replies · Team direction · One piece of work');
    const untilTen = { ...both, window: { startMin: 0, endMin: 10 * 60 } };
    expect(seen('2027-01-04 09:59', {}, [untilTen]).view.headline).toBe('Time together');
    expect(seen('2027-01-04 10:00', {}, [untilTen]).view.headline).toBe('Work');
  });

  it('says once, beneath the heading, what protected time is holding back', () => {
    const list = commitment('Seed list', { areas: ['build'], dueDay: '2027-01-02' });
    expect(at('2027-01-02 09:00', undefined, { commitments: [list] }).sky).toBe('Time together | Due today · Seed list');
    const pinned = commitment('Chapter three', { pinned: true });
    expect(at('2027-01-02 09:00', undefined, { commitments: [pinned] }).sky).toBe('Time together | Pinned · Chapter three');
    expect(at('2027-01-02 09:00', undefined, { commitments: [pinned] }).view.action).toBeNull();
    // Already late when the break began. It is named, and it does not take the sky for the whole of it.
    const lease = commitment('Greenhouse lease', { dueMs: sgt('2026-12-29 12:00'), estimateMin: 90 });
    expect(at('2027-01-02 09:00', undefined, { commitments: [lease] }).sky).toBe(
      'Time together | Was due on 29 December · Greenhouse lease'
    );
    expect(at('2027-01-02 11:00', undefined, { commitments: [lease, release] }).sky).toBe('Release note | 10 min · Due by 12:00');
  });

  it('expects less of an area without hiding what is due in it', () => {
    const easing = context('Recovery', '2027-01-11', '2027-01-15', { effect: 'ease', areas: ['work'] });
    expect(at('2027-01-12 09:00', [easing]).sky).toBe('Open');
    const due = commitment('Budget note', { areas: ['work'], dueMs: sgt('2027-01-12 12:00') });
    const seen = at('2027-01-12 09:00', [easing], { commitments: [due] });
    expect(seen.sky).toBe('Budget note | Due by 12:00');
    expect(seen.states.work).toBe('unknown');
  });

  it('gives a lean with no hours of its own the open moments, and nothing else', () => {
    const lean = context('Field season', '2027-01-01', '2027-01-31', { effect: 'emphasise', areas: ['build'] });
    const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
    const seen = (now: string) => at(now, [lean], { calendar: calendar([gym]) }).sky;
    expect(seen('2027-01-12 09:00')).toBe('Work | Replies · Team direction · One piece of work');
    expect(seen('2027-01-12 14:15')).toBe('Field season');
    expect(seen('2027-01-12 16:30')).toBe('Gym | Until 17:00');
    expect(at('2027-01-12 14:15', [lean], { calendar: noCalendar() }).sky).toBe('Today');
  });

  it('leans toward the goals in its areas when it says no more than that', () => {
    const lean = context('Field season', '2027-01-01', '2027-01-31', { effect: 'emphasise', areas: ['build'] });
    const goals = [goal('Unhurried walk', 'self'), goal('Make something small', 'build')];
    const seen = see(input('2027-01-16 10:00', { profile: profile({ goals, contexts: [lean] }), calendar: calendar() }));
    expect(seen.sky).toBe('Make something small');
  });
});

// ============================================================================

describe('Scope', () => {
  const due = (title: string, at: string, estimateMin?: number, overrides = {}) =>
    commitment(title, { dueMs: sgt(`2027-01-12 ${at}`), ...(estimateMin === undefined ? {} : { estimateMin }), ...overrides });
  const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
  const at = (commitments: ProjectionInput['commitments'], now = '2027-01-12 14:15', events = [gym]) =>
    see(input(now, { commitments, calendar: calendar(events) }));

  it('shows two commitments that cannot both fit as one short choice', () => {
    // 105 minutes before the gym, 180 minutes of work, and both due as it ends.
    const { kind, sky, view, projection } = at([due('Field report', '17:00', 90), due('Grant letter', '17:00', 90)]);
    expect(kind).toBe('conflict');
    expect(sky).toBe('Two things at once | 90 min and 90 min · Both due by 17:00');
    expect(view.choices).toEqual([
      { ref: 'tower:field-report', title: 'Field report' },
      { ref: 'tower:grant-letter', title: 'Grant letter' },
    ]);
    expect(view.action).toBeNull();
    expect(projection.direction.reasonRefs).toEqual(['tower:field-report', 'tower:grant-letter']);
  });

  it('leaves two that exactly fit alone', () => {
    // 50 and 55 are the 105 minutes there are before the gym.
    expect(at([due('Field report', '17:00', 50), due('Grant letter', '17:00', 55)]).kind).toBe('commitment');
    expect(at([due('Field report', '17:00', 50), due('Grant letter', '17:00', 56)]).kind).toBe('conflict');
  });

  it('leaves two that do fit in their order', () => {
    expect(at([due('Field report', '17:00', 50), due('Grant letter', '16:30', 50)]).sky).toBe('Grant letter | 50 min · Due by 16:30');
  });

  it('manufactures no conflict without both a due time and an estimate', () => {
    expect(at([due('Field report', '17:00', 90), due('Grant letter', '17:00')]).kind).toBe('commitment');
    expect(at([due('Field report', '17:00'), due('Grant letter', '17:00')]).kind).toBe('commitment');
    const dayOnly = commitment('Grant letter', { dueDay: '2027-01-12', estimateMin: 600 });
    expect(at([due('Field report', '17:00', 90), dayOnly]).kind).toBe('commitment');
  });

  it('says which day when one of them is due tomorrow', () => {
    const night = [due('Field report', '23:45', 60), commitment('Grant letter', { dueMs: sgt('2027-01-13 00:30'), estimateMin: 60 })];
    const { kind, sky, projection } = at(night, '2027-01-12 23:00');
    expect(kind).toBe('conflict');
    expect(sky).toBe('Two things at once | 60 min by 23:45 · 60 min by 00:30 tomorrow');
    expect(explain(input('2027-01-12 23:00', { commitments: night, calendar: calendar([gym]) }), projection).reason).toBe(
      'Together they need 2 hours, with 1 hour 30 minutes left before 00:30 tomorrow.'
    );
  });

  it('counts the gym only when it sits before the later due', () => {
    const pair = [due('Field report', '18:00', 90), due('Grant letter', '18:00', 90)];
    expect(at(pair, '2027-01-12 14:15', []).kind).toBe('commitment');
    expect(at(pair).kind).toBe('conflict');
  });

  it('takes a pin as the choice, and does not ask again', () => {
    const pair = [due('Field report', '17:00', 90), due('Grant letter', '17:00', 90, { pinned: true })];
    const { kind, sky } = at(pair);
    expect(kind).toBe('commitment');
    expect(sky).toBe('Grant letter | 90 min · Due by 17:00');
  });

  it('asks once about three things that cannot all fit, not in turn for ever', () => {
    const three = ['Field report', 'Grant letter', 'Map scan'].map(title => due(title, '17:00', 60));
    const pin = (title: string) => three.map(item => ({ ...item, pinned: item.title === title }));
    expect(at(three).view.choices.map(choice => choice.title)).toEqual(['Field report', 'Grant letter']);
    for (const title of ['Field report', 'Grant letter', 'Map scan']) {
      expect(at(pin(title)).kind).toBe('commitment');
      expect(at(pin(title)).view.headline).toBe(title);
    }
    // Something pinned for its own sake is not an answer to a collision between two others.
    expect(at([...three, commitment('Chapter three', { pinned: true })]).kind).toBe('conflict');
  });

  it('does not make a choice out of one that is already late and one that still fits', () => {
    const late = due('Field report', '09:00', 30);
    expect(at([late, due('Grant letter', '16:00', 30)]).sky).toBe('Field report | 30 min · Was due at 09:00');
    // But doing the late one first would cost the other its time, and that is a choice.
    expect(at([due('Field report', '09:00', 90), due('Grant letter', '15:30', 30)]).kind).toBe('conflict');
    expect(at([due('Field report', '09:00', 90), due('Grant letter', '10:00', 90)]).kind).toBe('commitment');
  });

  it('says the real trade-off when one commitment does not fit before the next anchor', () => {
    expect(at([due('Field report', '17:00', 120)]).sky).toBe('Field report | 2h · Due by 17:00 · Will not fit before Gym');
    expect(at([due('Field report', '22:00', 120)]).sky).toBe('Field report | 2h · Due by 22:00 · Fits after Gym');
    expect(at([due('Field report', '15:00', 60)]).sky).toBe('Field report | 60 min · Due by 15:00 · Will not fit before then');
    expect(at([due('Field report', '17:20', 20)], '2027-01-12 16:10').sky).toBe('Field report | 20 min · Due by 17:20 · Fits after Gym');
    expect(at([due('Field report', '17:10', 20)], '2027-01-12 16:10').sky).toBe('Field report | 20 min · Due by 17:10 · Will not fit after Gym');
    // Forty minutes between the gym and the due time, however empty the evening after it.
    const call = event('Team call', '2027-01-12 20:00', '2027-01-12 20:30', ['work']);
    expect(at([due('Field report', '17:40', 45)], '2027-01-12 15:30', [gym, call]).sky).toBe(
      'Field report | 45 min · Due by 17:40 · Will not fit before Gym'
    );
  });

  it('treats midnight tonight as today, and midnight tomorrow as tomorrow', () => {
    const tonight = commitment('Field report', { areas: ['build'], dueMs: sgt('2027-01-13 00:00') });
    const seen = at([tonight], '2027-01-12 21:00');
    expect(seen.sky).toBe('Field report | Due by 00:00 tomorrow');
    expect(seen.states.build).toBe('attention');
    expect(at([{ ...tonight, dueMs: sgt('2027-01-13 00:01') }], '2027-01-12 21:00').kind).toBe('open');
  });

  it('does not promise room after an event on the word of a stale calendar', () => {
    const stale = (now: string, estimateMin: number) =>
      see(input(now, { commitments: [due('Field report', '22:00', estimateMin)], calendar: calendar([gym], { status: 'stale' }) })).sky;
    expect(stale('2027-01-12 14:15', 120)).toBe('Field report | 2h · Due by 22:00 · Will not fit before Gym');
    expect(stale('2027-01-12 16:10', 20)).toBe('Field report | 20 min · Due by 22:00');
  });

  it('orders by pin, then the earliest deadline, then the ref, and never shows waiting or held', () => {
    const items = [
      due('Beta', '20:00'),
      due('Alpha', '20:00'),
      due('Earlier', '19:00', undefined, { status: 'waiting' as const }),
      due('Held', '18:00', undefined, { status: 'held' as const }),
    ];
    expect(at(items).view.headline).toBe('Alpha');
    expect(at([...items, commitment('Pinned', { pinned: true })]).view.headline).toBe('Pinned');
  });

  it('gives something to show up to no check to tick', () => {
    const recital = commitment('Recital', { areas: ['family'], isEvent: true, dueMs: sgt('2027-01-12 18:00') });
    const { sky, view, projection } = at([recital]);
    expect(sky).toBe('Recital | At 18:00');
    expect(projection.direction.actionRef).toBeUndefined();
    expect(view.action).toBeNull();
    // Over is not late: it stops asking, pinned or not, since nothing could finish it.
    expect(at([recital], '2027-01-12 18:01').kind).toBe('open');
    expect(at([{ ...recital, pinned: true }], '2027-01-12 18:01').kind).toBe('open');
    expect(at([{ ...recital, pinned: true }], '2027-01-10 09:00').sky).toBe('Recital | At 18:00 on 12 January');
  });

  it('asks the owner when two fixed times collide, or a fixed time leaves no room for what is due', () => {
    const fixed = (label: string, overrides: Partial<Context>) =>
      context(label, '2027-01-12', '2027-01-12', { strength: 'commitment', window: { startMin: 840, endMin: 960 }, ...overrides });
    const school = fixed('School run', { areas: ['family'] });
    const clinic = fixed('Clinic visit', { areas: ['health'] });
    const seen = (contexts: Context[], commitments: ProjectionInput['commitments'] = []) =>
      see(input('2027-01-12 14:15', { profile: profile({ contexts }), commitments, calendar: calendar() }));

    const both = seen([school, clinic]);
    expect(both.kind).toBe('conflict');
    expect(both.view.choices.map(choice => choice.title)).toEqual(['Clinic visit', 'School run']);
    expect(seen([school, { ...clinic, pinned: true }]).sky).toBe('Clinic visit');
    const tuner = fixed('Piano tuner', { areas: ['self'] });
    expect(seen([school, tuner, { ...clinic, pinned: true }]).sky).toBe('Clinic visit');
    expect(seen([school, { ...clinic, areas: ['family', 'health'] }]).kind).toBe('intention');

    // Fixed until 16:00: twenty minutes fit before 16:30, forty do not.
    expect(seen([school], [due('Field report', '16:30', 20)]).sky).toBe('School run | Due by 16:30 · Field report');
    const clash = seen([school], [due('Field report', '16:30', 40)]);
    expect(clash.kind).toBe('conflict');
    expect(clash.view.choices.map(choice => choice.ref)).toEqual(['tower:field-report', 'context:school-run']);
    expect(seen([school], [due('Field report', '16:30', 40, { pinned: true })]).view.headline).toBe('Field report');
    expect(seen([{ ...school, pinned: true }], [due('Field report', '16:30', 40)]).view.headline).toBe('School run');
    // Something to show up to collides when it starts inside the fixed time, whatever its length.
    const recital = (at: string) => due('Recital', at, undefined, { isEvent: true });
    expect(seen([school], [recital('15:30')]).kind).toBe('conflict');
    expect(seen([school], [recital('16:00')]).sky).toBe('School run | At 16:00 · Recital');
    // Already late: no choice would save the time it was due.
    expect(seen([school], [due('Field report', '09:00', 40)]).sky).toBe('School run | Was due at 09:00 · Field report');
    // A fixed time with an end of its own and no hours lets go at that end.
    const until3 = { ...school, window: undefined, endMs: sgt('2027-01-12 15:00') };
    expect(seen([until3], [due('Field report', '15:30', 20)]).sky).toBe('School run | Due by 15:30 · Field report');
    expect(seen([until3], [due('Field report', '15:30', 40)]).kind).toBe('conflict');
  });
});

// ============================================================================

describe('Evidence', () => {
  const NOW = '2027-01-12 14:15';

  it('counts the same event seen in two places once', () => {
    const goals = [goal('Twice a week', 'health', { cadence: { count: 2, per: 'week' } })];
    const note = fact('a', '2027-01-11 17:10', ['health'], { sameAs: 'cal:gym' });
    const tick: Evidence = { ref: 'habit:gym:2027-01-11', areas: ['health'], observedAt: sgt('2027-01-11 17:30'), kind: 'confirmed', sameAs: 'cal:gym' };
    const seen = project(input(NOW, { profile: profile({ goals }), evidence: [note, tick] }));
    expect(seen.lights.health).toEqual({ state: 'some', refs: ['habit:gym:2027-01-11'] });
  });

  it('never turns a future exercise into a finished one, before or after its time', () => {
    const plan = fact('p', '2027-01-12 18:00', ['health'], { kind: 'planned', label: 'Swim' });
    const at = (now: string) => input(now, { evidence: [plan] });
    expect(project(at(NOW)).lights.health.state).toBe('unknown');
    expect(project(at('2027-01-12 23:00')).lights.health.state).toBe('unknown');
    expect(lightDetail(at(NOW), 'health').account).toBe('Nothing noted this week. Swim is planned for 18:00, not confirmed.');
    expect(lightDetail(at('2027-01-12 23:00'), 'health').account).toBe('Nothing noted this week. Swim was planned for 18:00, not confirmed.');
    expect(lightDetail(at('2027-01-13 09:00'), 'health').account).toBe('Nothing noted this week.');
  });

  it('credits one family walk to two areas without making it two walks', () => {
    const walk = fact('walk', '2027-01-10 17:00', ['family', 'health'], { measure: { unit: 'minutes', value: 40, quality: 'stated' } });
    const now = input(NOW, { evidence: [walk] });
    for (const area of ['health', 'family'] as const) {
      expect(lightDetail(now, area)).toMatchObject({ state: 'some', account: 'Noted once this week.', sources: [{ ref: 'pulse:walk' }] });
    }
    expect(project(now).lights.self.state).toBe('unknown');
  });

  it('leaves days nobody wrote down unknown', () => {
    const evidence = [fact('a', '2027-01-08 09:00', ['self']), fact('b', '2027-01-12 09:00', ['self'])];
    const { week, comparison } = lightDetail(input(NOW, { evidence }), 'self');
    expect(week.map(cell => cell.state)).toEqual(['none', 'none', 'some', 'none', 'none', 'none', 'some']);
    expect(week.map(cell => cell.day)[0]).toBe('2027-01-06');
    expect(comparison).toBeNull();
  });

  it('shows the corrected record and not the one it replaced', () => {
    const evidence = [
      fact('lunch', '2027-01-12 12:30', ['health'], { kind: 'estimated', measure: { unit: 'kcal', value: 900, quality: 'estimated' } }),
      fact('lunch-2', '2027-01-12 12:30', ['health'], { kind: 'corrected', supersedes: 'pulse:lunch', measure: { unit: 'kcal', value: 640, quality: 'stated' } }),
    ];
    const { account, sources } = lightDetail(input(NOW, { evidence }), 'health');
    expect(account).toBe('Noted once this week.');
    expect(sources).toEqual([{ ref: 'pulse:lunch-2', label: 'lunch-2', day: '2027-01-12', kind: 'corrected' }]);
  });
});

// ============================================================================

describe('Consent', () => {
  const NOW = '2027-01-12 19:00';
  const goals = [
    goal('Unhurried walk', 'health', { cadence: { count: 1, per: 'week' } }),
    goal('Two deep sessions', 'work', { cadence: { count: 2, per: 'week' } }),
    goal('Dinner together', 'family', { cadence: { count: 3, per: 'week' } }),
  ];
  const at = (evidence: Evidence[], list = goals) =>
    see(input(NOW, { profile: profile({ goals: list }), evidence, calendar: calendar() }));

  it('has nothing to add on a day the owner said they were resting', () => {
    expect(at([report('r', '2027-01-12 10:00', ['self'], { stance: 'rest' })]).sky).toBe('Open');
    expect(at([report('r', '2027-01-11 10:00', ['self'], { stance: 'rest' })]).kind).toBe('intention');
  });

  it('lets a need surface where it was asked for, in the owner’s own words', () => {
    const asked = report('a', '2027-01-10 10:00', ['family'], { stance: 'attention' });
    const { sky, states } = at([asked]);
    expect(sky).toBe('Dinner together');
    expect(states).toEqual({ ...QUIET, family: 'attention' });
  });

  it('does not answer strain in an area with more of it', () => {
    const strain = report('s', '2027-01-10 10:00', ['work'], { stance: 'strain' });
    const { sky, states } = at([strain], [goals[1]]);
    expect(states.work).toBe('attention');
    expect(sky).toBe('Open');
  });

  it('suggests nothing for an area that has been said to be enough', () => {
    const enough = AREAS.map(area => report(area, '2027-01-11 10:00', [area], { stance: 'enough' }));
    expect(at(enough).sky).toBe('Open');
  });

  it('asserts neither a breach nor compliance about a limit', () => {
    const limit = goal('At most two late calls', 'work', {
      kind: 'limit',
      limit: { max: 2, per: 'week' },
      counts: { activities: ['call'] },
    });
    const calls = [1, 2, 3, 4].map(index =>
      fact(`call-${index}`, `2027-01-1${index - 1 > 1 ? 1 : 0} 2${index - 1}:00`, ['work'], { tags: { activity: 'call' } })
    );
    for (const evidence of [[], calls]) {
      const now = input(NOW, { profile: profile({ goals: [limit] }), evidence, calendar: calendar() });
      const seen = see(now);
      expect(seen.sky).toBe('Open');
      expect(seen.states.work).toBe(evidence.length === 0 ? 'unknown' : 'some');
      const detail = lightDetail(now, 'work');
      // Quoted as they wrote it, and nothing said about where the week stands.
      expect(detail.direction).toEqual({ text: 'At most two late calls', goalId: 'at-most-two-late-calls' });
      expect(detail.account).toBe(evidence.length === 0 ? 'Nothing noted this week.' : 'Noted 4 times on 2 days this week.');
      expect(detail.reason?.kind).toBe(evidence.length === 0 ? undefined : 'reported');
      expect(detail.comparison).toBeNull();
    }
  });

  it('counts nothing toward a limit or a goal that is only a sentence, however full the area', () => {
    const only = {
      limit: goal('No calls after nine', 'work', { kind: 'limit', limit: { max: 1, per: 'week' } }),
      odd: goal('No calls after nine', 'work', { kind: 'limit', cadence: { count: 1, per: 'week' } }),
      wish: goal('Work that leaves the evening alone', 'work'),
      commitment: goal('Work that leaves the evening alone', 'work', { kind: 'commitment', counts: { activities: ['call'] } }),
    };
    const week = Array.from({ length: 7 }, (_, index) =>
      fact(`w${index}`, `2027-01-${String(index + 6).padStart(2, '0')} 09:00`, ['work'], { kind: 'confirmed', tags: { activity: 'call' } })
    );
    for (const sentence of Object.values(only)) {
      const now = (evidence: Evidence[]) => input(NOW, { profile: profile({ goals: [sentence] }), evidence, calendar: calendar() });
      // Neither "enough" from a full area nor anything at all from an empty one, and the sky does not notice either way.
      expect(see(now(week)).states.work).toBe('some');
      expect(see(now([])).states).toEqual(QUIET);
      expect(see(now(week)).sky).toBe('Open');
      expect(see(now([])).sky).toBe('Open');
      expect(lightDetail(now(week), 'work').direction?.text).toBe(sentence.text);
      expect(lightDetail(now(week), 'work').account).toBe('Noted on 7 days this week.');
    }
  });

  it('lets a bare sentence speak only when something else they said points at it', () => {
    const sentence = goal('Dinner together', 'family');
    const said = (overrides: Partial<ProjectionInput>, list = [sentence]) => {
      const now = input(NOW, { calendar: calendar(), ...overrides, profile: profile({ goals: list, ...overrides.profile }) });
      const projection = project(now);
      return `${projection.direction.title}: ${explain(now, projection).reason}`;
    };
    expect(said({})).toBe('Open: Nothing is due.');

    const hours = goal('Dinner together', 'family', { window: { startMin: 18 * 60, endMin: 21 * 60 } });
    expect(said({}, [hours])).toBe('Dinner together: You named this for Family, from 18:00 to 21:00.');
    expect(said({}, [{ ...hours, window: { startMin: 600, endMin: 660 } }])).toBe('Open: Nothing is due.');

    const asked = report('a', '2027-01-10 10:00', ['family'], { stance: 'attention' });
    expect(said({ evidence: [asked] })).toBe('Dinner together: You asked for attention to Family, and named this for it.');

    const lean = context('Guest week', '2027-01-10', '2027-01-16', { effect: 'emphasise', areas: ['family'] });
    expect(said({ profile: profile({ goals: [sentence], contexts: [lean] }) })).toBe(
      'Dinner together: Guest week leans toward Family, and you named this for it.'
    );
  });

  it('never lets the count of an area decide what is suggested', () => {
    // Health is full of notes and Family has none. The order is the owner's, not the tally's.
    const busy = Array.from({ length: 6 }, (_, index) => fact(`h${index}`, `2027-01-0${index + 6} 09:00`, ['self']));
    expect(at([]).sky).toBe(at(busy).sky);
  });

  it('leaves the late evening alone unless a goal names it', () => {
    const late = (list: typeof goals) =>
      see(input('2027-01-12 22:30', { profile: profile({ goals: list }), calendar: calendar() })).sky;
    expect(late(goals)).toBe('Open');
    expect(late([goal('Lights down early', 'self', { window: { startMin: 22 * 60, endMin: 23 * 60 } })])).toBe('Lights down early');
  });

  it('stays quiet when the day has already made room for it, or has no room to speak of', () => {
    const walk = [goal('Unhurried walk', 'health', { cadence: { count: 1, per: 'week' } })];
    const seen = (events: CalendarInput['events']) =>
      see(input(NOW, { profile: profile({ goals: walk }), calendar: calendar(events) })).sky;
    const swim = event('Swim', '2027-01-12 21:00', '2027-01-12 22:00', ['health']);
    expect(seen([swim])).toBe('Open until 21:00');
    expect(seen([{ ...swim, areas: ['self'] }])).toBe('Unhurried walk | Open until 21:00');
    const call = (start: string) => event('Call home', `2027-01-12 ${start}`, '2027-01-12 20:00', ['family']);
    expect(seen([call('19:29')])).toBe('Open until 19:29');
    expect(seen([call('19:30')])).toBe('Unhurried walk | Open until 19:30');
  });

  it('is enough for today once something counted today', () => {
    const list = [goal('Dinner together', 'family', { cadence: { count: 3, per: 'week' } })];
    expect(at([fact('a', '2027-01-12 18:30', ['family'])], list).sky).toBe('Open');
    expect(at([fact('a', '2027-01-11 18:30', ['family'])], list).sky).toBe('Dinner together');
    // Unless the owner asked for more than one a day.
    const twice = [goal('Two short walks', 'health', { cadence: { count: 2, per: 'day' } })];
    expect(at([fact('a', '2027-01-12 08:30', ['health'])], twice).sky).toBe('Two short walks');
    expect(at([fact('a', '2027-01-12 08:30', ['health']), fact('b', '2027-01-12 12:30', ['health'])], twice).sky).toBe('Open');
  });

  it('chooses between two goals by what the owner said, in a fixed order', () => {
    // Affirmed last, so it would come first if nothing else spoke.
    const cadence = { count: 1, per: 'week' as const };
    const recent = goal('Read something', 'self', { cadence, provenance: { source: 'direction', atMs: sgt('2027-01-11 09:00') } });
    const older = (overrides: Partial<typeof recent> = {}) => goal('Dinner together', 'family', { cadence, ...overrides });
    const lean = context('Field season', '2027-01-01', '2027-01-31', { effect: 'emphasise', areas: ['family'] });
    const asked = report('a', '2027-01-10 10:00', ['family'], { stance: 'attention' });
    const sky = (list: typeof goals, contexts: Context[] = [], evidence: Evidence[] = []) =>
      see(input(NOW, { profile: profile({ goals: list, contexts }), evidence, calendar: calendar() })).sky;

    expect(sky([older(), recent])).toBe('Read something');
    expect(sky([older({ kind: 'commitment' }), recent])).toBe('Dinner together');
    const evening = { window: { startMin: 18 * 60, endMin: 20 * 60 } };
    expect(sky([older(evening), { ...recent, kind: 'commitment' }])).toBe('Dinner together');
    expect(sky([older(), { ...recent, ...evening }])).toBe('Read something');
    expect(sky([older(), { ...recent, ...evening }], [lean])).toBe('Dinner together');
    const other = { ...lean, areas: ['self' as const] };
    expect(sky([older(), recent], [other], [asked])).toBe('Dinner together');
  });
});

// ============================================================================

describe('Calendar', () => {
  const NOW = '2027-01-12 14:15';
  const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
  const at = (given: CalendarInput, now = NOW) => see(input(now, { calendar: given }));

  it('believes a current calendar that is empty', () => {
    const { kind, sky, pill, view } = at(calendar());
    expect(kind).toBe('open');
    expect(sky).toBe('Open');
    expect(pill).toBe('Today');
    expect(view.calendarNote).toBe('nothing on the calendar today');
  });

  it.each<[string, CalendarInput]>([
    ['calendar not connected', noCalendar('not-connected')],
    ['calendar not synced yet', noCalendar('never-synced')],
    ['calendar could not be read', noCalendar('unreadable')],
    ['calendar not available', { ...noCalendar(), reason: undefined }],
    ['calendar may be out of date', calendar([], { status: 'stale' })],
    ['calendar does not reach today', calendar([], { coversFromDay: '2027-01-01', coversToDay: '2027-01-11' })],
  ])('claims nothing about the day when it can only say "%s"', (note, given) => {
    const { kind, sky, view } = at(given);
    expect(kind).toBe('unknown');
    expect(sky).toBe('Today');
    expect(view.calendarNote).toBe(note);
  });

  it('still lists what a stale one holds, without calling the time before it open', () => {
    const { sky, pill, view } = at(calendar([gym], { status: 'stale' }));
    expect(sky).toBe('Today');
    expect(pill).toBe('16:00 Gym · in 1h 45m');
    expect(view.agenda).toHaveLength(1);
  });

  it('says how old a stale one is when the adapter knows', () => {
    const stale = { ...calendar([gym], { status: 'stale' }), syncedAtMs: sgt('2027-01-12 11:05') };
    expect(at(stale).view.calendarNote).toBe('calendar last synced 3 hours ago');
  });

  it('treats an all-day entry as context and never as something to count down to', () => {
    const { sky, pill, view } = at(calendar([], { allDay: [{ ref: 'cal:fair', title: 'Village fair', calendar: 'fixture' }] }));
    expect(sky).toBe('Open | Nothing else on the calendar today');
    expect(pill).toBe('Today');
    expect(view.allDay).toEqual(['Village fair']);
    expect(view.agenda).toEqual([]);
    expect(view.calendarNote).toBeNull();
  });

  it('shows one that is under way as under way, and does not call it open', () => {
    const { kind, sky, pill, view } = at(calendar([gym]), '2027-01-12 16:20');
    expect(kind).toBe('intention');
    expect(sky).toBe('Gym | Until 17:00');
    expect(pill).toBe('16:00 Gym · now');
    expect(view.pill.ariaLabel).toBe('16:00 Gym, now. Expand Field Journal');
    expect(view.agenda[0]).toMatchObject({ isNext: true, ongoing: true, interval: 'Now' });
    expect(view.action).toBeNull();
  });

  it('drops one the instant it ends', () => {
    expect(at(calendar([gym]), '2027-01-12 16:59:59').pill).toBe('16:00 Gym · now');
    const { sky, pill } = at(calendar([gym]), '2027-01-12 17:00');
    expect(pill).toBe('Today');
    expect(sky).toBe('Open | Nothing else on the calendar today');
  });

  it('takes the earlier of two that overlap, and keeps the other in its place', () => {
    const long = event('Workshop', '2027-01-12 14:00', '2027-01-12 17:30', ['build']);
    const { view } = at(calendar([gym, long]));
    expect(view.pill.text).toBe('Workshop · now');
    expect(view.agenda.map(row => row.fullTitle)).toEqual(['Workshop', 'Gym']);
    expect(view.agenda.map(row => row.isNext)).toEqual([true, false]);
  });

  it('shows a duplicate once and leaves tomorrow for tomorrow', () => {
    const early = event('Early call', '2027-01-13 07:00', '2027-01-13 07:30', ['work']);
    expect(at(calendar([gym, { ...gym }, early])).view.agenda.map(row => row.fullTitle)).toEqual(['Gym']);
  });

  it('keeps one running past midnight on both sides of it', () => {
    const night = event('Night train', '2027-01-11 23:00', '2027-01-12 08:00', []);
    expect(at(calendar([night]), '2027-01-12 00:30').pill).toBe('23:00 Night train · now');
    expect(at(calendar([night]), '2027-01-12 08:00').pill).toBe('Today');
  });

  it('puts a timed entry that covers the whole day beside the day, not in front of the next thing', () => {
    const trip = event('Island trip', '2027-01-11 18:00', '2027-01-14 12:00', ['family']);
    const dinner = event('Dinner', '2027-01-12 19:00', '2027-01-12 21:00', ['family']);
    const { sky, pill, view } = at(calendar([trip, dinner]));
    expect(pill).toBe('19:00 Dinner · in 4h 45m');
    expect(view.allDay).toEqual(['Island trip']);
    // It does mean the day is taken, so nothing calls it open.
    expect(sky).toBe('Today');
  });

  it('never prints a negative time, whatever the clock has moved on to', () => {
    const now = input(NOW, { calendar: calendar([gym]) });
    const projection = project(now);
    for (const [later, text] of [
      ['15:59:30', 'Gym · in 1m'],
      ['16:30', 'Gym · now'],
      ['17:00', 'Today'],
      ['21:00', 'Today'],
    ]) {
      const view = presentNow({ ...now, nowMs: sgt(`2027-01-12 ${later}`) }, projection);
      expect(view.pill.text).toBe(text);
      expect(view.agenda).toHaveLength(text === 'Today' ? 0 : 1);
    }
  });

  it('reads a day that is over as over: yesterday’s events are not today’s', () => {
    const { pill, view } = at(calendar([gym]), '2027-01-13 09:00');
    expect(pill).toBe('Today');
    expect(view.calendarNote).toBe('nothing on the calendar today');
  });
});

// ============================================================================

describe('Undo', () => {
  const item = commitment('Seed list', { areas: ['build'], dueDay: '2027-01-12' });
  const { item: done, command } = completed(item, '2027-01-12 14:00');
  const at = (overrides: Partial<ProjectionInput>) =>
    project(input('2027-01-12 14:15', { commitments: [done], lastCommand: command, ...overrides })).undo;

  it('is offered while the source is as the command left it', () => {
    expect(at({})).toEqual(command);
  });

  it('is not offered over a change somebody else made', () => {
    expect(at({ commitments: [{ ...done, rev: 'r9' }] })).toBeNull();
    expect(at({ commitments: [] })).toBeNull();
    expect(at({ lastCommand: null })).toBeNull();
  });

  it('stays on offer when the next thing has surfaced, and gives the check its place', () => {
    const next = commitment('Paint order', { dueDay: '2027-01-12' });
    const now = input('2027-01-12 14:15', { commitments: [done, next], lastCommand: command });
    const { projection, view } = see(now);
    expect(projection.undo).toEqual(command);
    expect(view.headline).toBe('Paint order');
    expect(view.caption).toBe('Due today');
    expect(view.action).toEqual({ kind: 'complete', ariaLabel: 'Mark Paint order done' });
  });

  it('leaves the room it made as room', () => {
    const goals = [goal('Unhurried walk', 'health', { cadence: { count: 1, per: 'week' } })];
    const seen = (lastCommand: ProjectionInput['lastCommand']) =>
      see(input('2027-01-12 14:15', { profile: profile({ goals }), commitments: [done], lastCommand, calendar: calendar() })).sky;
    expect(seen(null)).toBe('Unhurried walk');
    expect(seen(command)).toBe('Open | Seed list done');
  });
});

describe('A record that cannot be read', () => {
  it('is left out, and never stops the lake from being drawn', () => {
    const bad = Number.NaN;
    const now = input('2027-01-12 14:15', {
      profile: profile({
        preferences: preferences({ timeZone: 'Nowhere/Lakeside', openContextFadeDays: bad, workMorning: { ...workMorning, window: { startMin: bad, endMin: bad } } }),
        goals: [goal('Unhurried walk', 'health', { provenance: { source: 'import', atMs: bad }, window: { startMin: bad, endMin: 900 } }), goal('Read something', 'self', { provenance: { source: 'import', atMs: bad } })],
        contexts: [
          context('No start', '2027-01-01', null, { startMs: bad }),
          context('No end', '2027-01-01', '2027-01-31', { endMs: bad }),
          context('No word when', '2027-01-10', null, { affirmedAtMs: bad, effect: 'ease', areas: ['work'] }),
          context('', '2027-01-10', '2027-01-20', { effect: 'emphasise' }),
        ],
      }),
      evidence: [fact('a', 'no time', ['self'])],
      commitments: [commitment('Seed list', { dueMs: bad, dueDay: 'someday', estimateMin: bad, status: 'done', doneAtMs: bad })],
      calendar: calendar([event('Gym', 'no time', 'no time')]),
      lastCommand: { id: 'c', kind: 'complete', ref: 'tower:seed-list', title: 'Seed list', areas: [], atMs: bad, prior: { status: 'open', rev: 'r0' }, revAfter: 'r1' },
    });
    const { sky, projection, states } = see(now);
    expect(sky).toBe('Read something');
    expect(states).toEqual(QUIET);
    expect(projection.influences).toEqual(['no-word-when', '']);
    expect(Number.isFinite(projection.reevaluateAtMs)).toBe(true);
    expect(explain(now, projection).refs).toEqual([
      { ref: 'goal:read-something', label: 'Read something', day: '2027-01-12', kind: 'goal' },
      { ref: 'context:', label: 'Untitled', day: '2027-01-10', kind: 'context' },
    ]);
    for (const area of AREAS) expect(lightDetail(now, area).week).toHaveLength(7);
  });
});

describe('the days in view', () => {
  it('are twenty-eight, oldest first, ending today', () => {
    const { month, week } = lightDetail(input('2027-01-12 14:15'), 'self');
    expect(month).toHaveLength(28);
    expect(month[0].day).toBe(daysBefore('2027-01-12', 27));
    expect(month[27].day).toBe('2027-01-12');
    expect(week).toEqual(month.slice(-7));
  });
});
