/**
 * Layout
 *
 * The one shell around every page that is not Now: a line at the top saying
 * where this is, the page, and at the foot the same five destinations the Field
 * Journal has. There is no other menu.
 *
 * Now draws its own frame. The painting fills the screen, the lake at rest has
 * no navigation on it, and the journal carries its own dock, which is this one.
 * So for Now this renders the view and nothing around it.
 */

import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ViewType } from '../types';
import { DockContext } from '../hooks/useDock';
import { BackupStatus, useBackupTrouble } from './BackupStatus';
import { Destinations } from './Destinations';
import type { Destination } from './Destinations';
import { Icon } from './lake/icons';
import './shell.css';

interface Page {
  /** What the line at the top calls it. */
  title: string;
  /** Which of the five it is. Left out on a page none of them leads to. */
  here?: Destination;
  /** The way back, on a page that hangs off another. */
  back?: { view: ViewType; label: string };
  /** A page that hangs off this one and is on no menu. */
  more?: { view: ViewType; label: string };
  /** The page has a headline of its own, so the line at the top is only a label. */
  headed?: true;
  /** Lakeside paper: always daylight, as Now is, and in a phone's column of its own. */
  paper?: true;
}

const PAGES: Readonly<Record<Exclude<ViewType, 'now'>, Page>> = {
  direction: {
    title: 'Direction',
    here: 'direction',
    more: { view: 'settings', label: 'Settings' },
    headed: true,
    paper: true,
  },
  read: { title: 'Read', here: 'read' },
  year: { title: 'Year', here: 'year', paper: true },
  settings: { title: 'Settings', back: { view: 'direction', label: 'Direction' }, paper: true },
  pulse: { title: 'Pulse history', back: { view: 'now', label: 'Lakeside' } },
  // Kept, readable, and on no menu. Each hangs off what took its place.
  records: { title: 'Older records', back: { view: 'year', label: 'Year' }, paper: true },
};

interface LayoutProps {
  currentView: ViewType;
  onViewChange: (view: ViewType) => void;
  /** Opens the capture sheet. Called from inside the tap. */
  onCapture: () => void;
  children: React.ReactNode;
}

/**
 * Whether the backup line is pinned: while something is wrong, and from then
 * until the owner goes to another page. A retry that works has to say so, and
 * the place to say it is where it was pressed, not several screens further down.
 */
function usePinned(view: ViewType): boolean {
  const trouble = useBackupTrouble();
  const [pinnedOn, setPinnedOn] = useState<ViewType | null>(null);
  const next = trouble ? view : pinnedOn === view ? pinnedOn : null;
  if (next !== pinnedOn) setPinnedOn(next);
  return next !== null;
}

/**
 * Coming from the lake, the control that was pressed is gone with the lake, and
 * a keyboard or a screen reader is left nowhere. It is put on the name of the
 * page that opened instead. Only ever rescued: focus that is somewhere — in the
 * dock, which stays, or in a field the page opened with — is left there.
 */
function useArrival(view: ViewType): React.RefObject<HTMLHeadingElement | null> {
  const title = useRef<HTMLHeadingElement>(null);
  const last = useRef(view);
  useLayoutEffect(() => {
    if (last.current === view) return;
    last.current = view;
    const at = document.activeElement;
    if (at === null || at === document.body) title.current?.focus({ preventScroll: true });
  }, [view]);
  return title;
}

export function Layout({ currentView, onViewChange, onCapture, children }: LayoutProps) {
  // The slot a view docks its capture bar into. See `useDock`.
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const pinned = usePinned(currentView);
  const title = useArrival(currentView);
  const titleId = useId();

  // No dock slot here, so `useDock` answers `undefined` and a docked bar
  // renders in place — which is what a surface drawing its own frame wants.
  if (currentView === 'now') return <>{children}</>;

  const { title: name, here, back, more, headed, paper } = PAGES[currentView];
  const Title = headed ? 'p' : 'h1';

  return (
    // The older views still wear the palette this device keeps, and the shell
    // around them wears it too.
    <div className={paper ? 'shell daylight' : 'shell'}>
      <header className="lk shell-bar">
        <div className="shell-column shell-bar-row">
          {back ? (
            <button
              type="button"
              className="lk-link shell-back"
              aria-label={`Back to ${back.label}`}
              onClick={() => onViewChange(back.view)}
            >
              <Icon name="chevron-left" />
              {back.label}
            </button>
          ) : null}
          <Title id={titleId} ref={title} tabIndex={-1} className="lk-kicker shell-title">
            {name}
          </Title>
          {more ? (
            <button type="button" className="lk-link shell-more" onClick={() => onViewChange(more.view)}>
              {more.label}
              <Icon name="settings" />
            </button>
          ) : null}
        </div>
      </header>

      {/* The dock provider wraps the views, so a view can render its capture bar
          into the foot below rather than over it. */}
      <main className="shell-main" aria-labelledby={titleId}>
        <DockContext.Provider value={dock}>
          {paper ? children : <div className="shell-column shell-page">{children}</div>}
        </DockContext.Provider>
      </main>

      {/* On an ordinary day the backup is the last quiet line of the page. */}
      {pinned ? null : (
        <footer className="shell-column shell-backup">
          <BackupStatus setUp={currentView === 'settings'} />
        </footer>
      )}

      {/*
        What stays put while the page moves: the view's own bar, then the backup
        line when it has failed, then the five destinations. Sticky rather than
        fixed, so it keeps its own space in the flow and never covers the last of
        the page; in this order, so that nothing ever lies under anything else.

        A failure is pinned because the end of the page is, on a phone, several
        screens below the fold, and that line is the one window into whether the
        data is safe.
      */}
      <div className="shell-foot">
        <div ref={setDock} className="shell-column" />
        {pinned ? (
          <footer className="shell-column shell-backup shell-trouble">
            <BackupStatus setUp={currentView === 'settings'} />
          </footer>
        ) : null}
        <div className="lk shell-dock">
          <div className="shell-dock-width">
            <Destinations
              current={here ?? null}
              onNow={() => onViewChange('now')}
              onDirection={() => onViewChange('direction')}
              onCapture={onCapture}
              onRead={() => onViewChange('read')}
              onYear={() => onViewChange('year')}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
