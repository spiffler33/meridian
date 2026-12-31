/**
 * Now — Lakeside and the Field Journal.
 *
 * FOUNDATION PLACEHOLDER. It proves the pipeline end to end — the locked
 * painting and faces load from their pinned files, the model reaches the
 * screen, the journal is a layer Back can close — and nothing more. The scene
 * that replaces it is built against docs/meridian-2027/DESIGN.md.
 */

import lake from '../assets/lakeside/lake.webp';
import { useLayer } from '../hooks/useLayer';
import type { NowModel } from './viewModel';

export interface NowViewProps {
  model: NowModel;
  /**
   * Rendered inside the scene's sheet boundary. The shell passes the Pulse
   * capture sheet here, so that it rises inside the same frame as the lake.
   */
  children?: React.ReactNode;
}

export function NowView({ model, children }: NowViewProps) {
  const journal = useLayer('journal');
  const { view, commands } = model;

  return (
    <div
      className="lk"
      style={{
        position: 'fixed',
        inset: 0,
        overflow: 'hidden',
        backgroundColor: 'var(--lk-sky)',
        backgroundImage: `url(${lake})`,
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'center top',
        backgroundSize: '100% auto',
      }}
    >
      <button
        type="button"
        onClick={commands.goDirection}
        aria-label="Meridian direction"
        style={{ position: 'absolute', top: '5.75%', left: '24%', width: '52%', minHeight: 44 }}
        className="lk-kicker"
      >
        MERIDIAN
      </button>
      <div style={{ position: 'absolute', top: '13.3%', left: '4%', width: '92%', textAlign: 'center' }}>
        <div className="lk-kicker">{view.dateLabel}</div>
        <div className="lk-title">{view.headline}</div>
        {view.caption ? <div className="lk-text">{view.caption}</div> : null}
      </div>
      <button
        type="button"
        onClick={journal.open ? journal.hide : journal.show}
        aria-expanded={journal.open}
        aria-label={view.pill.ariaLabel}
        className="lk-option"
        style={{ position: 'absolute', top: '77.7%', left: '18%', width: '64%', justifyContent: 'center' }}
      >
        {view.pill.time ? `${view.pill.time} ` : ''}
        {view.pill.text}
      </button>
      {children}
    </div>
  );
}
