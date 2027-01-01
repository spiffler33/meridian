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
import { Records } from './components/Records';
import { ViewBoundary } from './components/ViewBoundary';
import { useNavigation } from './hooks/useNavigation';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useCalendar } from './hooks/useCalendar';
import { useLayer } from './hooks/useLayer';
import { closeTopLayer, openLayer } from './lib/layers';
import type { ViewType } from './types';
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
import TowerView from './views/TowerView';
import { PulseView } from './views/PulseView';
import { HabitsView } from './views/HabitsView';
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

  // Whether the week lens on the Year view is open. Held here rather than in
  // the view because `w` opens it from anywhere, and deliberately out of the
  // hash: it is a look at the year, not an address.
  const [weekOpen, setWeekOpen] = useState(false);
  // Destructured rather than reached through `nav`: the hook returns a fresh
  // object every render, so a `[nav]` dependency rebuilds this callback each
  // time and makes `useKeyboardShortcuts` tear down and re-add its key
  // listener on every render. `setView` itself is stable.
  const { setView, goToToday } = nav;
  const openWeek = useCallback(() => {
    setWeekOpen(true);
    setView('year');
  }, [setView]);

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
  useEffect(() => {
    const root = document.documentElement;
    if (currentView === 'now') {
      root.setAttribute('data-surface', 'now');
      paintStatusBar(SKY_BAR);
    } else {
      root.setAttribute('data-surface', currentView === 'direction' ? 'lakeside' : 'view');
      paintStatusBar(currentView === 'direction' ? '#fffaf0' : barColorFor(theme));
    }
  }, [currentView, theme]);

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

  // Keyboard shortcuts. The arrows step the selected day, which only two
  // views show: on the lake they used to move a date nobody could see, one
  // history entry per press, and the next view then opened on the wrong day.
  const showsDate = currentView === 'habits' || currentView === 'year';
  useKeyboardShortcuts({
    onViewChange: changeView,
    onCapture: capture,
    onGoToToday: returnToToday,
    onPreviousDay: showsDate ? nav.goToPreviousDay : null,
    onNextDay: showsDate ? nav.goToNextDay : null,
    onOpenWeek: openWeek,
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
  const openHistory = useCallback(() => setView('pulse'), [setView]);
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

  const handleHabitsDateSelect = (date: string) => {
    nav.setSelectedDate(date);
    nav.setView('habits');
  };

  const renderView = () => {
    switch (nav.view) {
      case 'now':
        // Inside the scene, so the sheet rises within the same frame as the lake.
        return <NowView model={now}>{captureSheet}</NowView>;
      case 'direction':
        return <DirectionView onViewChange={changeView} gateway={direction.gateway} />;
      case 'tower':
        return (
          <Records>
            <TowerView mirror={calendar.mirror} />
          </Records>
        );
      case 'pulse':
        return <PulseView onCapture={capture} />;
      case 'habits':
        return (
          <Records>
            <HabitsView
              selectedDate={nav.selectedDate}
              onPrevious={nav.goToPreviousDay}
              onNext={nav.goToNextDay}
              onDateSelect={nav.setSelectedDate}
            />
          </Records>
        );
      case 'year':
        return (
          <Records>
            <YearView
              selectedYear={nav.selectedYear}
              onYearChange={nav.setSelectedYear}
              onDateSelect={handleHabitsDateSelect}
              mirror={calendar.mirror}
              selectedDate={nav.selectedDate}
              weekOpen={weekOpen}
              onWeekOpenChange={setWeekOpen}
              onPreviousWeek={nav.goToPreviousWeek}
              onNextWeek={nav.goToNextWeek}
            />
          </Records>
        );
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
        return <SettingsView />;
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
