/** The work morning in the Work light: a boatyard that does not exist, and the same reports its lens reads. */

import { describe, expect, it } from 'vitest';

import { lightDetail } from './detail';
import { calendar, context, event, profile, report } from './fixtures';
import { habit, moment, span, tap } from './habitFixtures';
import type { Observation } from './habitTypes';
import { habitMonth, habitSummaries } from './habitView';
import { readHabits } from './habits';
import { WHOLE_MORNING, WORK_MORNING_ID } from './morning';
import { project } from './project';
import { isoWeekday } from './time';
import type { Goal, ProjectionInput, WorkMorning } from './types';

/** A Tuesday. */
const TODAY = '2027-01-12';
const LENS: WorkMorning = {
  enabled: true,
  window: { startMin: 510, endMin: 840, days: [1, 2, 3, 4, 5] },
  parts: [
    { id: 'orders', label: 'Yard orders' },
    { id: 'crew', label: 'The crew' },
    { id: 'hull', label: 'One hull' },
  ],
};
const EVENING = `${TODAY} 20:00`;

const covered = (day: string, part: string = WHOLE_MORNING, id = `morning:${day}:${part}`): Observation => ({
  id: `report:${id}`, goalId: WORK_MORNING_ID, day, state: 'done', source: 'manual', sourceRef: `report:${id}`, part,
  assertedAtMs: Date.parse(`${day}T10:00:00+08:00`),
});
/** The same report, as the lens sees it. */
const seen = ({ sourceRef = '', day, part }: Observation) => report(sourceRef.slice('report:'.length), `${day} 10:00`, ['work'], { morningPart: part });

function at(now: string, said: Observation[], lens: WorkMorning | null = LENS, goals: Goal[] = []): ProjectionInput {
  const input = moment(now, goals, said, { evidence: said.filter(one => one.part !== undefined).map(seen), calendar: calendar() });
  input.profile.preferences.workMorning = lens;
  return input;
}
const row = (now: string, said: Observation[], lens: WorkMorning | null = LENS) =>
  habitSummaries(readHabits(at(now, said, lens)), 'work').find(({ goalId }) => goalId === WORK_MORNING_ID);

describe('the row', () => {
  it('comes first, in words the lens has, with a circle', () => {
    const rows = lightDetail(at(EVENING, [], LENS, [habit('ledger', { importance: 'essential', cadence: { count: 1, per: 'day' } }, 'work')]), 'work').habits;
    expect(rows?.map(({ title }) => title)).toEqual(['Morning', 'ledger']);
    expect(rows?.[0]).toMatchObject({ kind: 'outcome', cadenceWords: 'By 14:00 on weekdays', checkable: true, byHand: true, today: { status: 'unknown', sources: [] } });
    expect(rows?.[0]).not.toHaveProperty('period');
    expect(row(EVENING, [], { ...LENS, window: { startMin: 510, endMin: 750 } })?.cadenceWords).toBe('By 12:30 every day');
  });

  it('is not there without the lens, and nothing else is different', () => {
    const goals = [habit('ledger', { cadence: { count: 3, per: 'week' } }, 'work')];
    const said = [tap('ledger', TODAY)];
    const without = at(EVENING, said, null, goals);
    const off = at(EVENING, said, { ...LENS, enabled: false }, goals);
    expect(lightDetail(without, 'work').habits?.map(({ goalId }) => goalId)).toEqual(['ledger']);
    expect(project(without).levels?.work.contributions.map(({ goalId }) => goalId)).toEqual(['ledger']);
    expect(lightDetail(off, 'work')).toEqual(lightDetail(without, 'work'));
    expect(project(off).levels).toEqual(project(without).levels);
  });

  it('cannot be mistaken for a stored goal that took its name', () => {
    const impostor = habit('impostor', { id: WORK_MORNING_ID }, 'work');
    expect(readHabits(at(EVENING, [], LENS, [impostor])).habits.map(({ title }) => title)).toEqual(['Morning']);
  });
});

