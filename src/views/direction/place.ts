/**
 * Where the owner was on the page.
 *
 * The doors to the older tools are at the foot of a long page. Without this,
 * going through one opens the next view as far down as this one was scrolled,
 * and coming Back lands at the top of this one, a page away from the door.
 *
 * The place is kept in the history entry being left, beside the open layers
 * (`lib/layers`) and for the same reason: Back returns to that entry, and it
 * still knows. Nothing else is remembered, and nothing outlives the entry.
 */

const KEY = 'directionY';

type EntryState = Record<string, unknown>;

function entryState(): EntryState {
  const state: unknown = window.history.state;
  return typeof state === 'object' && state !== null ? (state as EntryState) : {};
}

/** Call on the way out, before the view changes. The next view starts at its own top. */
export function rememberPlace(): void {
  // Everything already on the entry stays on it: the open layers live there too.
  window.history.replaceState({ ...entryState(), [KEY]: window.scrollY }, '');
  window.scrollTo(0, 0);
}

/** Call once the page is drawn. Does nothing on a page arrived at any other way than Back. */
export function returnToPlace(): void {
  const { [KEY]: place, ...rest } = entryState();
  if (typeof place !== 'number') return;
  // Used up: a later reload should keep the owner where they are then, not here.
  window.history.replaceState(rest, '');
  window.scrollTo(0, place);
}
