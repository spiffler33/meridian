/**
 * The layer a habit's own sheet opens on, and back again.
 *
 * It sits above whatever it was opened from — a light's sheet, the journal, the
 * Year page — so Back closes it and leaves that as it was. It begins with
 * `sheet:` like every other, which is what keeps a waiting update from reloading
 * the page under it (lib/quietReload.ts).
 *
 * Opened on a month of its own, the month is in the id, and so a reload and a
 * Back both come to that month again.
 */

import { openLayer } from '../lib/layers';

const PRESENT = 'sheet:habit:';
const ON = 'sheet:habit-on:';
/** `2026-11`, which comes first because a goal's id can hold anything. */
const MONTH_LENGTH = 7;

export interface OpenHabit {
  layer: string;
  goalId: string;
  /** The month it was opened on, or null for the present one. */
  month: string | null;
}

export function habitLayer(goalId: string): string {
  return `${PRESENT}${goalId}`;
}

/** Open a habit's sheet on one month, `YYYY-MM`. Call it from the tap itself. */
export function openHabitOn(goalId: string, month: string): void {
  openLayer(`${ON}${month}:${goalId}`);
}

/** The habit whose sheet is open, if one is. */
export function habitOpen(layers: readonly string[]): OpenHabit | null {
  for (const layer of layers) {
    if (layer.startsWith(PRESENT)) return { layer, goalId: layer.slice(PRESENT.length), month: null };
    if (layer.startsWith(ON)) {
      const rest = layer.slice(ON.length);
      return { layer, goalId: rest.slice(MONTH_LENGTH + 1), month: rest.slice(0, MONTH_LENGTH) };
    }
  }
  return null;
}

/** Only which habit it is, whatever month it is on. */
export function openHabit(layers: readonly string[]): string | null {
  return habitOpen(layers)?.goalId ?? null;
}
