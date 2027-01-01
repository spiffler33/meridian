/**
 * From how an area stands to how its light is drawn.
 */

import { describe, expect, it } from 'vitest';

import type { LightLevel } from '../direction/habitTypes';
import { atLevel, radiance } from './levels';
import { LIGHT_BANDS } from './viewModel';
import type { LightVM } from './viewModel';

const light: LightVM = {
  area: 'health',
  label: 'Health',
  color: '#158555',
  state: 'some',
  tall: LIGHT_BANDS.some,
  ariaLabel: 'Health, some evidence this week',
};

const level = (brightness: number, height = 0.5): LightLevel => ({ brightness, height, weighted: true, contributions: [] });

describe('a light with no level', () => {
  it('is exactly the light it was', () => {
    expect(atLevel(light, undefined)).toBe(light);
  });
});

describe('a light with one', () => {
  it('stands between the two ends the bands always had', () => {
    expect(atLevel(light, level(0.65, 0)).tall).toBe(LIGHT_BANDS.unknown);
    expect(atLevel(light, level(0.65, 1)).tall).toBe(LIGHT_BANDS.enough);
    expect(atLevel(light, level(0.65, 7)).tall).toBe(LIGHT_BANDS.enough);
  });

  it('is the approved drawing at the neutral brightness, and at no other', () => {
    const { lit } = atLevel(light, level(0.65));
    expect(lit).toBeCloseTo(0.5, 10);
    expect(radiance(0.5)).toEqual({ pale: 0, bloom: 0 });
  });

  it('is at its palest on the floor and its most radiant at full', () => {
    expect(radiance(atLevel(light, level(0.3)).lit ?? NaN)).toEqual({ pale: 1, bloom: 0 });
    expect(radiance(atLevel(light, level(1)).lit ?? NaN)).toEqual({ pale: 0, bloom: 1 });
    // The brief's own example: 84.44%, and 92.22% after the third session.
    const two = radiance(atLevel(light, level(0.8444)).lit ?? NaN).bloom;
    const three = radiance(atLevel(light, level(0.9222)).lit ?? NaN).bloom;
    expect(two).toBeGreaterThan(0);
    expect(three).toBeGreaterThan(two);
  });

  it('keeps its words, its colour and its place, whatever the level', () => {
    for (const drawn of [atLevel(light, level(0.3, 0)), atLevel(light, level(1, 1))]) {
      expect(drawn).toMatchObject({ area: 'health', label: 'Health', color: '#158555', state: 'some', ariaLabel: light.ariaLabel });
    }
  });

  it('is never dark and never missing, even when the level cannot be read', () => {
    const drawn = atLevel(light, level(NaN, NaN));
    expect(drawn.tall).toBeGreaterThanOrEqual(LIGHT_BANDS.unknown);
    expect(drawn.lit).toBeCloseTo(0.5, 10);
  });
});
