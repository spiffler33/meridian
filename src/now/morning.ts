/**
 * The work morning's own row in the Work light.
 *
 * It is a habit summary like any other, under a name nobody's goal can have: its
 * circle covers the whole morning, and its month is the mornings that were
 * covered. What is different about it is here. It is set up in Direction and is
 * not a goal to be edited; there is no saying that it was not done; and once it
 * is covered there is nothing more to say, because a covered morning is the
 * whole of it.
 */

import { createContext } from 'react';

import { WORK_MORNING_ID } from '../direction';
import type { HabitSummary } from '../direction/habitTypes';
import type { DirectionGateway } from '../views/direction/gateway';

export function isMorning({ goalId }: Pick<HabitSummary, 'goalId'>): boolean {
  return goalId === WORK_MORNING_ID;
}

/** Direction's door to the store, for what a light's sheet changes that is not a habit's day. Null where there is none. */
export const GatewayContext = createContext<DirectionGateway | null>(null);
