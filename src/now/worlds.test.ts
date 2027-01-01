/** What makes each light its own place, and what none of them may say. */

import { describe, expect, it } from 'vitest';

import { AREAS } from '../direction/types';
import type { Area } from '../direction/types';
import { byHand, clearByHand, createHabitFixture, daysFrom, happenedByHand } from './dev/habitFixture';
import type { FixtureGoal, Said } from './dev/habitFixture';
import { EVERY_STATE, ORDINARY, TUESDAY } from './dev/habitScenarios';
import { WORLDS, groupsOf, openingOf, traceOf, whenWords } from './worlds';

const ordinary = createHabitFixture(ORDINARY);
const only = (goal: Partial<FixtureGoal> & { area: Area }, said: Said[] = []) => {
  const port = createHabitFixture({ today: TUESDAY, goals: [{ id: 'g', title: 'Oars', ...goal }], said });
  return { rows: port.summaries(goal.area), month: port.month };
};

describe('what leads', () => {
  const sorts = (area: Area) => groupsOf(area, ordinary.summaries(area)).map(({ title, rows }) => [title, rows.map(row => row.goalId)]);

  it('is what the place is most itself in, and nothing is lost in the sorting', () => {
    expect(sorts('work')).toEqual([['Kept clear', ['late']], ['Day to day', ['replies']]]);
    expect(sorts('build')).toEqual([['To finish', ['drawings']], ['Day to day', ['workshop', 'kite']]]);
    const every = createHabitFixture(EVERY_STATE).summaries('health');
    const grouped = groupsOf('health', every).flatMap(group => group.rows);
    expect(new Set(grouped)).toEqual(new Set(every));
  });

  it('has no heading over it where there is only one sort, and there is nothing where there is none', () => {
    expect(sorts('health')).toEqual([[null, ['walk', 'swim', 'stretch', 'lights-out']]]);
    expect(groupsOf('self', [])).toEqual([]);
  });
});

describe('what it opens with', () => {
  const opening = (area: Area) => openingOf(area, ordinary.summaries(area), ordinary.month);

  it('is one plain fact, in the terms of the place', () => {
    expect(AREAS.map(opening)).toEqual([
      'Walk after supper, yesterday.',
      'Late nights at the bench: clear for 3 days.',
      'Together today: Breakfast together.',
      'Last worked on yesterday: Out with the kite.',
      null,
    ]);
  });

  it('never adds several up, scores, or says how long it has been', () => {
    for (const area of AREAS) {
      const said = [only({ area }, [byHand('g', '2026-12-20')]), only({ area }), only({ area, kind: 'ceiling' }, [happenedByHand('g', TUESDAY)])];
      for (const { rows, month } of said) expect(openingOf(area, rows, month)).toBeNull();
      expect(opening(area) ?? '').not.toMatch(/%|!| of \d|since|ago|only/);
    }
  });

  it('a boundary is not something that was done', () => {
    const { rows, month } = only({ area: 'health', kind: 'ceiling' }, daysFrom('2027-01-09', TUESDAY).map(day => clearByHand('g', day)));
    expect(openingOf('health', rows, month)).toBeNull();
    expect(openingOf('work', rows, month)).toBe('Oars: clear for 4 days.');
  });

  it('calls a near day by its name', () => {
    expect(whenWords('2027-01-12', TUESDAY)).toBe('today');
    expect(whenWords('2027-01-11', TUESDAY)).toBe('yesterday');
    expect(whenWords('2027-01-06', TUESDAY)).toBe('on Wednesday');
    expect(whenWords('2026-12-30', TUESDAY)).toBe('on 30 December');
  });
});

describe('the last days', () => {
  it('are as many as the place draws, through the turn of a year, with today last', () => {
    const [walk] = ordinary.summaries('health');
    const days = traceOf(walk, ordinary.month, WORLDS.health.trace.days);
    expect(days).toHaveLength(14);
    expect(days[0].day).toBe('2026-12-30');
    expect(days.at(-1)).toEqual({ day: TUESDAY, standing: 'blank', isToday: true });
    expect(days.filter(({ standing }) => standing === 'kept')).toHaveLength(11);
  });

  it('are not drawn where nothing was recorded, or for something to finish', () => {
    const blank = only({ area: 'health' });
    expect(traceOf(blank.rows[0], blank.month, 14)).toEqual([]);
    const once = only({ area: 'build', kind: 'outcome' }, [byHand('g', TUESDAY)]);
    expect(traceOf(once.rows[0], once.month, 14)).toEqual([]);
  });
});
