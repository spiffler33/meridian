/**
 * The morning walkthrough, as the logic answers it.
 *
 * ACCEPTANCE.md opens with two moments the owner will look at first. These
 * pin every word the lake shows at both, the completion and undo in between,
 * and the one claim that must never creep in: that a calendar entry is
 * something anybody did.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { completed, input, signOffAfternoon, winterBreakMorning } from './fixtures';
import { presentNow, project } from './index';
import { AREAS } from './types';
import type { ProjectionInput } from './types';

function see(moment: ProjectionInput) {
  const projection = project(moment);
  return { projection, view: presentNow(moment, projection) };
}

describe('Friday 1 January 2027, 08:15 — a break through Monday', () => {
  it('points at the break and asks for nothing', () => {
    const { projection, view } = see(winterBreakMorning());
    expect(projection.localDay).toBe('2027-01-01');
    expect(projection.direction.kind).toBe('intention');
    expect(view.dateLabel).toBe('Friday, 1 January');
    expect(view.headline).toBe('Time together');
    expect(view.agenda).toEqual([]);
    expect(view.choices).toEqual([]);
    expect(view.action).toBeNull();
    expect(projection.influences).toEqual(['winter-break']);
  });

  it('shows a blank profile the honest neutral frame', () => {
    const { projection, view } = see(input('2027-01-01 08:15'));
    expect(projection.direction).toEqual({ kind: 'unknown', title: 'Today', areas: [], reasonRefs: [] });
    expect(view).toEqual({
      dateLabel: 'Friday, 1 January',
      headline: 'Today',
      caption: null,
      choices: [],
      pill: { time: null, text: 'Today', ariaLabel: 'Today. Expand Field Journal' },
      agenda: [],
      allDay: [],
      calendarNote: 'calendar not connected',
      lights: [
        { area: 'health', label: 'Health', color: '#158555', state: 'unknown', tall: 42, ariaLabel: 'Health, nothing recorded yet' },
        { area: 'work', label: 'Work', color: '#1676CA', state: 'unknown', tall: 42, ariaLabel: 'Work, nothing recorded yet' },
        { area: 'family', label: 'Family', color: '#EEA01C', state: 'unknown', tall: 42, ariaLabel: 'Family, nothing recorded yet' },
        { area: 'build', label: 'Build', color: '#EE6B26', state: 'unknown', tall: 42, ariaLabel: 'Build, nothing recorded yet' },
        { area: 'self', label: 'Self', color: '#D9433E', state: 'unknown', tall: 42, ariaLabel: 'Self, nothing recorded yet' },
      ],
      action: null,
      earlierUndo: null,
    });
  });
});

describe('Tuesday 12 January 2027, 14:15 — a sign-off due by 17:00', () => {
  it('puts the sign-off in the sky and the gym on the water', () => {
    const { projection, view } = see(signOffAfternoon());
    expect(projection.direction.kind).toBe('commitment');
    expect(view.dateLabel).toBe('Tuesday, 12 January');
    expect(view.headline).toBe('Project sign-off');
    expect(view.caption).toBe('20 min · Due by 17:00');
    expect(view.pill).toEqual({
      time: '16:00',
      text: 'Gym · in 1h 45m',
      ariaLabel: '16:00 Gym, in 1 hour 45 minutes. Expand Field Journal',
    });
    expect(view.action).toEqual({ kind: 'complete', ariaLabel: 'Mark Project sign-off done' });
    expect(view.calendarNote).toBeNull();
  });

  it('lists the three anchors, with the interval on the next one only', () => {
    const { view } = see(signOffAfternoon());
    expect(view.agenda).toEqual([
      { ref: 'cal:gym', time: '16:00', title: 'Gym', fullTitle: 'Gym', area: 'health', icon: 'dumbbell', isNext: true, ongoing: false, interval: 'In 1h 45m' },
      { ref: 'cal:team-call', time: '17:30', title: 'Team call', fullTitle: 'Team call', area: 'work', icon: 'phone', isNext: false, ongoing: false, interval: null },
      { ref: 'cal:home', time: '19:00', title: 'Home', fullTitle: 'Home', area: 'family', icon: 'house', isNext: false, ongoing: false, interval: null },
    ]);
  });

  it('opens until the gym once it is done, and offers to take it back', () => {
    const before = signOffAfternoon();
    const { item, command } = completed(before.commitments[0], '2027-01-12 14:15');
    const { projection, view } = see({ ...before, commitments: [item], lastCommand: command });

    expect(projection.direction.kind).toBe('open');
    expect(projection.undo).toEqual(command);
    expect(view.headline).toBe('Open until 16:00');
    expect(view.caption).toBe('Project sign-off done · Gym in 1h 45m');
    expect(view.action).toEqual({ kind: 'undo', ariaLabel: 'Undo Project sign-off' });
    expect(view.agenda.map(row => row.title)).toEqual(['Gym', 'Team call', 'Home']);
  });

  it('credits the area it was done in, and never the calendar', () => {
    const before = signOffAfternoon();
    expect(project(before).lights.build).toEqual({ state: 'attention', refs: ['tower:project-sign-off'] });

    const { item, command } = completed(before.commitments[0], '2027-01-12 14:15');
    const after = project({ ...before, commitments: [item], lastCommand: command });
    expect(after.lights.build).toEqual({ state: 'some', refs: ['tower:project-sign-off'] });
    for (const area of AREAS) {
      if (area === 'build') continue;
      expect(after.lights[area]).toEqual({ state: 'unknown', refs: [] });
    }
  });

  it('brings the same item back exactly once when it is undone', () => {
    const before = signOffAfternoon();
    const { command } = completed(before.commitments[0], '2027-01-12 14:15');
    const restored = { ...before.commitments[0], rev: 'r3' };
    const { projection, view } = see({ ...before, commitments: [restored], lastCommand: command });

    expect(projection.undo).toBeNull();
    expect(view.headline).toBe('Project sign-off');
    expect(view.action).toEqual({ kind: 'complete', ariaLabel: 'Mark Project sign-off done' });
    expect(projection.direction.reasonRefs.filter(ref => ref === 'tower:project-sign-off')).toHaveLength(1);
  });
});
