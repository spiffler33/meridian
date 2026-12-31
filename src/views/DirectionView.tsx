/**
 * Direction — what the owner has said about how they want to live, and why
 * Meridian is pointing where it is.
 *
 * Drawn on the same paper as the Field Journal: one column, one headline,
 * hairlines and kickers. It is not a form and there is nothing on it to
 * complete. Every section is a sentence about what is true with a way to change
 * it, and a page nobody has touched is a finished page.
 *
 * It imports no store and no service. Everything comes through the gateway
 * (`direction/gateway.ts`), read whole and re-read after every write.
 */

import { useCallback, useLayoutEffect, useMemo, useState } from 'react';

import { BackupStatus } from '../components/BackupStatus';
import { Icon } from '../components/lake/icons';
import { SheetBoundaryContext } from '../components/lake/Sheet';
import type { ViewType } from '../types';
import { Areas } from './direction/Areas';
import { Assistant } from './direction/Assistant';
import { Contexts } from './direction/Contexts';
import './direction/direction.css';
import type { DirectionGateway } from './direction/gateway';
import { More } from './direction/More';
import { Problem } from './direction/parts';
import { rememberPlace, returnToPlace } from './direction/place';
import { SettingsFile } from './direction/SettingsFile';
import { ThisWeek } from './direction/ThisWeek';
import { ThisYear } from './direction/ThisYear';
import { DirectionContext, useSnapshot } from './direction/useDirection';
import { WorkMorning } from './direction/WorkMorning';

export interface DirectionViewProps {
  onViewChange: (view: ViewType) => void;
  /**
   * Keep it referentially stable: a different gateway is a different screen,
   * and is loaded and subscribed to afresh.
   *
   * Optional only so that the shell can mount the screen before the live one
   * is wired. Without it the page is its doorways and its backup line.
   */
  gateway?: DirectionGateway;
}

export function DirectionView({ onViewChange, gateway }: DirectionViewProps) {
  const { snapshot, failed, refresh } = useSnapshot(gateway);

  // Sheets draw in here rather than in the document body, so that on a wide
  // screen they keep to the column's width instead of sizing their type
  // against the whole window. See `.lkd-sheets`.
  const [sheets, setSheets] = useState<HTMLElement | null>(null);

  const leaveFor = useCallback(
    (view: ViewType) => {
      rememberPlace();
      onViewChange(view);
    },
    [onViewChange]
  );
  // The page is one line tall until it has been read, so there is no place to
  // return to before then. Before paint, so nobody sees it move.
  const drawn = snapshot !== null;
  useLayoutEffect(() => {
    if (drawn) returnToPlace();
  }, [drawn]);

  const screen = useMemo(
    () => (gateway && snapshot ? { gateway, snapshot, refresh } : null),
    [gateway, snapshot, refresh]
  );

  return (
    <SheetBoundaryContext.Provider value={sheets}>
      <div className="lkd-page">
        <main className="lk lkd" aria-label="Direction">
          <header className="lkd-bar">
            <button
              type="button"
              className="lk-link lkd-back"
              aria-label="Back to Lakeside"
              onClick={() => leaveFor('now')}
            >
              <Icon name="chevron-left" />
              Lakeside
            </button>
            <span className="lk-kicker">Direction</span>
          </header>

          <div className="lkd-body">
            {failed ? (
              <div className="lkd-unread">
                <Problem>
                  {snapshot
                    ? 'This page could not be read again just now, so it may be a little behind.'
                    : 'This page could not be read from this device. Nothing has been changed.'}
                </Problem>
                <button type="button" className="lk-link" onClick={() => void refresh()}>
                  Try again
                </button>
              </div>
            ) : null}

            {screen ? (
              <DirectionContext.Provider value={screen}>
                <ThisWeek />
                <Areas />
                <Contexts />
                <WorkMorning />
                <ThisYear onViewChange={leaveFor} />
                <Assistant />
                <SettingsFile />
              </DirectionContext.Provider>
            ) : null}

            {/* These stand whether or not the page could be read. They wait only for
                the answer, so as not to be drawn at the top and pushed down by it. */}
            {screen || failed || !gateway ? (
              <>
                <More onViewChange={leaveFor} />
                <div className="lkd-foot">
                  <BackupStatus />
                </div>
              </>
            ) : null}
          </div>
        </main>
        <div ref={setSheets} className="lkd-sheets" />
      </div>
    </SheetBoundaryContext.Provider>
  );
}
