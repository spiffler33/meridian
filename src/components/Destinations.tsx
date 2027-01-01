/**
 * The five destinations: Now · Direction · Pulse · Read · Year.
 *
 * The one navigation there is. It is the Field Journal's own dock, and every
 * page that shows navigation shows this, in the same place and the same hand,
 * so that going from the journal to a page and back leaves it standing still.
 * The lake at rest has none: that is the point of the lake.
 *
 * Pulse is in the middle and is not a page. It is the lake's microphone, and it
 * opens the same sheet, so `onCapture` is called from inside the tap itself — a
 * microphone may only be asked for there.
 *
 * Settings is not among them. It is a drawer that is opened twice a year, and it
 * hangs off Direction.
 */

import { Icon } from './lake/icons';
import type { IconName } from './lake/icons';
import './destinations.css';

/** The four that are somewhere to be. */
export type Destination = 'now' | 'direction' | 'read' | 'year';

export interface DestinationsProps {
  /** Which of them this is, or null on a page that none of them is. */
  current: Destination | null;
  /** Given the click, because the journal needs to know whether a key made it. */
  onNow: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onDirection: () => void;
  onCapture: () => void;
  onRead: () => void;
  onYear: () => void;
}

function Item({
  icon,
  label,
  here,
  onClick,
}: {
  icon: IconName;
  label: string;
  here: boolean;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button type="button" className="now-dock-item" aria-current={here ? 'page' : undefined} onClick={onClick}>
      <Icon name={icon} />
      {label}
    </button>
  );
}

export function Destinations({ current, onNow, onDirection, onCapture, onRead, onYear }: DestinationsProps) {
  return (
    <nav className="now-dock" aria-label="Meridian">
      <Item icon="compass" label="Now" here={current === 'now'} onClick={onNow} />
      <Item icon="signpost" label="Direction" here={current === 'direction'} onClick={() => onDirection()} />
      <button type="button" className="now-pulse" aria-label="Pulse, capture a note" onClick={() => onCapture()}>
        <Icon name="mic" strokeWidth={2.05} />
      </button>
      <Item icon="book-open" label="Read" here={current === 'read'} onClick={() => onRead()} />
      <Item icon="calendar-days" label="Year" here={current === 'year'} onClick={() => onYear()} />
    </nav>
  );
}
