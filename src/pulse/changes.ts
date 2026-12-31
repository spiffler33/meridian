/**
 * One nudge, for the few places that show what capture writes.
 *
 * A note can be saved from the sheet while the Pulse page is open underneath
 * it, and a kept recording can be settled in either. Neither knows about the
 * other, so whoever writes says so here and whoever is on screen reads again.
 *
 * It carries nothing: no note, no id, no reason. The store is the answer, and a
 * listener that trusted a payload would be a second copy of it.
 */

type Listener = () => void;

const listeners = new Set<Listener>();

/** Returns the unsubscribe. */
export function onCaptureChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function announceCaptureChanged(): void {
  for (const listener of Array.from(listeners)) listener();
}
