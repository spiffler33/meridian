/**
 * Navigation Hook
 *
 * Manages the current view and selected date.
 * Uses URL hash for state (allows browser back/forward).
 *
 * A plain launch — no hash at all — lands on Now. Every explicit route that
 * existed before Now did still names the view it always named.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import type { ReadSurface, ViewType } from '../types';
import { addDays, getToday } from '../utils/dates';

/** Where the Read view is pointed: a surface, plus the item path inside it. */
export interface ReadRoute {
  surface: ReadSurface;
  item: string[];
}

interface NavigationState {
  view: ViewType;
  selectedDate: string;
  selectedYear: number;
  read: ReadRoute;
  /**
   * How the address should be brought into line with this state.
   *
   * `replace` — the state was READ from the address (a launch, Back, Forward,
   * a pasted link) or is the same place restated (the day rolled over). The
   * address is tidied in place. Writing a new entry here is how Back becomes a
   * trap: the short form the owner arrived on is rewritten to its long form as
   * a NEW entry, Back returns to the short form, and it is rewritten again.
   *
   * `push` — the app itself moved, and that is a step Back should undo.
   */
  write: 'replace' | 'push';
}

interface UseNavigationReturn extends Omit<NavigationState, 'write'> {
  setView: (view: ViewType) => void;
  setSelectedDate: (date: string) => void;
  setSelectedYear: (year: number) => void;
  goToToday: () => void;
  goToPreviousDay: () => void;
  goToNextDay: () => void;
  goToPreviousWeek: () => void;
  goToNextWeek: () => void;
  setReadSurface: (surface: ReadSurface) => void;
  setReadRoute: (surface: ReadSurface, item: string[]) => void;
}

const VALID_VIEWS: ViewType[] = [
  'now',
  'direction',
  'tower',
  'pulse',
  'habits',
  'year',
  'read',
  'settings',
];

/** Where a launch with nothing in the address lands, and what `0` returns to. */
export const DEFAULT_VIEW: ViewType = 'now';
const READ_SURFACES: ReadSurface[] = ['brief', 'tape', 'chart', 'canon', 'essay', 'library', 'raw'];
const DEFAULT_READ: ReadRoute = { surface: 'tape', item: [] };

/** A segment that is not valid percent-encoding is a segment, not a crash. */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * The Read view addresses itself with a path-shaped hash — `#/read/tape/<id>`,
 * `#/read/canon/<doc>/<day>` — rather than the query-shaped one the other
 * views share. Those routes are part of the pane's contract (citations resolve
 * to them and must keep resolving), so they stay literal and stable rather
 * than becoming encoded parameters. One hash, two grammars, one owner: this
 * hook writes every form of it.
 */
function parseReadHash(hash: string): ReadRoute | null {
  if (hash !== '/read' && !hash.startsWith('/read/')) return null;

  const [, , surface, ...item] = hash.split('/');
  return {
    surface: READ_SURFACES.includes(surface as ReadSurface)
      ? (surface as ReadSurface)
      : DEFAULT_READ.surface,
    item: item.filter(Boolean).map(decodeSegment),
  };
}

function parseHash(prev?: NavigationState): NavigationState {
  const hash = window.location.hash.slice(1);

  const read = parseReadHash(hash);
  if (read) {
    // A read route carries no date or year. Whatever the session already had
    // stays put, rather than snapping back to today on every tab change.
    return {
      view: 'read',
      selectedDate: prev?.selectedDate ?? getToday(),
      selectedYear: prev?.selectedYear ?? new Date().getFullYear(),
      read,
      write: 'replace',
    };
  }

  const params = new URLSearchParams(hash);

  const rawView = params.get('view');
  const view: ViewType = rawView && VALID_VIEWS.includes(rawView as ViewType)
    ? (rawView as ViewType)
    : DEFAULT_VIEW;
  const date = params.get('date') || getToday();
  const year = parseInt(params.get('year') || '') || new Date().getFullYear();

  return {
    view,
    selectedDate: date,
    selectedYear: year,
    read: prev?.read ?? DEFAULT_READ,
    write: 'replace',
  };
}

/** Bring the address into line with `target`, as a step or in place. */
function writeHash(target: string, write: NavigationState['write']): void {
  if (window.location.hash === target) return;
  if (write === 'replace') {
    // `history.state` is kept: it is where the open layers are recorded.
    history.replaceState(history.state, '', target);
    return;
  }
  window.location.hash = target;
}

