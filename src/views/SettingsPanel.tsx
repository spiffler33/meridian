import type { ReactNode } from 'react';
import { useLayer, useLayers } from '../hooks/useLayer';
import { Icon } from '../components/lake/icons';
import { Sheet } from '../components/lake/Sheet';

type Panel = 'day' | 'pulse' | 'backup' | 'advanced';

function Mark({ kind }: { kind: Exclude<Panel, 'advanced'> }) {
  return (
    <span aria-hidden="true" className={'settings-mark mark-' + kind}>
      {kind === 'pulse' ? <Icon name="mic" size={22} /> : (
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {kind === 'day' ? <>
            <circle cx="12" cy="12" r="4.3" />
            <path d="M12 1v2.5M12 20.5V23M1 12h2.5M20.5 12H23M4 4l1.9 1.9M18.1 18.1 20 20M4 20l1.9-1.9M18.1 5.9 20 4"/>
          </> : <path d="M7 19h11a4.6 4.6 0 1 0-.5-9.2A6.9 6.9 0 0 0 4 11a4.2 4.2 0 0 0 3 8Z" />}
        </svg>
      )}
    </span>
  );
}

/** Use the same history, gestures, focus and reduced-motion rules as the lake. */
export function SettingsPanel({ id, title, summary, children, warn }: {
  id: Panel; title: string; summary?: string; children: ReactNode; warn?: boolean;
}) {
  const name = 'sheet:settings:' + id;
  const layer = useLayer(name);
  const layers = useLayers();
  return <>
    <button type="button" className={'settings-row' + (id === 'advanced' ? ' settings-advanced' : '')}
      onClick={layer.show} aria-haspopup="dialog" aria-label={title} aria-describedby={summary ? name : undefined}>
      {id !== 'advanced' && <Mark kind={id} />}
      <span className="settings-label">
        <strong>{title}</strong>
        {summary && <span className={warn ? 'settings-warning' : ''} id={name}>{summary}</span>}
      </span>
      <Icon name="chevron-right" size={19} />
    </button>
    <Sheet label={title} title={title} kicker="Settings" open={layer.open} onClose={layer.hide}
      behind={layer.open && layers.at(-1) !== name}>
      <div className="lkd-kit lkd settings-panel">{children}</div>
    </Sheet>
  </>;
}
