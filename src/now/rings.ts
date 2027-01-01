/**
 * The rings on the water, and which of them may be seen yet.
 *
 * A ring answers something the owner has just done, so it is worth nothing
 * behind a sheet. One asked for while the lake is covered waits, and goes out
 * when the cover comes off; several things in one area under one cover are one
 * ring. In the Field Journal the lights stand above the paper, nothing covers
 * them, and a ring goes out at once.
 *
 * Pure: what happened in, what to draw out. `Lights.tsx` is the one user.
 */

import type { Area } from '../direction/types';

export type Ring = {
  id: number;
  area: Area;
  /** What it is for, while it waits. A ring with nothing left to be for is not drawn. */
  what: readonly string[];
  waiting: boolean;
};

export type Water = {
  /** Whether something is drawn over the lake. */
  covered: boolean;
  rings: readonly Ring[];
  /** How many there have ever been, which is the next one's id. */
  count: number;
};

export function stillWater(covered: boolean): Water {
  return { covered, rings: [], count: 0 };
}

/** Something was newly confirmed. */
export function confirmed(water: Water, area: Area, what: string): Water {
  const held = water.covered ? water.rings.find(ring => ring.waiting && ring.area === area) : undefined;
  if (held === undefined) {
    const ring: Ring = { id: water.count, area, what: [what], waiting: water.covered };
    return { ...water, rings: [...water.rings, ring], count: water.count + 1 };
  }
  if (held.what.includes(what)) return water;
  const rings = water.rings.map(ring => (ring === held ? { ...ring, what: [...ring.what, what] } : ring));
  return { ...water, rings };
}

/** It was taken back. Only a ring nobody has seen can still be called off. */
export function takenBack(water: Water, area: Area, what: string): Water {
  const held = water.rings.find(ring => ring.waiting && ring.area === area && ring.what.includes(what));
  if (held === undefined) return water;
  const left = held.what.filter(item => item !== what);
  const rings =
    left.length === 0
      ? water.rings.filter(ring => ring !== held)
      : water.rings.map(ring => (ring === held ? { ...ring, what: left } : ring));
  return { ...water, rings };
}

/** A sheet has come over the lake, or gone from it. What was waiting goes out; what was playing is left to finish. */
export function coveredNow(water: Water, covered: boolean): Water {
  if (covered === water.covered) return water;
  const rings = covered ? water.rings : water.rings.map(ring => (ring.waiting ? { ...ring, waiting: false } : ring));
  return { ...water, covered, rings };
}

/** One has gone all the way out. */
export function played(water: Water, id: number): Water {
  return { ...water, rings: water.rings.filter(ring => ring.id !== id) };
}
