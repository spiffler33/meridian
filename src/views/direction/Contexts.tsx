/**
 * Contexts — anything that tilts the days for a while.
 *
 * Not a season picker: there is no list of names to choose from, no mode, and
 * nothing to choose one of. Two that overlap are both shown, because both are
 * true, and ending one leaves the other alone.
 */

import { useState } from 'react';

import { Icon } from '../../components/lake/icons';
import { localDay as localDayOf, openContextLastDay } from '../../direction';
import type { Context } from '../../direction/types';
import { ContextEditor } from './ContextEditor';
import { daysBetween } from './days';
import { Keeping } from './Keeping';
import { AreaNames, Editor, Field, Outcome, Problem, Remove, Section } from './parts';
import { useDirection, useInlineEditor, useWrite } from './useDirection';
import { dateWords, daysWords, effectWords, nearDayWords, sentence, spanWords, windowWords } from './words';

// ============================================================================
// Where a context is in its life
// ============================================================================

type Phase = 'active' | 'upcoming' | 'ended';

/** How many local days an ended context stays in reach here. */
const RECENT_DAYS = 14;

function phaseOf(context: Context, nowMs: number): Phase {
  if (context.endedAtMs !== undefined) return 'ended';
  if (context.endMs !== undefined && nowMs >= context.endMs) return 'ended';
  return nowMs < context.startMs ? 'upcoming' : 'active';
}

/** The local day it stopped: the one the owner ended it on, or its own last day. */
function lastDayOf(context: Context, timeZone: string): string {
  if (context.endedAtMs !== undefined) return localDayOf(context.endedAtMs, timeZone);
  return context.endDay ?? context.startDay;
}

/** Open-ended and soft: it lasts for as long as the owner keeps saying it is true. */
function fades(context: Context): boolean {
  return context.endDay === undefined && context.strength === 'soft';
}

// ============================================================================
// One context
// ============================================================================

interface ContextRowProps {
  context: Context;
  phase: Phase;
  /** It was ended a moment ago, from this row, which has kept its place. */
  justEnded: boolean;
  onEnded: () => void;
}

function ContextRow({ context, phase, justEnded, onEnded }: ContextRowProps) {
  const { gateway, snapshot } = useDirection();
  const { failed, run } = useWrite();
  const { open, show, hide, opener } = useInlineEditor();
  const [affirmed, setAffirmed] = useState(false);
  const { localDay, timeZone } = snapshot;

  if (open) {
    return (
      <li>
        <ContextEditor context={context} onDone={hide} />
      </li>
    );
  }

  const byHand = context.endedAtMs !== undefined;
  // The review horizon: how far this one runs if nothing more is said about it.
  const horizon = phase === 'active' ? openContextLastDay(context, snapshot.profile.preferences, timeZone) : null;
  const since = byHand
    ? `ended ${nearDayWords(lastDayOf(context, timeZone), localDay)}`
    : horizon === null
      ? null
      : `${localDay > horizon ? 'faded' : 'fades'} after ${dateWords(horizon, localDay)}`;
  const facts = [
    since,
    context.strength === 'commitment' ? 'fixed' : null,
    context.pinned ? 'pinned' : null,
    context.heading ? `shown as “${context.heading}”` : null,
  ].filter(fact => fact !== null);

  return (
    <li>
      <p className="lkd-name">{context.label}</p>
      <p className="lk-small lkd-dates">{sentence(spanWords(context, localDay))}</p>
      <p className="lk-small">
        {sentence(effectWords(context.effect, context.areas.length > 0))}{' '}
        {context.areas.length > 0 ? <AreaNames areas={context.areas} /> : null}
        {context.window ? ` ${windowWords(context.window)}` : null}
      </p>
      {facts.length > 0 ? <p className="lk-small">{sentence(facts.join(' · '))}</p> : null}
      <Keeping kind="context" record={context} name={context.label} />

      <div className="lkd-actions">
        {horizon !== null ? (
          <button
            type="button"
            className="lk-link"
            aria-label={`Still true: ${context.label}`}
            onClick={() =>
              void run(async () => {
                await gateway.affirmContext(context.id);
                setAffirmed(true);
              })
            }
          >
            Still true
          </button>
        ) : null}
        {byHand ? (
          <button
            key="undo"
            type="button"
            className="lk-link"
            aria-label={`Undo ending ${context.label}`}
            autoFocus={justEnded}
            onClick={() => void run(() => gateway.reviveContext(context.id))}
          >
            Undo end
          </button>
        ) : (
          <button
            key="edit"
            ref={opener}
            type="button"
            className="lk-link"
            aria-label={`Edit ${context.label}`}
            onClick={show}
          >
            Edit
          </button>
        )}
        {phase === 'ended' ? null : (
          <button
            type="button"
            className="lk-link"
            aria-label={`End ${context.label}`}
            onClick={() =>
              void run(async () => {
                await gateway.endContext(context.id);
                onEnded();
              })
            }
          >
            End
          </button>
        )}
        <Remove
          what={context.label}
          onRemove={() => void run(() => gateway.removeContext(context.id))}
        />
      </div>
      {failed ? <Problem>That did not go through. Nothing has changed; try again.</Problem> : null}
      {/* Said on the day it was already said, it moves no date: the tap still has to be answered. */}
      <Outcome>{affirmed && horizon !== null ? 'Noted: still true today.' : null}</Outcome>
    </li>
  );
}

