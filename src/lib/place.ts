/**
 * Where the owner was on a page.
 *
 * The five destinations are at the foot of every page, at whatever depth it has
 * been scrolled to. Without this, going somewhere opens it as far down as the
 * last page happened to be, and coming Back lands at the top of a page that was
 * left halfway.
 *
 * The place is kept in the page's own history entry, beside the open layers
 * (`lib/layers`) and for the same reason: Back and Forward return to that entry
 * and a reload stays on it, and it still knows. It is written whenever the page
 * comes to rest and not on the way out, because most ways out are the browser's
 * and by the time one is heard of the entry has already changed.
 *
 * The browser keeps places of its own, and is asked not to. It puts one back at
 * the moment the address changes, when what is on the screen is still the last
 * page.
 */

const KEY = 'place';

/** How long the page must have been still. Also what keeps Safari from counting: it refuses a hundred writes in thirty seconds. */
const AT_REST_MS = 150;

/** How long a page that is still being read in is given to become what it was. */
const PATIENCE_MS = 2_000;

/** What the owner does to take the page over. From then on, where it stands is their business. */
const TAKEN_OVER = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

interface Place {
  /** How far down. */
  y: number;
  /** How tall the whole page was when it was there. */
  tall: number;
}

type EntryState = Record<string, unknown>;

/** A page is on its way back to its place, so where it is now is nobody's choice and is not written down. */
let returning = false;
let atRest: number | undefined;

function entryState(): EntryState {
  const state: unknown = window.history.state;
  return typeof state === 'object' && state !== null ? (state as EntryState) : {};
}

function placeIn(state: EntryState): Place | null {
  const place = state[KEY] as Partial<Place> | undefined;
  return typeof place?.y === 'number' && typeof place.tall === 'number' ? { y: place.y, tall: place.tall } : null;
}

const height = () => document.documentElement.scrollHeight;

/** Write down where the page is, on its own entry. */
function mark(): void {
  window.clearTimeout(atRest);
  if (returning) return;
  // Everything else on the entry stays on it: the open layers live there too.
  const state = { ...entryState() };
  const y = Math.round(window.scrollY);
  if (y === (placeIn(state)?.y ?? 0)) return;
  // The top is where a page opens anyway, and is not worth a word.
  if (y === 0) delete state[KEY];
  else state[KEY] = { y, tall: height() } satisfies Place;
  try {
    window.history.replaceState(state, '');
  } catch {
    // Refused for having been asked too often. The place before this one stands.
  }
}

/** To the top of the page. Nothing is asked of a page that is already there. */
export function toTop(): void {
  if (window.scrollY !== 0) window.scrollTo(0, 0);
}

/**
 * Call when the app itself goes to another page, before the address changes: the
 * entry being left is told where it was, and the next page starts at its own
 * top. Both happen inside the same tap, so nobody sees the old page move.
 */
export function leavePlace(): void {
  mark();
  toTop();
}

/** Keep the entry told where its page is, for as long as the app is up. Returns the way to stop. */
export function keepPlaces(): () => void {
  const browsers = window.history.scrollRestoration;
  window.history.scrollRestoration = 'manual';
  const moved = () => {
    window.clearTimeout(atRest);
    atRest = window.setTimeout(mark, AT_REST_MS);
  };
  // Another entry now. What was about to be written was about the last one.
  const left = () => window.clearTimeout(atRest);
  window.addEventListener('scroll', moved, { passive: true });
  window.addEventListener('popstate', left);
  return () => {
    window.history.scrollRestoration = browsers;
    window.removeEventListener('scroll', moved);
    window.removeEventListener('popstate', left);
    window.clearTimeout(atRest);
  };
}

/**
 * Call once the page arrived at has been drawn. Puts it back where its entry
 * says it was, and answers with the way to call that off; null when the entry
 * says nothing, and then nothing has been moved.
 *
 * A page is often one line tall until its records have been read, and then the
 * place does not exist yet; and a section that is read in above it afterwards
 * carries it further down than it was. So the page is put there, and put there
 * again, until it is as tall as it was. That is given a moment, and ends the
 * instant the owner touches anything.
 */
export function returnToPlace(): (() => void) | null {
  const place = placeIn(entryState());
  if (place === null) return null;

  const put = (): boolean => {
    const reaches = height() - window.innerHeight >= place.y;
    if (reaches) window.scrollTo(0, place.y);
    return reaches && height() >= place.tall;
  };
  if (put() || typeof ResizeObserver === 'undefined') return () => undefined;

  returning = true;
  const waiting = new AbortController();
  const stop = () => waiting.abort();
  const growing = new ResizeObserver(() => {
    if (put()) stop();
  });
  const timer = window.setTimeout(stop, PATIENCE_MS);
  waiting.signal.addEventListener('abort', () => {
    returning = false;
    window.clearTimeout(timer);
    growing.disconnect();
  });
  growing.observe(document.body);
  for (const kind of TAKEN_OVER) {
    window.addEventListener(kind, stop, { passive: true, capture: true, signal: waiting.signal });
  }
  return stop;
}
