/**
 * The three things one tap deeper than the scene: why this heading, how one
 * area is going, and what has not been backed up.
 *
 * Each rises inside the scene's own frame and each is a layer, so Back closes
 * it and leaves the journal exactly as open as it was. The bodies are asked
 * for only while their sheet is up — the model computes an explanation on
 * demand — and what a body does not have, it leaves out. Nothing here fills a
 * silence with a sentence of its own.
 */

import { memo, useState } from 'react';

import { BackupStatus } from '../components/BackupStatus';
import { Sheet } from '../components/lake/Sheet';
import type { DayCell, ExplainedRef } from '../direction/types';
import { useLayer } from '../hooks/useLayer';
import { lightLayer } from './Lights';
import type { LightVM, NowModel } from './viewModel';
import { LIGHT_STATE_WORDS } from './viewModel';
import { cellWords, confidenceWords, dayInitial, dayWords, kindWords, sentenceCase, sourceWords } from './words';

// ============================================================================
// Shared pieces
// ============================================================================

/** Dated facts, one to a line: what, when, and how it is known. */
function Facts({ facts }: { facts: ExplainedRef[] }) {
  return (
    <ul className="now-facts">
      {facts.map(fact => (
        <li key={fact.ref}>
          <span className="now-fact-label">{fact.label}</span>
          <span className="lk-small">
            {dayWords(fact.day)} · {kindWords(fact.kind)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="now-part">
      <h3 className="lk-kicker">{title}</h3>
      {children}
    </section>
  );
}

// ============================================================================
// Why now?
// ============================================================================

function WhyBody({ model, onClose }: { model: NowModel; onClose: () => void }) {
  const { view, commands } = model;
  const { action, choices } = view;
  const why = model.explain();

  return (
    <>
      {view.caption ? <p className="lk-small now-caption-line">{view.caption}</p> : null}

      {why ? (
        <>
          <p className="lk-text">{why.reason}</p>
          <p className="lk-small">{confidenceWords(why.confidence)}</p>
        </>
      ) : null}

      {choices.length === 2 ? (
        <div className="now-options">
          {choices.map(choice => (
            <button
              key={choice.ref}
              type="button"
              className="lk-option"
              onClick={() => {
                commands.choose(choice.ref);
                onClose();
              }}
            >
              {choice.title}
            </button>
          ))}
        </div>
      ) : null}

      {action ? (
        <div className="now-options">
          <button
            type="button"
            className="lk-option lk-primary"
            onClick={() => {
              commands.act();
              onClose();
            }}
          >
            {action.ariaLabel}
          </button>
        </div>
      ) : null}

      {why && why.refs.length > 0 ? (
        <Part title="Based on">
          <Facts facts={why.refs} />
        </Part>
      ) : null}

      {why && why.influences.length > 0 ? (
        <Part title="In effect">
          <ul className="now-facts">
            {why.influences.map(influence => (
              <li key={influence.contextId}>
                <span className="now-fact-label">{influence.label}</span>
                <span className="lk-small">
                  {influence.through ? `through ${dayWords(influence.through)} · ` : ''}
                  {sourceWords(influence.source)}
                </span>
              </li>
            ))}
          </ul>
        </Part>
      ) : null}

      {why?.calendarNote ? <p className="lk-small now-part">{sentenceCase(why.calendarNote)}</p> : null}

      <div className="now-options">
        <button type="button" className="lk-option" onClick={() => commands.goDirection()}>
          Open Direction
        </button>
      </div>
    </>
  );
}

export function WhySheet({ model }: { model: NowModel }) {
  const layer = useLayer('sheet:why');
  return (
    <Sheet open={layer.open} onClose={layer.hide} label="Why now?" kicker="Why now?" title={model.view.headline}>
      <WhyBody model={model} onClose={layer.hide} />
    </Sheet>
  );
}

// ============================================================================
// One light
// ============================================================================

/**
 * Days as rings. A filled one has something recorded, a dashed one with a
 * point in it is a plan, and an empty one is a day nothing is known about —
 * which is not a day on which nothing happened, and is not drawn as one.
 */
function Days({ days, initials, label }: { days: DayCell[]; initials: boolean; label: string }) {
  return (
    <ol className="now-days" aria-label={label} data-initials={initials ? 'true' : undefined}>
      {days.map(cell => (
        <li key={cell.day}>
          <span className="now-day" data-state={cell.state} aria-hidden="true" />
          {initials ? (
            <span className="now-day-initial" aria-hidden="true">
              {dayInitial(cell.day)}
            </span>
          ) : null}
          <span className="now-sr">
            {dayWords(cell.day)}, {cellWords(cell.state)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function LightBody({ model, light }: { model: NowModel; light: LightVM }) {
  const { commands } = model;
  const detail = model.lightDetail(light.area);
  const [showMonth, setShowMonth] = useState(false);

  return (
    <div style={{ '--beam': light.color } as React.CSSProperties}>
      {detail ? (
        <>
          <p className="lk-text">{detail.account}</p>
          {detail.reason ? <Facts facts={[detail.reason]} /> : null}

          {detail.week.length > 0 ? (
            <Part title="Seven days">
              <Days days={detail.week} initials label="The last seven days" />
              {detail.month.length > 0 ? (
                <button
                  type="button"
                  className="lk-link now-month-link"
                  aria-expanded={showMonth}
                  onClick={() => setShowMonth(was => !was)}
                >
                  28 days
                </button>
              ) : null}
              {showMonth ? (
                <>
                  <Days days={detail.month} initials={false} label="The last 28 days" />
                  {detail.comparison ? <p className="lk-small now-comparison">{detail.comparison}</p> : null}
                </>
              ) : null}
            </Part>
          ) : null}

          {detail.direction ? (
            <Part title="Direction">
              <p className="lk-text">{detail.direction.text}</p>
            </Part>
          ) : null}

          {detail.intention ? (
            <Part title={`${detail.intention.year}`}>
              <p className="lk-text">{detail.intention.text}</p>
            </Part>
          ) : null}

          {detail.sources.length > 0 ? (
            <Part title="Sources">
              <Facts facts={detail.sources} />
            </Part>
          ) : null}
        </>
      ) : null}

      <div className="now-options">
        <button type="button" className="lk-option" onClick={() => commands.goDirection()}>
          Correct or adjust in Direction
        </button>
        <button type="button" className="lk-option" onClick={() => commands.goYear()}>
          Open Year
        </button>
      </div>
    </div>
  );
}

export function LightSheet({ model, light }: { model: NowModel; light: LightVM }) {
  const layer = useLayer(lightLayer(light.area));
  return (
    <Sheet
      open={layer.open}
      onClose={layer.hide}
      label={light.ariaLabel}
      kicker={`${light.label} / This week`}
      title={sentenceCase(LIGHT_STATE_WORDS[light.state])}
    >
      <LightBody model={model} light={light} />
    </Sheet>
  );
}

// ============================================================================
// Backup
// ============================================================================

export const BackupSheet = memo(function BackupSheet() {
  const layer = useLayer('sheet:backup');
  return (
    <Sheet open={layer.open} onClose={layer.hide} label="Backup" kicker="Backup" title="Not everything is backed up">
      <div className="now-backup-detail">
        <BackupStatus />
      </div>
    </Sheet>
  );
});