// ============================================================================
// The review horizon
// ============================================================================

/** A year of saying nothing. What is stored reads back only up to here. */
const MAX_FADE_DAYS = 366;

function FadeEditor({ onDone }: { onDone: () => void }) {
  const { gateway, snapshot } = useDirection();
  const { failed, run } = useWrite();
  const [text, setText] = useState(String(snapshot.profile.preferences.openContextFadeDays));
  const [attempt, setAttempt] = useState(0);

  const days = text.trim() === '' ? NaN : Number(text);
  const error =
    Number.isInteger(days) && days >= 1 && days <= MAX_FADE_DAYS ? null : `A whole number of days, 1 to ${MAX_FADE_DAYS}.`;

  const save = async () => {
    if (error !== null) {
      setAttempt(attempt + 1);
      return;
    }
    if (await run(() => gateway.saveFadeDays(days))) onDone();
  };

  return (
    <Editor
      label="When an open-ended context fades"
      failed={failed}
      attempt={attempt}
      onSave={() => void save()}
      onCancel={onDone}
    >
      <Field label="Days until it fades" error={attempt > 0 ? error : null}>
        {wiring => (
          <input
            {...wiring}
            type="text"
            inputMode="numeric"
            className="lk-field lkd-short"
            autoFocus
            value={text}
            onChange={event => setText(event.target.value)}
          />
        )}
      </Field>
    </Editor>
  );
}

function Fading() {
  const { snapshot } = useDirection();
  const { open, show, hide, opener } = useInlineEditor();
  if (open) return <FadeEditor onDone={hide} />;
  return (
    <div className="lkd-said">
      <p className="lk-small">
        An open-ended context fades after {daysWords(snapshot.profile.preferences.openContextFadeDays)}, unless you say
        it is still true.
      </p>
      <button
        ref={opener}
        type="button"
        className="lk-link"
        aria-label="Change when an open-ended context fades"
        onClick={show}
      >
        Change
      </button>
    </div>
  );
}

// ============================================================================
// The section
// ============================================================================

/** In date order; the id settles a tie, so two that begin together never swap places. */
function byStart(a: Context, b: Context): number {
  return a.startMs - b.startMs || (a.id < b.id ? -1 : 1);
}

export function Contexts() {
  const { snapshot } = useDirection();
  const { nowMs, localDay, timeZone, profile } = snapshot;
  const { open: adding, show, hide, opener } = useInlineEditor();
  // Ended from here a moment ago. Each keeps the place it had, with its undo
  // under the thumb that ended it, rather than jumping to another list.
  const [held, setHeld] = useState<Readonly<Record<string, Phase>>>({});

  const placeOf = (context: Context): Phase =>
    (context.endedAtMs === undefined ? undefined : held[context.id]) ?? phaseOf(context, nowMs);
  const placed = (phase: Phase) => profile.contexts.filter(context => placeOf(context) === phase);
  const active = placed('active').sort(byStart);
  const upcoming = placed('upcoming').sort(byStart);
  const ended = placed('ended')
    .filter(context => daysBetween(lastDayOf(context, timeZone), localDay) <= RECENT_DAYS)
    .sort((a, b) => byStart(b, a));
  const none = active.length + upcoming.length + ended.length === 0;

  const list = (contexts: Context[], place: Phase) => (
    <ul className="lkd-list lkd-open">
      {contexts.map(context => (
        <ContextRow
          key={context.id}
          context={context}
          phase={phaseOf(context, nowMs)}
          justEnded={context.id in held}
          onEnded={() => setHeld(places => ({ ...places, [context.id]: place }))}
        />
      ))}
    </ul>
  );

  return (
    <Section title="Contexts">
      {none && !adding ? (
        <p className="lk-small">
          None. A context is anything that tilts the days for a while: it has a beginning and, if you know it, an end.
        </p>
      ) : null}
      {!none && active.length === 0 ? <p className="lk-small">None in force right now.</p> : null}
      {active.length > 0 ? list(active, 'active') : null}
      {upcoming.length > 0 ? (
        <>
          <h3 className="lk-kicker lkd-sub">Coming up</h3>
          {list(upcoming, 'upcoming')}
        </>
      ) : null}
      {ended.length > 0 ? (
        <>
          <h3 className="lk-kicker lkd-sub">Recently ended</h3>
          {list(ended, 'ended')}
        </>
      ) : null}
      {[...active, ...upcoming].some(fades) ? <Fading /> : null}
      {adding ? (
        <ContextEditor onDone={hide} />
      ) : (
        <button ref={opener} type="button" className="lk-link lkd-add" onClick={show}>
          <Icon name="plus" />
          Add a context
        </button>
      )}
    </Section>
  );
}
