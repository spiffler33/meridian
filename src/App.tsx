/**
 * Meridian — the app shell.
 *
 * Picks the view from the hash, holds the two pieces of state that outlive a
 * view (the calendar mirror and whether the week lens is open), and wraps
 * everything in the providers.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { AppProvider } from './store/AppContext';
import { SKY_BAR, ThemeProvider, barColorFor, paintStatusBar, useTheme } from './store/ThemeContext';
import { Layout } from './components/Layout';
import { ViewBoundary } from './components/ViewBoundary';
import { useNavigation } from './hooks/useNavigation';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useCalendar } from './hooks/useCalendar';
import { useLayer } from './hooks/useLayer';
import { closeTopLayer, openLayer } from './lib/layers';
import type { ViewType } from './types';
import { getToday } from './utils/dates';
import { NowView } from './now/NowView';
import { captureSuggestions } from './now/suggestions';
import { useNow } from './now/useNow';
import type { NowFrame } from './now/useNow';
import type { CaptureSuggestion } from './pulse/contract';
import { PulseSheet } from './pulse/PulseSheet';
import { createLiveGateway } from './services/directionGateway';
import { createManualExchange } from './services/exchangeBridge';
import { liveNoteReader } from './services/interpretation';
import { DirectionView } from './views/DirectionView';
import { CommitmentSheets } from './views/tower/Commitments';
import { PulseView } from './views/PulseView';
import { RecordsView } from './views/RecordsView';
import { YearView } from './views/YearView';
import { ReadView } from './views/ReadView';
import { SettingsView } from './views/SettingsView';

function AppContent() {
  const nav = useNavigation();

  // Mounted here rather than in a view: the calendar mirror is what the day is
  // planned against, so it refreshes when the app opens and on every focus,
  // whichever pane happens to be showing. Passed down rather than re-hooked,
  // so the views that read it share one cache read and one copy of the state.
  const calendar = useCalendar();

  // Destructured rather than reached through `nav`: the hook returns a fresh
  // object every render, so a `[nav]` dependency rebuilds this callback each
  // time and makes `useKeyboardShortcuts` tear down and re-add its key
  // listener on every render. `setView` itself is stable.
  const { setView, goToToday } = nav;

  /**
   * Going to Now while already on Now folds whatever is open over it. The
   * journal is a position of this view rather than a place, so "take me to
   * Now" from inside it means the lake — the dock's Now button, `n` and `0`
   * all arrive here.
   */
  const currentView = nav.view;
  const changeView = useCallback(
    (view: ViewType) => {
      if (view === 'now' && currentView === 'now') {
        closeTopLayer();
        return;
      }
      setView(view);
    },
    [currentView, setView]
  );
  const returnToToday = useCallback(() => {
    if (currentView === 'now') closeTopLayer();
    goToToday();
  }, [currentView, goToToday]);

  // Escape closes the topmost thing. A sheet with a field in it handles its
  // own Escape and stops it there; whatever reaches the window is unclaimed.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (closeTopLayer()) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // The page behind the view, and the status bar above it: the painting's sky
  // while Now is showing, the palette's paper otherwise.
  const { theme } = useTheme();
  const onPaper = ['direction', 'year', 'records', 'settings'].includes(currentView);
  useEffect(() => {
    const root = document.documentElement;
    if (currentView === 'now') {
      root.setAttribute('data-surface', 'now');
      paintStatusBar(SKY_BAR);
    } else {
      root.setAttribute('data-surface', onPaper ? 'lakeside' : 'view');
      paintStatusBar(onPaper ? '#fffaf0' : barColorFor(theme));
    }
  }, [currentView, onPaper, theme]);

  const goDirection = useCallback(() => setView('direction'), [setView]);
  // `setView`, not a surface: Read reopens wherever the owner last left it.
  const goRead = useCallback(() => setView('read'), [setView]);
  const goYear = useCallback(() => setView('year'), [setView]);
  /**
   * Capture is a layer, so it can be opened from the lake and from the dock on
   * every page, and Back closes it from any of them. It is what Pulse means in
   * the navigation: a sheet over wherever the owner is, and not a page.
   *
   * What it will offer once a note is saved is decided here, at the moment it
   * opens, from the state the lake is showing — never from the note. The frame
   * is read through a ref because this callback is handed INTO the hook that
   * produces the frame.
   */
  const frame = useRef<NowFrame | null>(null);
  const refreshNow = useRef<() => void>(() => undefined);
  const [suggestions, setSuggestions] = useState<CaptureSuggestion[]>([]);
  const capture = useCallback(() => {
    setSuggestions(captureSuggestions(frame.current, () => refreshNow.current()));
    openLayer('pulse');
  }, []);
  const now = useNow({ calendar, goDirection, goRead, goYear, capture });
  useEffect(() => {
    frame.current = now.frame;
    refreshNow.current = now.refresh;
  }, [now.frame, now.refresh]);

  // The arrows step the selected day, which only the Pulse history shows one of:
  // on the lake they used to move a date nobody could see, one history entry per
  // press, and the next view then opened on the wrong day.
  const showsDate = currentView === 'pulse';
  useKeyboardShortcuts({
    onViewChange: changeView,
    onCapture: capture,
    onGoToToday: returnToToday,
    onPreviousDay: showsDate ? nav.goToPreviousDay : null,
    // It has no tomorrow to step to.
    onNextDay: showsDate && nav.selectedDate < getToday() ? nav.goToNextDay : null,
  });

  /**
   * Direction's door onto the real app. Made once — a different gateway is a
   * different screen to it — and handed the calendar whenever the mirror or
   * its freshness changes, so it reads the mirror as it is now.
   */
  const [direction] = useState(() =>
    // The assistant exchange is the manual one: the owner pastes in, and shares
    // or copies out. Nothing here reaches a network; no relay is constructed.
    createLiveGateway({ exchange: ports => createManualExchange(ports) })
  );
  const { mirror, loaded, configured, error: calendarError, stale } = calendar;
  useEffect(() => {
    direction.setCalendar({ mirror, loaded, configured, error: calendarError, stale });
  }, [direction, mirror, loaded, configured, calendarError, stale]);

  const pulse = useLayer('pulse');
  // From the sheet, whose note is today's, whatever day was last looked at.
  const { setSelectedDate } = nav;
  const openHistory = useCallback(() => {
    setSelectedDate(getToday());
    setView('pulse');
  }, [setSelectedDate, setView]);
  const captureSheet = (
    <PulseSheet
      open={pulse.open}
      onClose={pulse.hide}
      suggestions={suggestions}
      onOpenHistory={openHistory}
      onSaved={now.refresh}
      reader={liveNoteReader()}
    />
  );

  const renderView = () => {
    switch (nav.view) {
      case 'now':
        // Inside the scene, so the sheet rises within the same frame as the lake.
        return (
          <NowView model={now} gateway={direction.gateway}>
            <CommitmentSheets />
            {captureSheet}
          </NowView>
        );
      case 'direction':
        return <DirectionView gateway={direction.gateway} />;
      case 'pulse':
        return (
          <PulseView
            onCapture={capture}
            selectedDate={nav.selectedDate}
            onDateSelect={nav.setSelectedDate}
            reader={liveNoteReader()}
          />
        );
      case 'year':
        return (
          <YearView
            selectedYear={nav.selectedYear}
            onYearChange={nav.setSelectedYear}
            selectedDate={nav.selectedDate}
            onViewChange={changeView}
            lights={now.view.lights}
            gateway={direction.gateway}
          />
        );
      case 'records':
        return <RecordsView mirror={calendar.mirror} selectedDate={nav.selectedDate} />;
      case 'read':
        return (
          <ReadView
            surface={nav.read.surface}
            item={nav.read.item}
            onSurfaceChange={nav.setReadSurface}
            onNavigate={nav.setReadRoute}
          />
        );
      case 'settings':
        return <SettingsView gateway={direction.gateway} />;
      default:
        return null;
    }
  };

  return (
    <Layout currentView={nav.view} onViewChange={changeView} onCapture={capture}>
      {/* Keyed on the view, so changing tab clears a caught error. Without the
          key the fallback latches and the app is stuck on it for the session. */}
      <ViewBoundary key={nav.view} view={nav.view}>
        {renderView()}
      </ViewBoundary>
      {/* Everywhere else it takes the viewport. One sheet, never two. */}
      {nav.view === 'now' ? null : captureSheet}
    </Layout>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppProvider>
        <AppContent />
      </AppProvider>
    </ThemeProvider>
  );
}
