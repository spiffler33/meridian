/**
 * Direction — what the owner has said about how they want to live, and why
 * Meridian is pointing where it is.
 *
 * FOUNDATION PLACEHOLDER. The routes to the older tools are real already, so
 * nothing that worked before Now is more than two taps from the lake.
 */

import { BackupStatus } from '../components/BackupStatus';
import type { ViewType } from '../types';

export function DirectionView({ onViewChange }: { onViewChange: (view: ViewType) => void }) {
  const routes: { view: ViewType; label: string }[] = [
    { view: 'now', label: 'Now' },
    { view: 'tower', label: 'Tower' },
    { view: 'habits', label: 'Habits' },
    { view: 'pulse', label: 'Pulse' },
    { view: 'year', label: 'Year' },
    { view: 'read', label: 'Read' },
    { view: 'settings', label: 'Settings' },
  ];
  return (
    <div className="lk" style={{ minHeight: '100dvh', background: 'var(--lk-paper)' }}>
      <div style={{ maxWidth: 480, margin: '0 auto', padding: 'max(24px, 6.4cqw)' }}>
        <div className="lk-kicker">Direction</div>
        <h1 className="lk-title">This week</h1>
        <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>
          {routes.map(route => (
            <button key={route.view} type="button" className="lk-option" onClick={() => onViewChange(route.view)}>
              {route.label}
            </button>
          ))}
        </div>
        <div style={{ marginTop: 24 }}>
          <BackupStatus />
        </div>
      </div>
    </div>
  );
}
