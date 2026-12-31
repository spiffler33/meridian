/**
 * The doorway to everything that was here before the lake.
 *
 * Plain routes, one tap each. The names are the ones those views have always
 * had, so nothing has to be learnt again to be found again.
 */

import { Icon } from '../../components/lake/icons';
import type { ViewType } from '../../types';
import { Section } from './parts';

const ROUTES: { view: ViewType; label: string }[] = [
  { view: 'tower', label: 'Tower' },
  { view: 'habits', label: 'Habits' },
  { view: 'pulse', label: 'Pulse history' },
  { view: 'read', label: 'Read' },
  { view: 'year', label: 'Year' },
  { view: 'settings', label: 'Settings' },
];

export function More({ onViewChange }: { onViewChange: (view: ViewType) => void }) {
  return (
    <Section title="More">
      <ul className="lkd-list">
        {ROUTES.map(({ view, label }) => (
          <li key={view}>
            <button type="button" className="lkd-row" onClick={() => onViewChange(view)}>
              <span className="lkd-row-words">{label}</span>
              <Icon name="chevron-right" />
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}
