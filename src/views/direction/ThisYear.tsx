/**
 * This year — the intentions that were written, and the door to the Year view.
 *
 * An area without one is not listed. There is no blank to fill and nothing that
 * counts how many of the five have been.
 */

import { Icon } from '../../components/lake/icons';
import { AREAS } from '../../direction/types';
import type { ViewType } from '../../types';
import { yearOf } from './days';
import { Dot, Section } from './parts';
import { useDirection } from './useDirection';
import { areaLabel } from './words';

export function ThisYear({ onViewChange }: { onViewChange: (view: ViewType) => void }) {
  const { snapshot } = useDirection();
  const { goals, preferences } = snapshot.profile;
  const year = yearOf(snapshot.localDay);
  const intentions = AREAS.flatMap(area =>
    goals.filter(goal => goal.active && goal.area === area && goal.intentionYear === year)
  );

  return (
    <Section title="This year">
      {intentions.length === 0 ? (
        <p className="lk-small">No intentions written for {year}.</p>
      ) : (
        <ul className="lkd-year">
          {intentions.map(goal => (
            <li key={goal.id}>
              <Dot area={goal.area} />
              <span>
                <span className="lk-small">{areaLabel(preferences.labels, goal.area)}</span>
                <span className="lk-text lkd-own">{goal.text}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="lk-link lkd-add" onClick={() => onViewChange('year')}>
        Open the year
        <Icon name="chevron-right" />
      </button>
    </Section>
  );
}
