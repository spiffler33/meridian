/**
 * Navigation Hook
 *
 * Manages the current view and selected date.
 * Uses URL hash for state (allows browser back/forward).
 *
 * What an address means, old or new, is `lib/routes`; this owns the history it
 * is written into. A plain launch — no hash at all — lands on Now.
 */

import { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { openLayer } from '../lib/layers';
import { keepPlaces, leavePlace, returnToPlace, toTop } from '../lib/place';
import { HOME, READ_HOME, parseAddress, readAddress, viewAddress } from '../lib/routes';
import type { ReadRoute } from '../lib/routes';
import { COMMITMENTS_LAYER } from '../views/tower/commitment';
import { dayLayer } from '../views/year/dayLayer';
import type { ReadSurface, ViewType } from '../types';
import { subscribeZone } from '../lib/zone';
import { addDays, getToday } from '../utils/dates';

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
  setReadSurface: (surface: ReadSurface) => void;
  setReadRoute: (surface: ReadSurface, item: string[]) => void;
}

const thisYear = () => Number(getToday().slice(0, 4));

/** The address, with whatever it leaves out filled in from the session and the clock. */
function readLocation(prev?: NavigationState): NavigationState {
  const { view, date, year, read } = parseAddress(window.location.hash);
  const write = 'replace';
  if (read !== null) {
    // A read route carries no date or year. Whatever the session already had
    // stays put, rather than snapping back to today on every tab change.
    return {
      view,
      selectedDate: prev?.selectedDate ?? getToday(),
      selectedYear: prev?.selectedYear ?? thisYear(),
      read,
      write,
    };
  }
  return {
    view,
    selectedDate: date ?? getToday(),
    selectedYear: year ?? thisYear(),
    read: prev?.read ?? READ_HOME,
    write,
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
  if (state.view === 'read') {
    writeHash(readAddress(state.read), state.write);
    return;
  }

  // Now, today, is the clean address: no hash at all.
  if (
    state.view === HOME &&
    state.selectedDate === getToday() &&
    state.selectedYear === thisYear()
  ) {
    if (window.location.hash) {
      if (state.write === 'push' && previous !== null && previous.view !== HOME) {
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

  writeHash(viewAddress(state.view, state.selectedDate, state.selectedYear), state.write);
}

/**
 * What counts as another page, as far as where it is scrolled to goes. A Read
 * item is a page of its own. A day is not: stepping through days stays put.
 */
function pageOf({ view, read }: Pick<NavigationState, 'view' | 'read'>): string {
  return view === 'read' ? readAddress(read) : view;
}

/** How often an open app checks whether the local day has turned. */
const DAY_CHECK_MS = 30_000;

export function useNavigation(): UseNavigationReturn {
  const [state, setState] = useState<NavigationState>(() => readLocation());

  // Listen for hash changes (browser back/forward)
  useEffect(() => {
    const handleHashChange = () => {
      setState(prev => readLocation(prev));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Update URL when state changes
  const synced = useRef<NavigationState | null>(null);
  useEffect(() => {
    // Asked before the address is tidied, which is what makes it once: what is
    // left is the page, and the sheet is a layer over it like any other.
    const { opens } = parseAddress(window.location.hash);
    updateHash(state, synced.current);
    synced.current = state;
    if (opens !== null) openLayer(opens === 'commitments' ? COMMITMENTS_LAYER : dayLayer(opens.day));
  }, [state]);

  /**
   * A page come back to — by Back, by Forward, by a reload — is put where it was,
   * and one arrived at by a link opens at its top. Before paint, so nobody sees
   * it move. A page the app itself moved to is already at its top: `leave` below
   * did that on the way out of the last one.
   */
  useEffect(() => keepPlaces(), []);
  const { write } = state;
  const page = pageOf(state);
  const drawn = useRef<string | null>(null);
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = page;
    if (before === page || write === 'push') return;
    const stop = returnToPlace();
    if (stop !== null) return stop;
    // A launch is at the top already.
    if (before !== null) toTop();
  }, [page, write]);

  /** On the way to another page. Going where one already is, is going to its top. */
  const leave = useCallback((next: (at: NavigationState) => Pick<NavigationState, 'view' | 'read'>) => {
    const at = synced.current;
    if (at === null) return;
    if (pageOf(next(at)) === pageOf(at)) toTop();
    else leavePlace();
  }, []);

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
    // And when it turns out whose day it is: the profile is read a moment after
    // the launch, and the owner may live in another zone than the phone is in.
    const stopZone = subscribeZone(check);
    const onForeground = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onForeground);
    window.addEventListener('focus', onForeground);
    return () => {
      window.clearInterval(timer);
      stopZone();
      document.removeEventListener('visibilitychange', onForeground);
      window.removeEventListener('focus', onForeground);
    };
  }, []);

  const setView = useCallback((view: ViewType) => {
    leave(at => ({ ...at, view }));
    setState(prev => ({ ...prev, view, write: 'push' }));
  }, [leave]);

  const setReadRoute = useCallback((surface: ReadSurface, item: string[]) => {
    const to = { view: 'read', read: { surface, item } } as const;
    leave(() => to);
    setState(prev => ({ ...prev, ...to, write: 'push' }));
  }, [leave]);

  // Changing tab drops the item: the rail selects a surface, not an entry.
  const setReadSurface = useCallback((surface: ReadSurface) => setReadRoute(surface, []), [setReadRoute]);

  const setSelectedDate = useCallback((selectedDate: string) => {
    setState(prev => ({ ...prev, selectedDate, write: 'push' }));
  }, []);

  const setSelectedYear = useCallback((selectedYear: number) => {
    setState(prev => ({ ...prev, selectedYear, write: 'push' }));
  }, []);

  const goToToday = useCallback(() => {
    leave(at => ({ ...at, view: HOME }));
    setState(prev => ({
      ...prev,
      view: HOME,
      selectedDate: getToday(),
      selectedYear: thisYear(),
      write: 'push',
    }));
  }, [leave]);

  const step = useCallback((days: number) => {
    setState(prev => ({ ...prev, selectedDate: addDays(prev.selectedDate, days), write: 'push' }));
  }, []);
  const goToPreviousDay = useCallback(() => step(-1), [step]);
  const goToNextDay = useCallback(() => step(1), [step]);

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
    setReadSurface,
    setReadRoute,
  };
}
