/**
 * The three things one tap deeper than the scene: why this heading, one light,
 * and what has not been backed up.
 *
 * Each rises inside the scene's own frame and each is a layer, so Back closes
 * it and leaves the journal exactly as open as it was. The bodies are asked
 * for only while their sheet is up — the model computes an explanation on
 * demand — and what a body does not have, it leaves out. Nothing here fills a
 * silence with a sentence of its own.
 */

import { memo, useId, useState } from 'react';

import { BackupStatus } from '../components/BackupStatus';
import { Icon } from '../components/lake/icons';
import { Sheet } from '../components/lake/Sheet';
import type { HabitSummary } from '../direction/habitTypes';
import type { DayCell, ExplainedRef, LightDetail } from '../direction/types';
import { useLayer, useLayers } from '../hooks/useLayer';
import { openLayer } from '../lib/layers';
import { HabitRows } from './HabitRows';
import { addGoalLayer, countGoalLayer } from './goalLayer';
import { lightLayer } from './Lights';
import type { Habits } from './useHabits';
import type { LightVM, NowModel } from './viewModel';
import { LIGHT_STATE_WORDS } from './viewModel';
import { WORLDS, groupsOf, openingOf } from './worlds';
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

/**
 * How the area has been going: the account, what it rests on, seven days and
 * twenty-eight, the owner's own words for it, and where each fact came from.
 * `said` is what the sheet has shown already, which is not said twice.
 */
function Review({ model, detail, said }: { model: NowModel; detail: LightDetail | null; said: ReadonlySet<string> }) {
  const { commands } = model;
  const [showMonth, setShowMonth] = useState(false);

  return (
    <>
      {detail ? (
        <>
          {said.has(detail.account) ? null : <p className="lk-text">{detail.account}</p>}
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
                  {/* A comparison needs four weeks to compare. Until there are, what there is to
                      say is what was recorded, and one line of it is enough to say it. */}
                  {detail.comparison ? <p className="lk-small now-comparison">{detail.comparison}</p> : null}
                  {detail.comparison
                    ? null
                    : detail.facts?.map(fact => (
                        <p key={fact} className="lk-small now-comparison">
                          {fact}
                        </p>
                      ))}
                </>
              ) : null}
            </Part>
          ) : null}

          {detail.direction && !said.has(detail.direction.text) ? (
            <Part title="Direction">
              <p className="lk-text">{detail.direction.text}</p>
            </Part>
          ) : null}

          {detail.intention && !said.has(detail.intention.text) ? (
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
    </>
  );
}

