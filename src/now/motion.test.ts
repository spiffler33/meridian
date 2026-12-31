/**
 * The motion contract, as numbers. Each expectation here is a line of
 * docs/meridian-2027/DESIGN.md; if one of these fails, the scene no longer
 * moves the way it was approved to.
 */

import { describe, expect, it } from 'vitest';

import {
  DELIBERATE_THRESHOLD_PX,
  EASE_AFTER_DRAG,
  EASE_AFTER_TAP,
  claimDrag,
  clampTravel,
  dragLength,
  dragTravel,
  ease,
  releaseCommits,
  settleMs,
  travelAt,
} from './motion';

/** The paper at the measuring frame: 47.7% of 852. */
const PAPER = 406.4;

describe('how long it takes', () => {
  it('opens in 425ms and closes in 375ms', () => {
    expect(settleMs(0, 1)).toBe(425);
    expect(settleMs(1, 0)).toBe(375);
  });

  it('scales with the square root of the distance left', () => {
    expect(settleMs(0.75, 1)).toBeCloseTo(425 * 0.5, 10);
    expect(settleMs(0.25, 0)).toBeCloseTo(375 * 0.5, 10);
    expect(settleMs(0.36, 1)).toBeCloseTo(425 * 0.8, 10);
  });

  it('takes no time to go nowhere', () => {
    expect(settleMs(1, 1)).toBe(0);
    expect(travelAt(1, 1, 0, EASE_AFTER_TAP)).toBe(1);
  });
});

describe('the easing', () => {
  it('is 1 − (1 − t)⁴ × (1 + k·t), with k = 4 after a tap and 1.5 after a drag', () => {
    expect(EASE_AFTER_TAP).toBe(4);
    expect(EASE_AFTER_DRAG).toBe(1.5);
    for (const k of [EASE_AFTER_TAP, EASE_AFTER_DRAG]) {
      for (const t of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
        expect(ease(t, k)).toBeCloseTo(1 - Math.pow(1 - t, 4) * (1 + k * t), 12);
      }
    }
    expect(ease(0.5, EASE_AFTER_TAP)).toBeCloseTo(0.8125, 12);
    expect(ease(0.5, EASE_AFTER_DRAG)).toBeCloseTo(0.890625, 12);
  });

  it('starts from rest after a tap and already moving after a drag', () => {
    const slope = (k: number) => ease(0.0001, k) / 0.0001;
    expect(slope(EASE_AFTER_TAP)).toBeCloseTo(0, 2);
    expect(slope(EASE_AFTER_DRAG)).toBeCloseTo(2.5, 2);
  });

  it('never goes back and never overshoots, so nothing bounces', () => {
    for (const k of [EASE_AFTER_TAP, EASE_AFTER_DRAG]) {
      let last = 0;
      for (let step = 0; step <= 1000; step += 1) {
        const at = ease(step / 1000, k);
        expect(at).toBeGreaterThanOrEqual(last);
        expect(at).toBeLessThanOrEqual(1);
        last = at;
      }
    }
  });

  it('holds its ends for a time outside the settle — a frame can be stamped before the tap', () => {
    expect(ease(-0.2, EASE_AFTER_TAP)).toBe(0);
    expect(ease(1.4, EASE_AFTER_TAP)).toBe(1);
  });
});

describe('where it is', () => {
  it('begins where it was and ends exactly there', () => {
    expect(travelAt(0, 1, 0, EASE_AFTER_TAP)).toBe(0);
    expect(travelAt(0, 1, 425, EASE_AFTER_TAP)).toBe(1);
    expect(travelAt(1, 0, 375, EASE_AFTER_TAP)).toBe(0);
  });

  it('an interruption carries on from the rendered value', () => {
    const caught = travelAt(0, 1, 120, EASE_AFTER_TAP);
    expect(caught).toBeGreaterThan(0);
    expect(caught).toBeLessThan(1);
    expect(travelAt(caught, 0, 0, EASE_AFTER_TAP)).toBeCloseTo(caught, 12);
    expect(travelAt(caught, 0, 375 * Math.sqrt(caught), EASE_AFTER_TAP)).toBe(0);
  });

  it('stays between the two positions', () => {
    expect(clampTravel(-0.3)).toBe(0);
    expect(clampTravel(1.7)).toBe(1);
    expect(clampTravel(0.42)).toBe(0.42);
  });
});

