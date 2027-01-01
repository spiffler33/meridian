/**
 * Invented habits and invented days, for the tests of the habit engine. Nothing
 * in the app imports this file.
 */

import { goal, input, profile, sgt } from './fixtures';
import { manualObservationId, pulseObservationId } from './habitTypes';
import type { Observation, ObservationState } from './habitTypes';
import { readHabits } from './habits';
import type { Habit, HabitBook } from './habits';
import { addDays } from './time';
import type { Area, Goal, ProjectionInput } from './types';

/** A goal with the sources a habit made in the app has. */
export function habit(name: string, overrides: Partial<Goal> = {}, area: Area = 'health'): Goal {
  return goal(name, area, { name, sources: { manual: true, pulse: 'direct' }, ...overrides });
}

export function tap(goalId: string, day: string, state: ObservationState = 'done', time = '20:00'): Observation {
  return { id: manualObservationId(goalId, day), goalId, day, state, source: 'manual', assertedAtMs: sgt(`${day} ${time}`) };
}

export function note(pulseId: string, goalId: string, day: string, more: Partial<Observation> = {}): Observation {
  return {
    id: pulseObservationId(pulseId, goalId, day),
    goalId,
    day,
    state: 'done',
    source: 'pulse',
    sourceRef: `pulse:${pulseId}`,
    revision: 'r1',
    assertedAtMs: sgt(`${day} 08:14`),
    ...more,
  };
}

/** Every day from one to another, both included. */
export function span(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

export function moment(now: string, goals: Goal[], observations: Observation[], more: Partial<ProjectionInput> = {}): ProjectionInput {
  return input(now, { profile: profile({ goals }), observations, ...more });
}

/** One habit and the book it is read from. */
export function read(now: string, one: Goal, observations: Observation[], weekStart?: number): { habit: Habit; book: HabitBook } {
  const owner = profile({ goals: [one] });
  if (weekStart !== undefined) owner.preferences.weekStart = weekStart;
  const book = readHabits({ nowMs: sgt(now), profile: owner, observations });
  return { book, habit: book.habits[0] };
}