/** What the owner has said about an area that there is nothing to count in. Its words, and no circle. */
function Sentences({ sentences, editable }: { sentences: NonNullable<LightDetail['sentences']>; editable: boolean }) {
  if (sentences.length === 0) return null;
  return (
    <ul className="hab-words">
      {sentences.map(({ goalId, text }) => (
        <li key={goalId}>
          <p>{text}</p>
          {editable ? (
            <button
              type="button"
              className="lk-link"
              aria-haspopup="dialog"
              aria-label={`Count it: ${text}`}
              onClick={() => openLayer(countGoalLayer(goalId))}
            >
              Count it
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * Habits come first, then the owner's own sentences, and the sheet is as tall
 * as they are. How the week has gone is under them, one tap deeper, unless the
 * light is asking for something: then why is the first thing said. An area with
 * no habit is its week, as it always was.
 */
/** The way to a new one, in the one place it is asked for. */
function AddHabit({ light }: { light: LightVM }) {
  return (
    <button
      type="button"
      className="lk-link hab-add"
      aria-haspopup="dialog"
      aria-label={`Add a habit to ${light.label}`}
      onClick={() => openLayer(addGoalLayer(light.area))}
    >
      <Icon name="plus" />
      Add a habit
    </button>
  );
}

interface LightBodyProps {
  model: NowModel;
  light: LightVM;
  rows: HabitSummary[];
  habits: Habits;
  /** Whether there is an editor to open. */
  editable: boolean;
}

/**
 * What the year is for here, in the owner's words, under the light's own name.
 * It is not waiting to be counted, and nothing is offered to be done about it.
 */
function Intention({ intention }: { intention: NonNullable<LightDetail['intention']> }) {
  return (
    <p className="hab-intention">
      <span className="lk-kicker">{intention.year}</span>
      {intention.text}
    </p>
  );
}

function LightBody({ model, light, rows, habits, editable }: LightBodyProps) {
  const detail = model.lightDetail(light.area);
  // One that is itself a habit says so on its row, under its own name.
  const intention = rows.some(row => row.goalId === detail?.intention?.goalId) ? undefined : detail?.intention;
  const sentences = (detail?.sentences ?? []).filter(sentence => sentence.goalId !== intention?.goalId);
  const [showWeek, setShowWeek] = useState(false);
  const week = useId();
  const words = [...rows.map(row => row.title), ...sentences.map(sentence => sentence.text), ...(intention === undefined ? [] : [intention.text])];
  const yearly = intention === undefined ? null : <Intention intention={intention} />;

  if (rows.length === 0) {
    return (
      <>
        {yearly}
        <Sentences sentences={sentences} editable={editable} />
        {editable ? <AddHabit light={light} /> : null}
        <Review model={model} detail={detail} said={new Set(words)} />
      </>
    );
  }

  const why = light.state === 'attention' ? (detail?.account ?? null) : null;
  // Needing something is the one thing to be said before anything else.
  const said = <Sentences sentences={sentences} editable={editable} />;
  // Self is mostly what somebody wrote for themselves, and opens with it.
  const wordsFirst = light.area === 'self';
  const opening = why === null ? openingOf(light.area, rows, habits.month) : null;
  return (
    <>
      {yearly}
      {why === null ? null : <p className="lk-text hab-why">{why}</p>}
      {opening === null ? null : <p className={yearly === null ? 'hab-opening' : 'lk-text hab-lately'}>{opening}</p>}
      {wordsFirst ? said : null}
      <HabitRows groups={groupsOf(light.area, rows)} habits={habits} label={`${light.label} today`} />
      {wordsFirst ? null : said}
      <div className="hab-foot">
      <button
        type="button"
        className="lk-link hab-week"
        aria-expanded={showWeek}
        aria-controls={week}
        onClick={() => setShowWeek(was => !was)}
      >
        This week
        <Icon name={showWeek ? 'chevron-up' : 'chevron-down'} />
      </button>
      {editable ? <AddHabit light={light} /> : null}
      </div>
      <div id={week}>
        {showWeek ? <Review model={model} detail={detail} said={new Set(why === null ? words : [...words, why])} /> : null}
      </div>
    </>
  );
}

export interface LightSheetProps {
  model: NowModel;
  light: LightVM;
  habits: Habits;
  editable: boolean;
}

export function LightSheet({ model, light, habits, editable }: LightSheetProps) {
  const layer = useLayer(lightLayer(light.area));
  const layers = useLayers();
  const behind = layer.open && layers.at(-1) !== lightLayer(light.area);
  const { ready } = model.view;
  return (
    <Sheet
      open={layer.open}
      onClose={layer.hide}
      label={light.label}
      world={light}
      kicker={ready ? sentenceCase(LIGHT_STATE_WORDS[light.state]) : undefined}
      title={
        <span className="hab-name">
          <span className="hab-emblem" aria-hidden="true">
            <Icon name={WORLDS[light.area].emblem} strokeWidth={1.7} />
          </span>
          {light.label}
        </span>
      }
      behind={layer.open && behind}
    >
      {/* Before the first projection there is a light and nothing to say about it. */}
      {ready ? (
        <div className="hab" style={{ '--beam': light.color } as React.CSSProperties} data-area={light.area}>
          <LightBody model={model} light={light} rows={habits.summaries(light.area)} habits={habits} editable={editable} />
        </div>
      ) : null}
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
