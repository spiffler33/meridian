/**
 * Layers — things that open over a view and that Back should close.
 *
 * The Field Journal, a light's detail sheet, the Pulse capture sheet: each is a
 * position of the current view rather than a place of its own, so none of them
 * gets a route. But the owner's thumb expects Back to fold whatever is on top,
 * and a reload should not lose their place. Both come from the same decision:
 * **`history.state` is the record of what is open.**
 *
 * Opening a layer pushes exactly one history entry whose state lists the open
 * layers. Back pops it. Closing from the interface is `history.back()`, so the
 * entry that opening created is the one that closing removes — the stack never
 * grows a stranded entry, and never one per gesture frame.
 *
 * Navigating to another view writes a new entry with no layers in it; coming
 * Back from that view lands on the entry that still says the journal was open,
 * and it is. That is "return to the same view and position" for free.
 *
 * Layer ids are plain strings chosen by their owners: `journal`, `pulse`,
 * `sheet:why`, `sheet:light:health`.
 */

type Listener = () => void;

const listeners = new Set<Listener>();

/** Ids whose close has been requested and whose `popstate` has not arrived yet. */
const closing = new Set<string>();

/** Ids asked to open while their own close was still in flight. */
const reopen: string[] = [];

/** How many `history.back()` calls are still on their way to a `popstate`. */
let pendingBacks = 0;

const EMPTY: readonly string[] = Object.freeze([]);

let snapshot: readonly string[] = EMPTY;
let wired = false;

function stateLayers(): string[] {
  if (typeof window === 'undefined') return [];
  const state = window.history.state as { layers?: unknown } | null;
  if (state === null || typeof state !== 'object' || !Array.isArray(state.layers)) return [];
  return state.layers.filter((entry): entry is string => typeof entry === 'string');
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/** Recompute what is open. Returns whether it changed. */
function refresh(): boolean {
  const next = stateLayers().filter(id => !closing.has(id));
  if (sameList(next, snapshot)) return false;
  snapshot = next.length === 0 ? EMPTY : Object.freeze(next);
  return true;
}

function emit(): void {
  for (const listener of Array.from(listeners)) listener();
}

function onHistoryMoved(): void {
  if (pendingBacks > 0) pendingBacks -= 1;
  // Whatever the browser now says is open is the truth; a close that was in
  // flight has either landed or been overtaken.
  if (pendingBacks === 0) closing.clear();
  const changed = refresh();
  if (pendingBacks === 0 && reopen.length > 0) {
    const queued = reopen.splice(0, reopen.length);
    for (const id of queued) openLayer(id);
  }
  if (changed) emit();
}

function wire(): void {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  window.addEventListener('popstate', onHistoryMoved);
  // A view change writes the hash, which is a new entry with no layers in it.
  // Not every engine reports that as a popstate.
  window.addEventListener('hashchange', () => {
    if (refresh()) emit();
  });
  refresh();
}

/** The open layers, bottom to top. Referentially stable between changes. */
export function openLayers(): readonly string[] {
  wire();
  return snapshot;
}

export function isLayerOpen(id: string): boolean {
  return openLayers().includes(id);
}

export function subscribeLayers(listener: Listener): () => void {
  wire();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Open a layer. One history entry, however the open was gestured. */
export function openLayer(id: string): void {
  wire();
  if (closing.has(id)) {
    // Its own close is still travelling. Pushing now would be undone by that
    // Back, so wait for it to land.
    if (!reopen.includes(id)) reopen.push(id);
    return;
  }
  const layers = stateLayers();
  if (layers.includes(id)) return;
  const base = (window.history.state as Record<string, unknown> | null) ?? {};
  window.history.pushState({ ...base, layers: [...layers, id] }, '');
  if (refresh()) emit();
}

/**
 * Close a layer, and everything above it.
 *
 * The interface reads it as closed immediately; the history entry is removed
 * by the Back this issues, which arrives a moment later.
 */
export function closeLayer(id: string): void {
  wire();
  const cancelled = reopen.indexOf(id);
  if (cancelled !== -1) reopen.splice(cancelled, 1);
  if (closing.has(id)) return;
  const layers = stateLayers();
  const at = layers.indexOf(id);
  if (at === -1) return;
  const count = layers.length - at;
  for (const layer of layers.slice(at)) closing.add(layer);
  pendingBacks += 1;
  window.history.go(-count);
  if (refresh()) emit();
}

/** Close whatever is on top. Returns false when nothing was open. */
export function closeTopLayer(): boolean {
  const layers = openLayers();
  if (layers.length === 0) return false;
  closeLayer(layers[layers.length - 1]);
  return true;
}

/** Test seam: forget everything. The history itself is the test's to reset. */
export function resetLayersForTest(): void {
  closing.clear();
  reopen.splice(0, reopen.length);
  pendingBacks = 0;
  snapshot = EMPTY;
  refresh();
}