describe('a morning', () => {
  it('is covered by the whole at once, or by every part', () => {
    expect(row(EVENING, [covered(TODAY)])?.today).toMatchObject({ status: 'confirmed', times: 1, checkedByHand: true });
    const parts = ['orders', 'crew', 'hull'].map(part => covered(TODAY, part));
    expect(row(EVENING, parts)?.today).toMatchObject({ status: 'confirmed', times: 1, checkedByHand: false });
    expect(row(EVENING, parts)?.today.sources.map(({ label }) => label).sort()).toEqual(['You covered One hull', 'You covered The crew', 'You covered Yard orders']);
  });

  it('is unknown with some of its parts covered, and says how many', () => {
    const today = row(EVENING, [covered(TODAY, 'orders'), covered(TODAY, 'crew'), covered(TODAY, 'one it no longer has')])?.today;
    expect(today).toMatchObject({ status: 'unknown', partial: { have: 2, of: 3, unit: 'parts' } });
    expect(today?.sources).toHaveLength(2);
  });

  it('is never missed, whatever was not said', () => {
    const month = habitMonth(readHabits(at(EVENING, [])), WORK_MORNING_ID, '2027-01');
    expect(new Set(month?.days.map(({ status }) => status))).toEqual(new Set(['unknown', 'excused', 'future']));
    expect(project(at(EVENING, [])).levels?.work.contributions).toMatchObject([{ value: 0.5, basis: 'neutral' }]);
  });

  it('joins a Friday to the Monday after it, and counts neither day between', () => {
    const said = ['2027-01-07', '2027-01-08', '2027-01-11', TODAY].map(day => covered(day));
    expect(row(EVENING, said)).toMatchObject({ month: { days: 4 }, streak: { unit: 'day', current: 4, currentFrom: '2027-01-07' } });
    expect(row('2027-01-16 10:00', said)).toMatchObject({ checkable: false, today: { status: 'excused' } });
  });

  it('is excused while the owner has eased work', () => {
    const input = at(EVENING, []);
    input.profile = profile({ preferences: input.profile.preferences, contexts: [context('Regatta', '2027-01-11', '2027-01-13', { effect: 'ease', areas: ['work'] })] });
    expect(readHabits(input).of(WORK_MORNING_ID)?.on(TODAY).shown.status).toBe('excused');
  });
});

describe('the light and the day', () => {
  const week = span('2027-01-04', TODAY).filter(day => isoWeekday(day) <= 5);

  it('is weighed as one habit, and hours, parts and second reports earn nothing more', () => {
    const five = week.slice(-5).map(day => covered(day));
    const plain = project(at(EVENING, five));
    expect(plain.levels?.work).toMatchObject({ brightness: 1, height: 1, contributions: [{ goalId: WORK_MORNING_ID, weight: 3, value: 1 }] });
    const more = at(EVENING, [...five, covered(TODAY, 'orders'), covered(TODAY, WHOLE_MORNING, 'again'), covered('2027-01-11', 'hull')]);
    more.evidence.push(
      ...Array.from({ length: 10 }, (_, hour) =>
        report(`late-${hour}`, `${TODAY} ${10 + hour}:00`, ['work'], { morningPart: 'hull', measure: { value: 60, unit: 'minutes', quality: 'stated' } })
      )
    );
    expect(project(more).levels?.work).toEqual(plain.levels?.work);
  });

  it('is released by the report and by nothing about the row', () => {
    const call = event('Slipway call', `${TODAY} 16:00`, `${TODAY} 16:30`, ['work']);
    const open = { ...at(`${TODAY} 11:00`, []), calendar: calendar([call]) };
    const done = { ...at(`${TODAY} 11:00`, [covered(TODAY)]), calendar: calendar([call]) };
    expect(project(open).direction.title).toBe('Work');
    expect(project(done).direction).toMatchObject({ kind: 'open', title: 'Open until 16:00' });
    // The headline is the reports' alone: take the observations away and it is the same.
    for (const input of [open, done]) expect(project({ ...input, observations: [] }).direction).toEqual(project(input).direction);
  });

  it('is one fact in the light, not two', () => {
    expect(project(at(EVENING, [covered(TODAY)])).lights.work).toEqual({ state: 'enough', refs: [`report:morning:${TODAY}:all`] });
  });
});
