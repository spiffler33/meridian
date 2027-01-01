/**
 * The goal editor in the harness and the scene tests: Direction's in-memory
 * gateway, holding the same invented habits as a `HabitFixture`, and telling it
 * when one of them has been added, changed or removed.
 */

import { askOf, habitTitle, isHabit, sourcesOf } from '../../direction/habits';
import { UNIT_DAYS } from '../../direction/habitTypes';
import type { Goal } from '../../direction/types';
import type { FakeGateway } from '../../views/direction/fakeGateway';
import { createFakeGateway, seedGoal } from '../../views/direction/fakeGateway';
import { asksWords } from '../../views/direction/goalForm';
import { WHOLE } from '../../views/direction/morning';
import type { FixtureGoal, HabitFixture, HabitFixtureOptions } from './habitFixture';
import { byHand } from './habitFixture';
import { LENS, SENTENCES } from './habitScenarios';
import { isMorning } from '../morning';

/** What an invented habit would be, were it kept. */
function goalOf({ id, area, title, kind = 'target', importance, per = 'day', unit = UNIT_DAYS, of = 1, asked }: FixtureGoal): Goal {
  const parts: Partial<Goal> =
    kind === 'ceiling'
      ? { limit: { max: of, per, unit } }
      : kind === 'outcome'
        ? { outcome: true }
        : kind === 'target'
          ? { cadence: { count: of, per, unit } }
          : { sources: { manual: true, pulse: 'ask' } };
  return seedGoal({
    id,
    area,
    text: title,
    kind: kind === 'ceiling' ? 'limit' : 'wish',
    ...(importance === undefined ? {} : { importance }),
    ...(asked === undefined ? {} : { days: [...asked] }),
    ...parts,
  });
}

/** And back, for the fixture's own arithmetic. */
function fixtureOf(goal: Goal): FixtureGoal {
  const ask = askOf(goal);
  return {
    id: goal.id,
    area: goal.area,
    title: habitTitle(goal),
    kind: ask.kind,
    importance: goal.importance,
    cadenceWords: asksWords(goal),
    ...(ask.kind === 'target' ? { per: ask.per, unit: ask.unit, of: ask.count } : {}),
    ...(ask.kind === 'ceiling' ? { per: ask.per, unit: ask.unit, of: ask.max } : {}),
    ...(goal.days === undefined ? {} : { asked: goal.days }),
    manual: sourcesOf(goal).manual,
  };
}

export function createHabitGateway(habits: HabitFixture, options: HabitFixtureOptions, at = '10:15'): FakeGateway {
  const kept = options.goals.filter(goal => !isMorning({ goalId: goal.id }));
  const morning = options.goals.find(goal => isMorning({ goalId: goal.id }));
  const sentences = Object.entries(SENTENCES).flatMap(([area, said]) =>
    said.map(({ goalId, text }) => seedGoal({ id: goalId, area: area as Goal['area'], text, kind: 'wish' }))
  );
  const gateway = createFakeGateway({
    nowMs: Date.parse(`${options.today}T${at}:00+08:00`),
    timeZone: 'Asia/Singapore',
    goals: [...kept.map(goalOf), ...sentences],
    workMorning: morning === undefined ? null : LENS,
    oldHabits: [
      { id: 'old-oars', label: 'Oars out' },
      { id: 'old-log', label: 'Wrote the log' },
    ],
  });
  const before = new Map(kept.map(goal => [goal.id, JSON.stringify(goalOf(goal))]));
  gateway.subscribe(() => {
    void gateway.load().then(({ profile, morning: cover }) => {
      if (morning !== undefined && cover !== null) {
        const have = cover.covered.filter(part => part !== WHOLE).length;
        const of = LENS.parts.length;
        habits.partly(morning.id, have > 0 && have < of ? { have, of, unit: 'parts' } : null);
        if (have === of) habits.arrive(byHand(morning.id, options.today, 'done', 'You said it was covered'));
      }
      // One nobody has touched goes on being exactly the one it was.
      habits.keep(
        [...(morning === undefined ? [] : [morning]), ...profile.goals.filter(isHabit).map(goal => {
          const untouched = before.get(goal.id) === JSON.stringify(goal);
          return (untouched ? options.goals.find(one => one.id === goal.id) : undefined) ?? fixtureOf(goal);
        })]
      );
    });
  });
  return gateway;
}
