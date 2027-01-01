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
 * (`direction/gateway.ts`), read whole and re-read after every write. The line
 * above it, the backup line and the destinations below it are the shell's
 * (`components/Layout`), and stand whether or not this could be read.
 */

import { useMemo, useState } from 'react';

import { SheetBoundaryContext } from '../components/lake/Sheet';
import type { ViewType } from '../types';
import { Areas } from './direction/Areas';
import { Assistant } from './direction/Assistant';
import { Contexts } from './direction/Contexts';
import './direction/direction.css';
import type { DirectionGateway } from './direction/gateway';
import { Problem } from './direction/parts';
import { SettingsFile } from './direction/SettingsFile';
import { ThisWeek } from './direction/ThisWeek';
import { ThisYear } from './direction/ThisYear';
import { DirectionContext, useSnapshot } from './direction/useDirection';
import { WorkMorning } from './direction/WorkMorning';

export interface DirectionViewProps {
  onViewChange: (view: ViewType) => void;
  /** Keep it referentially stable: a different gateway is a different screen, loaded and listened to afresh. */
  gateway: DirectionGateway;
}

export function DirectionView({ onViewChange, gateway }: DirectionViewProps) {
  const { snapshot, failed, refresh } = useSnapshot(gateway);

  // Sheets draw in here rather than in the document body, so that what they
  // hold is dressed like the rest of the page. See `.lkd-sheets`.
  const [sheets, setSheets] = useState<HTMLElement | null>(null);

  const screen = useMemo(
    () => (snapshot ? { gateway, snapshot, refresh } : null),
    [gateway, snapshot, refresh]
  );

  return (
    <SheetBoundaryContext.Provider value={sheets}>
      <div className="lkd-kit">
        <div className="lk lkd">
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
                <ThisYear onViewChange={onViewChange} />
                <Assistant />
                <SettingsFile />
              </DirectionContext.Provider>
            ) : null}
          </div>
        </div>
        <div ref={setSheets} className="lkd-sheets" />
      </div>
    </SheetBoundaryContext.Provider>
  );
}