describe('what counts as a drag', () => {
  it('waits for six pixels of vertical movement', () => {
    expect(claimDrag(0, 5.9, 'open')).toBe('wait');
    expect(claimDrag(0, 6, 'open')).toBe('take');
    expect(claimDrag(0, -5.9, 'close')).toBe('wait');
    expect(claimDrag(0, -6, 'close')).toBe('take');
  });

  it('leaves the wrong direction alone', () => {
    expect(claimDrag(0, -9, 'open')).toBe('leave');
    expect(claimDrag(0, 9, 'close')).toBe('leave');
  });

  it('leaves sideways travel alone', () => {
    expect(claimDrag(-20, 8, 'open')).toBe('leave');
    expect(claimDrag(12, -8, 'close')).toBe('leave');
    // Sideways without the vertical threshold is never taken, however far it goes.
    expect(claimDrag(60, 5, 'open')).toBe('wait');
    // A little sideways is not a refusal: fingers are not rulers.
    expect(claimDrag(7, 8, 'open')).toBe('take');
  });

  it('asks for a more deliberate pull on the page itself', () => {
    expect(claimDrag(0, -8, 'close', DELIBERATE_THRESHOLD_PX)).toBe('wait');
    expect(claimDrag(0, -10, 'close', DELIBERATE_THRESHOLD_PX)).toBe('take');
  });
});

describe('following the finger', () => {
  it('is linear over 104% of the paper’s own height', () => {
    const length = dragLength(PAPER);
    expect(length).toBeCloseTo(PAPER * 1.04, 10);
    expect(dragTravel(0, length / 2, length)).toBeCloseTo(0.5, 12);
    expect(dragTravel(1, -length / 4, length)).toBeCloseTo(0.75, 12);
  });

  it('picks the paper up from where it was, and stops at the ends', () => {
    const length = dragLength(PAPER);
    expect(dragTravel(0.4, 0, length)).toBe(0.4);
    expect(dragTravel(0.9, length, length)).toBe(1);
    expect(dragTravel(0.1, -length, length)).toBe(0);
  });
});

describe('letting go', () => {
  const length = dragLength(PAPER);
  const still = { speed: 0, sinceMoveMs: 400 };

  it('commits past 82px on a full-height journal, however slowly', () => {
    expect(releaseCommits({ movedPx: 82, length, ...still })).toBe(false);
    expect(releaseCommits({ movedPx: 82.5, length, ...still })).toBe(true);
  });

  it('commits past 23% of the travel when that is shorter', () => {
    const short = dragLength(250);
    expect(0.23 * short).toBeLessThan(82);
    expect(releaseCommits({ movedPx: 0.23 * short - 0.5, length: short, ...still })).toBe(false);
    expect(releaseCommits({ movedPx: 0.23 * short + 0.5, length: short, ...still })).toBe(true);
  });

  it('commits a flick: over 12px, faster than 0.36px/ms, within 95ms', () => {
    const flick = { movedPx: 13, length, speed: 0.37, sinceMoveMs: 94 };
    expect(releaseCommits(flick)).toBe(true);
    expect(releaseCommits({ ...flick, movedPx: 12 })).toBe(false);
    expect(releaseCommits({ ...flick, speed: 0.36 })).toBe(false);
    expect(releaseCommits({ ...flick, sinceMoveMs: 95 })).toBe(false);
  });

  it('settles back from a short slow drag, or a flick the other way', () => {
    expect(releaseCommits({ movedPx: 40, length, speed: 0.1, sinceMoveMs: 10 })).toBe(false);
    expect(releaseCommits({ movedPx: 40, length, speed: -2, sinceMoveMs: 4 })).toBe(false);
  });
});