function updateHash(state: NavigationState, previous: NavigationState | null): void {
  const today = getToday();
  const currentYear = new Date().getFullYear();

  if (state.view === 'read') {
    const segments = ['read', state.read.surface, ...state.read.item.map(encodeURIComponent)];
    writeHash(`#/${segments.join('/')}`, state.write);
    return;
  }

  // Now, today, is the clean address: no hash at all.
  if (
    state.view === DEFAULT_VIEW &&
    state.selectedDate === today &&
    state.selectedYear === currentYear
  ) {
    if (window.location.hash) {
      if (state.write === 'push' && previous !== null && previous.view !== DEFAULT_VIEW) {
        // Arriving from another view is a step forward, so it is an entry of
        // its own: Back returns to where the owner came from. Replacing here
        // would silently eat the view they just left.
        history.pushState(null, '', window.location.pathname);
      } else {
        // The same place, restated. `history.state` is kept because it is
        // where the open layers are recorded (see lib/layers).
        history.replaceState(history.state, '', window.location.pathname);
      }
    }
    return;
  }

  const params = new URLSearchParams();
  params.set('view', state.view);
  params.set('date', state.selectedDate);
  params.set('year', state.selectedYear.toString());
  writeHash(`#${params.toString()}`, state.write);
}

/** How often an open app checks whether the local day has turned. */
const DAY_CHECK_MS = 30_000;

export function useNavigation(): UseNavigationReturn {
  const [state, setState] = useState<NavigationState>(() => parseHash());

  // Listen for hash changes (browser back/forward)
  useEffect(() => {
    const handleHashChange = () => {
      setState(prev => parseHash(prev));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Update URL when state changes
  const synced = useRef<NavigationState | null>(null);
  useEffect(() => {
    updateHash(state, synced.current);
    synced.current = state;
  }, [state]);

  /**
   * An app left open across midnight must not go on living in yesterday.
   *
   * The selected date starts as "today" and used to stay whatever today was at
   * launch: a phone picked up on New Year's morning opened Habits on 31
   * December and recorded the tick there. So when the local day turns, a
   * session that was looking at the old today is moved to the new one — and
   * its year with it. A date the owner deliberately chose is somebody's
   * choice, not a stale default, and is left exactly where it is.
   *
   * Checked on a slow interval and whenever the app is foregrounded, which is
   * when a sleeping tab finds out how long it slept.
   */
  useEffect(() => {
    let known = getToday();
    const check = () => {
      const today = getToday();
      if (today === known) return;
      const was = known;
      known = today;
      setState(prev => {
        if (prev.selectedDate !== was) return prev;
        const wasYear = Number(was.slice(0, 4));
        return {
          ...prev,
          selectedDate: today,
          selectedYear: prev.selectedYear === wasYear ? Number(today.slice(0, 4)) : prev.selectedYear,
          // The same place, restated — never a new history entry.
          write: 'replace',
        };
      });
    };
    const timer = window.setInterval(check, DAY_CHECK_MS);
    const onForeground = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onForeground);
    window.addEventListener('focus', onForeground);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onForeground);
      window.removeEventListener('focus', onForeground);
    };
  }, []);

  const setView = useCallback((view: ViewType) => {
    setState(prev => ({ ...prev, view, write: 'push' }));
  }, []);

  const setReadSurface = useCallback((surface: ReadSurface) => {
    // Changing tab drops the item: the rail selects a surface, not an entry.
    setState(prev => ({ ...prev, view: 'read', read: { surface, item: [] }, write: 'push' }));
  }, []);

  const setReadRoute = useCallback((surface: ReadSurface, item: string[]) => {
    setState(prev => ({ ...prev, view: 'read', read: { surface, item }, write: 'push' }));
  }, []);

  const setSelectedDate = useCallback((selectedDate: string) => {
    setState(prev => ({ ...prev, selectedDate, write: 'push' }));
  }, []);

  const setSelectedYear = useCallback((selectedYear: number) => {
    setState(prev => ({ ...prev, selectedYear, write: 'push' }));
  }, []);

  const goToToday = useCallback(() => {
    setState(prev => ({
      ...prev,
      view: DEFAULT_VIEW,
      selectedDate: getToday(),
      selectedYear: new Date().getFullYear(),
      write: 'push',
    }));
  }, []);

  // One stepper, four bindings. Each of these used to reimplement
  // parse-mutate-format for itself, which is the same day arithmetic
  // `addDays` already owns — and four copies is four places for a
  // month boundary to be got wrong.
  const step = useCallback((days: number) => {
    setState(prev => ({ ...prev, selectedDate: addDays(prev.selectedDate, days), write: 'push' }));
  }, []);

  const goToPreviousDay = useCallback(() => step(-1), [step]);
  const goToNextDay = useCallback(() => step(1), [step]);
  const goToPreviousWeek = useCallback(() => step(-7), [step]);
  const goToNextWeek = useCallback(() => step(7), [step]);

  return {
    view: state.view,
    selectedDate: state.selectedDate,
    selectedYear: state.selectedYear,
    read: state.read,
    setView,
    setSelectedDate,
    setSelectedYear,
    goToToday,
    goToPreviousDay,
    goToNextDay,
    goToPreviousWeek,
    goToNextWeek,
    setReadSurface,
    setReadRoute,
  };
}
