/**
 * One ring on the water, for one thing newly confirmed.
 *
 * It is asked for by the command that did the confirming, once its write has
 * landed, and by nothing else. That is the whole of why it is a call and not
 * something worked out from the light: a light also changes when another
 * device's journal arrives, when the app is opened, when a note is replayed
 * and when something is taken back, and none of those is the owner having just
 * done something.
 *
 *   await habits.check(goalId, day);
 *   rippleArea(area, `${day} ${goalId}`);
 *
 * Nothing is kept here. If the lake is not on the screen nobody hears it, and
 * it does not play later. If the lake is there but a sheet is over it, the
 * lights hold the ring until they can be seen (Lights.tsx), and several things
 * confirmed in one area under one sheet are still one ring.
 */

import type { Area } from '../direction/types';

/** Called with what was confirmed, or with what has been taken back. */
type Hears = (told: { area: Area; what: string; standing: boolean }) => void;

const lakes = new Set<Hears>();

function tell(area: Area, what: string, standing: boolean): void {
  for (const hears of Array.from(lakes)) hears({ area, what, standing });
}

/**
 * Something in this area has just been newly confirmed, here, by the owner.
 * `what` names it, so that taking it back takes back that one and no other.
 */
export function rippleArea(area: Area, what = ''): void {
  tell(area, what, true);
}

/**
 * It was taken back. If its ring is still waiting to be seen — an undo while
 * the sheet was over the lake — there is none. One that has played is not
 * recalled, and taking something back never makes a ring of its own.
 */
export function stillArea(area: Area, what = ''): void {
  tell(area, what, false);
}

/** For the lights. Returns the undoing of it. */
export function onRipple(hears: Hears): () => void {
  lakes.add(hears);
  return () => {
    lakes.delete(hears);
  };
}
