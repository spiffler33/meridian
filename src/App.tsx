/**
 * Meridian — the app shell.
 *
 * Picks the view from the hash, holds the two pieces of state that outlive a
 * view (the calendar mirror and whether the week lens is open), and wraps
 * everything in the providers.
 */

import { useCallback, useEffect, useState } from 'react';

import { AppProvider } from './store/AppContext';
import { SKY_BAR, ThemeProvider, barColorFor, paintStatusBar, useTheme } from './store/ThemeContext';
import { Layout } from './components/Layout';
import { ViewBoundary } from './components/ViewBoundary';
import { useNavigation } from './hooks/useNavigation';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useCalendar } from './hooks/useCalendar';
import { closeTopLayer, openLayer } from './lib/layers';
import type { ViewType } from './types';
import { NowView } from './now/NowView';
import { useNow } from './now/useNow';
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

  // Keyboard shortcuts
  useKeyboardShortcuts({
    onViewChange: changeView,
    onGoToToday: returnToToday,
    onPreviousDay: nav.goToPreviousDay,
    onNextDay: nav.goToNextDay,
    onOpenWeek: openWeek,
  });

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
  const capture = useCallback(() => openLayer('pulse'), []);
  const now = useNow({ calendar, goDirection, goRead, goYear, capture });

  const handleHabitsDateSelect = (date: string) => {
    nav.setSelectedDate(date);
    nav.setView('habits');
  };

  const renderView = () => {
    switch (nav.view) {
      case 'now':
        return <NowView model={now} />;
      case 'direction':
        return <DirectionView onViewChange={changeView} />;
      case 'tower':
        return <TowerView mirror={calendar.mirror} />;
      case 'pulse':
        return <PulseView />;
      case 'habits':
        return (
          <HabitsView
            selectedDate={nav.selectedDate}
            onPrevious={nav.goToPreviousDay}
            onNext={nav.goToNextDay}
            onDateSelect={nav.setSelectedDate}
          />
        );
      case 'year':
        return (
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
    <Layout
      currentView={nav.view}
      selectedDate={nav.selectedDate}
      onViewChange={changeView}
      onTodayClick={nav.goToToday}
    >
      {/* Keyed on the view, so changing tab clears a caught error. Without the
          key the fallback latches and the app is stuck on it for the session. */}
      <ViewBoundary key={nav.view} view={nav.view}>
        {renderView()}
      </ViewBoundary>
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
