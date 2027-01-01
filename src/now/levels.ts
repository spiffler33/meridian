/**
 * How a light is drawn, from how its area stands.
 *
 * The projection's `levels` are hidden quantities: they say how bright and how
 * tall, they are never printed, and they never touch the words in a light's
 * accessible name, which stay the state's. Where there is no level — a build or
 * a fixture that supplies none — a light is drawn at its state's band, exactly
 * as it was approved.
 *
 * The approved drawing is also the middle of the range. An area nothing is
 * weighted in stands at the neutral brightness, and that is the light the
 * specimen has: below it a light is a little paler, above it a little more
 * radiant, and at neither end is it a different light.
 */

import { BRIGHTNESS_FLOOR, BRIGHTNESS_NEUTRAL } from '../direction/habitTypes';
import type { LightLevel } from '../direction/habitTypes';
import { LIGHT_BANDS } from './viewModel';
import type { LightVM } from './viewModel';

/** A quantity that could not be worked out draws the middle, never nothing. */
function bounded(value: number, otherwise: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : otherwise;
}

/** The same light, drawn at this level. The bands' own ends are its ends, so it can never leave the water it stands in. */
export function atLevel(light: LightVM, level: LightLevel | undefined): LightVM {
  if (level === undefined) return light;
  const { unknown: lowest, enough: tallest } = LIGHT_BANDS;
  const lit = (bounded(level.brightness, BRIGHTNESS_NEUTRAL) - BRIGHTNESS_FLOOR) / (1 - BRIGHTNESS_FLOOR);
  return {
    ...light,
    tall: lowest + (tallest - lowest) * bounded(level.height, 0.5),
    lit: bounded(lit, 0.5),
  };
}

/** How much paler than the approved drawing, and how much more radiant: 0 … 1, and never both. */
export function radiance(lit: number): { pale: number; bloom: number } {
  return { pale: Math.max(0, 1 - 2 * lit), bloom: Math.max(0, 2 * lit - 1) };
}
