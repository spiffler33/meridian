/**
 * The layer the goal editor opens on over the lake, and back again: either a new
 * one for an area, or one that is there already. It begins with `sheet:` like
 * every other, so what is being typed in it is never reloaded away
 * (lib/quietReload.ts).
 */

import { AREAS } from '../direction/types';
import type { Area } from '../direction/types';

const ADD = 'sheet:goal:add:';
const EDIT = 'sheet:goal:edit:';
const COUNT = 'sheet:goal:count:';

export const addGoalLayer = (area: Area) => `${ADD}${area}`;
export const editGoalLayer = (goalId: string) => `${EDIT}${goalId}`;
/** A sentence, opened to make a habit of it. */
export const countGoalLayer = (goalId: string) => `${COUNT}${goalId}`;

export type GoalAsked =
  | { layer: string; kind: 'add'; area: Area }
  | { layer: string; kind: 'edit' | 'count'; goalId: string };

/** What the editor is open on, if it is. */
export function openGoal(layers: readonly string[]): GoalAsked | null {
  for (const layer of layers) {
    if (layer.startsWith(ADD)) {
      const area = AREAS.find(known => known === layer.slice(ADD.length));
      if (area !== undefined) return { layer, kind: 'add', area };
    }
    if (layer.startsWith(EDIT)) return { layer, kind: 'edit', goalId: layer.slice(EDIT.length) };
    if (layer.startsWith(COUNT)) return { layer, kind: 'count', goalId: layer.slice(COUNT.length) };
  }
  return null;
}
