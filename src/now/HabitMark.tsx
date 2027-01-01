/**
 * The circle, and the small marks a month is made of.
 *
 * Each standing is a different drawing before it is a colour. A day that was
 * kept is a lit disc: with a check in it for something done, and with an open
 * ring in it for a ceiling, where what was kept is that there was none. The
 * other thing that can be said is never lit: a bar for not done, a point for it
 * happened. A day off is a ripple at rest, a blank day an empty ring, and a day
 * that has not come is nothing at all. The words are in the accessible name.
 */

import { Icon } from '../components/lake/icons';
import type { DayStatus, HabitDay, HabitKind } from '../direction/habitTypes';
import { dayWords } from './habitWords';
import { standingOf } from './standing';

/** Still water: a day that was not asked for. */
function AtRest() {
  return (
    <svg className="hab-rest" viewBox="0 0 16 6" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M1 3c1.2-1.9 2.3-1.9 3.5 0s2.3 1.9 3.5 0 2.3-1.9 3.5 0 2.3 1.9 3.5 0"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** What says "against" and "off", at either size. */
function Quiet({ kind, status }: { kind: HabitKind; status: DayStatus }) {
  const standing = standingOf(kind, status);
  if (standing === 'off') return <AtRest />;
  if (standing !== 'against') return null;
  return kind === 'ceiling' ? <span className="hab-point" /> : <span className="hab-bar" />;
}

export interface HabitMarkProps {
  title: string;
  kind: HabitKind;
  day: HabitDay;
  /** Which day, after the status: `today`, `on Friday, 8 January`. */
  when: string;
  /** Something has been asked of this day and has not been answered. */
  held?: boolean;
  /** Absent, it is a mark and not a control: a day off, or something nobody can tap. */
  onTap?: () => void;
  ref?: React.Ref<HTMLButtonElement>;
}

/**
 * One day's circle. What it asks is whether the day was kept — done, or for a
 * ceiling clear — and tapping it is never how a day becomes the other thing.
 *
 * While it is held it looks pressed and says nothing new: its name, and whether
 * it is checked, go on being what is known until the write has landed.
 */
export function HabitMark({ title, kind, day, when, held = false, onTap, ref }: HabitMarkProps) {
  const standing = standingOf(kind, day.status);
  const label = `${title}, ${dayWords(kind, day)} ${when}`;
  const face = (
    <span
      className="hab-ring"
      data-standing={standing}
      data-part={day.partial === undefined ? undefined : 'true'}
      data-held={held ? 'true' : undefined} aria-hidden="true">
      {/* Always there and only sometimes seen, so that it can be drawn when the day is kept. */}
      {kind === 'ceiling' ? <span className="hab-none" /> : <Icon name="check" strokeWidth={2.7} />}
      <Quiet kind={kind} status={day.status} />
    </span>
  );
  if (onTap === undefined) {
    return (
      <span className="hab-mark" role="img" aria-label={label}>
        {face}
      </span>
    );
  }
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      aria-checked={standing === 'kept'}
      aria-label={label}
      // The name says how the day stands. What checking it would say is not
      // obvious for a ceiling, and a circle cannot show it.
      aria-description={kind === 'ceiling' ? 'Checked means it was clear' : undefined}
      className="hab-mark"
      onClick={onTap}
    >
      {face}
    </button>
  );
}

interface DayLightProps {
  kind: HabitKind;
  status: DayStatus;
  isToday?: boolean;
  /** Something was recorded that does not settle the day: a lamp half filled, and not lit. */
  part?: boolean;
}

/** The same, small, under a date. A kept day is one lamp whatever the habit; a blank day has nothing, and today's is an open ring. */
export function DayLight({ kind, status, isToday = false, part = false }: DayLightProps) {
  return (
    <span
      className="hab-light"
      data-standing={standingOf(kind, status)}
      data-today={isToday ? 'true' : undefined}
      data-part={part ? 'true' : undefined}
      aria-hidden="true"
    >
      <Quiet kind={kind} status={status} />
    </span>
  );
}
