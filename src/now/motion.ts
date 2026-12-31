/**
 * The arithmetic of the few hundred milliseconds in which the lake becomes the
 * Field Journal (docs/meridian-2027/DESIGN.md, "Motion contract").
 *
 * Pure: no DOM, no clock, no React. `travel` is the one value everything in
 * the scene is drawn from — 0 is Lakeside at rest, 1 is the journal open — and
 * every number in this file is the approved one. `motion.test.ts` pins them.
 */

// ── Settling ────────────────────────────────────────────────────────────────

/** The whole way up, and the whole way down. A shorter distance takes less. */
export const OPEN_MS = 425;
export const CLOSE_MS = 375;

/**
 * How much the motion eases in. After a tap the scene starts from rest, so the
 * curve does too (its slope at the start is 4 − k, which is zero at 4). After a
 * drag it is already moving, so it carries on.
 */
export const EASE_AFTER_TAP = 4;
export const EASE_AFTER_DRAG = 1.5;

/** Closer than this is already there. */
export const SETTLED_WITHIN = 0.001;

export function clampTravel(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** How long a settle takes: the full time, scaled by the root of the distance left. */
export function settleMs(from: number, to: number): number {
  return (to > from ? OPEN_MS : CLOSE_MS) * Math.sqrt(Math.abs(to - from));
}

/** The easing, over normalised time. Monotonic: it never overshoots, so nothing bounces. */
export function ease(t: number, k: number): number {
  const at = clampTravel(t);
  return 1 - (1 - at) ** 4 * (1 + k * at);
}

/** Where a settle that began at `from` is after `elapsedMs`. Exactly `to` once its time is up. */
export function travelAt(from: number, to: number, elapsedMs: number, k: number): number {
  const length = settleMs(from, to);
  if (length <= 0 || elapsedMs >= length) return to;
  return clampTravel(from + (to - from) * ease(elapsedMs / length, k));
}

// ── Dragging ────────────────────────────────────────────────────────────────

/** Which way a surface's drag goes: the pill opens, the paper closes. */
export type DragToward = 'open' | 'close';

/** The paper hides 104% of its own height below the frame, so that is the distance a finger covers. */
export const PAPER_SPAN = 1.04;

/** Movement before a press becomes a drag. */
export const DRAG_THRESHOLD_PX = 6;

/**
 * The same, for a drag that starts on the journal's own scrolling page. That
 * surface already has a meaning for vertical movement, so pulling it shut has
 * to be deliberate.
 */
export const DELIBERATE_THRESHOLD_PX = 10;

export const COMMIT_PX = 82;
export const COMMIT_FRACTION = 0.23;
export const FLICK_MIN_PX = 12;
export const FLICK_PX_PER_MS = 0.36;
export const FLICK_WITHIN_MS = 95;

/** The distance, in pixels of finger, between the two positions. */
export function dragLength(paperHeight: number): number {
  return Math.max(1, paperHeight * PAPER_SPAN);
}

/**
 * What to make of a press that has moved. `right` and `up` are from where it
 * began. Until it has moved vertically by the threshold it says nothing; then
 * mostly-sideways, or away from where this surface goes, is somebody else's
 * gesture and is left alone for good.
 */
export function claimDrag(
  right: number,
  up: number,
  toward: DragToward,
  thresholdPx: number = DRAG_THRESHOLD_PX
): 'wait' | 'take' | 'leave' {
  if (Math.abs(up) < thresholdPx) return 'wait';
  if (Math.abs(right) > Math.abs(up)) return 'leave';
  return (toward === 'open') === up > 0 ? 'take' : 'leave';
}

/** The scene under the finger: linear, from wherever it was when it was picked up. */
export function dragTravel(from: number, up: number, length: number): number {
  return clampTravel(from + up / length);
}

export interface Release {
  /** How far the finger went the right way, in pixels. */
  movedPx: number;
  /** The whole distance, from `dragLength`. */
  length: number;
  /** Speed of the last movement the right way, px per ms. */
  speed: number;
  /** How long ago that movement was. A finger that stopped is not flicking. */
  sinceMoveMs: number;
}

/** Whether letting go here means going there: far enough, or a flick. */
export function releaseCommits({ movedPx, length, speed, sinceMoveMs }: Release): boolean {
  if (movedPx > Math.min(COMMIT_PX, COMMIT_FRACTION * length)) return true;
  return movedPx > FLICK_MIN_PX && sinceMoveMs < FLICK_WITHIN_MS && speed > FLICK_PX_PER_MS;
}
