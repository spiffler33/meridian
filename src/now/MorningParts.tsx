/**
 * What this morning is for, each with a small circle of its own.
 *
 * Only while there is a morning to cover: past its cutoff, or once it is
 * covered, they are not drawn, and nothing is said about the ones that were not
 * tapped. Each circle makes the report Direction's own section makes, and is
 * believed once that is kept.
 */

import { useContext, useRef, useState } from 'react';

import { Icon } from '../components/lake/icons';
import type { MorningPart } from '../direction/types';
import type { DirectionGateway, MorningState } from '../views/direction/gateway';
import { cover, coverOf, uncover } from '../views/direction/morning';
import { useSnapshot } from '../views/direction/useDirection';
import { Problem } from './HabitRows';
import { GatewayContext } from './morning';
import { DOUBLE_TAP_MS } from './useHabits';

interface PartProps {
  part: MorningPart;
  morning: MorningState;
  gateway: DirectionGateway;
  /** Read again, so that what is shown is what was kept. */
  refresh: () => Promise<void>;
  onCovered: () => void;
}

function Part({ part, morning, gateway, refresh, onCovered }: PartProps) {
  const { covered, reportIds } = coverOf(morning, part.id);
  const [held, setHeld] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const landedAt = useRef(Number.NEGATIVE_INFINITY);

  const tap = async () => {
    if (busy.current || performance.now() - landedAt.current < DOUBLE_TAP_MS) return;
    // Known some other way, and not by a tap that could be taken back.
    if (covered && reportIds.length === 0) return;
    busy.current = true;
    setHeld(true);
    setFailed(false);
    try {
      if (covered) await uncover(gateway, reportIds);
      else await cover(gateway, part.id);
      landedAt.current = performance.now();
      await refresh();
      if (!covered) onCovered();
    } catch {
      setFailed(true);
    }
    busy.current = false;
    setHeld(false);
  };

  return (
    <li>
      <button type="button" role="checkbox" aria-checked={covered} className="hab-part" onClick={() => void tap()}>
        <span
          className="hab-ring"
          data-standing={covered ? 'kept' : 'blank'}
          data-held={held ? 'true' : undefined}
          aria-hidden="true"
        >
          <Icon name="check" strokeWidth={3} />
        </span>
        {part.label}
      </button>
      <Problem>{failed ? 'That was not saved. Nothing has changed; try again.' : null}</Problem>
    </li>
  );
}

function Parts({ gateway, onCovered }: { gateway: DirectionGateway; onCovered: () => void }) {
  const { snapshot, refresh } = useSnapshot(gateway);
  const lens = snapshot?.profile.preferences.workMorning;
  const morning = snapshot?.morning;
  if (!lens?.enabled || !morning?.inWindow || lens.parts.length === 0) return null;
  return (
    <ul className="hab-parts" aria-label="What it is for">
      {lens.parts.map(part => (
        <Part key={part.id} part={part} morning={morning} gateway={gateway} refresh={refresh} onCovered={onCovered} />
      ))}
    </ul>
  );
}

export function MorningParts({ onCovered }: { onCovered: () => void }) {
  const gateway = useContext(GatewayContext);
  return gateway === null ? null : <Parts gateway={gateway} onCovered={onCovered} />;
}
