/**
 * A light's habits, one to a row: its name and how it stands on the left, and
 * today's circle on the right, under the thumb.
 *
 * They are two controls. The circle says something about today. The rest of the
 * row opens the habit's own month and says nothing about anything.
 */

import { Fragment, useId, useRef } from 'react';

import { Icon } from '../components/lake/icons';
import type { HabitDay, HabitSummary } from '../direction/habitTypes';
import type { Area } from '../direction/types';
import { openLayer } from '../lib/layers';
import { HabitMark } from './HabitMark';
import { habitLayer } from './habitLayer';
import { rowFacts } from './habitWords';
import { isMorning } from './morning';
import { MorningParts } from './MorningParts';
import { byOwnTap, standingOf } from './standing';
import type { Habits } from './useHabits';
import { useSourceAnswer } from './useSourceAnswer';
import { sentenceCase } from './words';
import type { Group, Traced } from './worlds';
import { WORLDS, traceOf } from './worlds';

/** What a day is resting on that is not the owner's own tap, newest first. While that tap is there, nothing needs explaining. */
export function otherSources(day: HabitDay) {
  return byOwnTap(day) ? [] : day.sources;
}

/**
 * A control that has just done its work, and is about to go with the line it
 * was on. If it held the focus, `next` takes it: focus left on nothing takes
 * Tab and Escape out of the sheet with it.
 */
export function handingOn(event: React.MouseEvent<HTMLElement>, act: () => void, next: () => HTMLElement | null): void {
  const had = event.detail === 0 || document.activeElement === event.currentTarget;
  act();
  if (had) next()?.focus({ preventScroll: true });
}

export interface SourceLineProps {
  habit: HabitSummary;
  day: HabitDay;
  habits: Habits;
  /** Where focus goes once the line it was on has gone. */
  next: () => HTMLElement | null;
  correct: React.Ref<HTMLButtonElement>;
  lit: boolean;
}

/**
 * Says what is keeping a day as it is when that is not the owner's own tap, and
 * offers the one correction there is: that it is wrong.
 */
export function SourceLine({ habit, day, habits, next, correct, lit }: SourceLineProps) {
  const [newest] = otherSources(day);
  if (newest === undefined) return null;
  // Their own doing is taken back. Only what something else said can be wrong.
  const words = newest.source === 'manual' ? 'Take it back' : 'Not right';
  return (
    <div className="hab-source" data-lit={lit ? 'true' : undefined}>
      <span className="lk-small">{newest.label}</span>
      <button
        ref={correct}
        type="button"
        className="lk-link"
        aria-label={`${words}. Take “${newest.label}” off ${habit.title}`}
        onClick={event => handingOn(event, () => habits.retract(habit, day, newest.observationId), next)}
      >
        {words}
      </button>
    </div>
  );
}

/** What did not happen. Said where it was asked for, in words, and never by a colour alone. */
export function Problem({ children }: { children: string | null }) {
  return (
    <p role="alert" className="lk-small hab-problem">
      {children}
    </p>
  );
}

/** The last days, with today at the right-hand end. Its month says the same in words, so this is only for the eye. */
function Trace({ area, days }: { area: Area; days: Traced[] }) {
  if (days.length === 0) return null;
  return (
    <span className="hab-trace" data-mark={WORLDS[area].trace.mark} aria-hidden="true">
      {days.map(({ day, standing, isToday }) => (
        <span key={day} data-standing={standing} data-today={isToday ? 'true' : undefined} />
      ))}
    </span>
  );
}

export function HabitRow({ habit, habits }: { habit: HabitSummary; habits: Habits }) {
  const { goalId, title, kind, today } = habit;
  const facts = rowFacts(habit);
  const trace = traceOf(habit, habits.month, WORLDS[habit.area].trace.days);
  const open = useRef<HTMLButtonElement>(null);
  const circle = useRef<HTMLButtonElement>(null);
  const { correct, lit, answer } = useSourceAnswer();

  const onTap = () => {
    if (habits.tap(habit, today) === 'elsewhere') answer();
  };

  return (
    <li className="hab-row" data-sourced={otherSources(today).length > 0 ? 'true' : undefined}>
      <button
        ref={open}
        type="button"
        className="hab-open"
        aria-haspopup="dialog"
        onClick={() => openLayer(habitLayer(goalId))}
      >
        <span className="hab-title">
          {title}
          <Icon name="chevron-right" />
        </span>
        {facts.now === null ? null : <span className="hab-now">{sentenceCase(facts.now)}</span>}
        {facts.history.length === 0 ? null : (
          <span className="hab-history">
            {facts.history.map((fact, at) => (
              <Fragment key={fact}>
                {at === 0 ? null : ' · '}
                <span>{at === 0 ? sentenceCase(fact) : fact}</span>
              </Fragment>
            ))}
          </span>
        )}
        <Trace area={habit.area} days={trace} />
        <span className="now-sr">Open its month</span>
      </button>
      <HabitMark
        ref={circle}
        title={title}
        kind={kind}
        day={today}
        when="today"
        held={habits.held(goalId, today)}
        onTap={habit.checkable ? onTap : undefined}
      />
      <SourceLine
        habit={habit}
        day={today}
        habits={habits}
        next={() => circle.current ?? open.current}
        correct={correct}
        lit={lit}
      />
      {isMorning(habit) && standingOf(kind, today.status) === 'blank' ? (
        <MorningParts onCovered={() => habits.answerIfKept(habit, today)} />
      ) : null}
      <Problem>{habits.problem(goalId, today)}</Problem>
    </li>
  );
}

/**
 * A light's habits, in the order it was given them. Every one is a row, whether
 * or not there is a number behind it: a walk that is ticked when it happens is
 * as much a habit as three a week.
 */
export function HabitRows({ groups, habits, label }: { groups: Group[]; habits: Habits; label: string }) {
  const id = useId();
  return groups.map(({ sort, title, rows }) => (
    <section key={sort} className="hab-group" data-sort={sort}>
      {title === null ? null : (
        <h3 id={`${id}-${sort}`} className="hab-group-name">
          {title}
        </h3>
      )}
      <ul className="hab-list" aria-label={title !== null ? undefined : sort === 'morning' ? 'The morning' : label} aria-labelledby={title === null ? undefined : `${id}-${sort}`}>
        {rows.map(habit => (
          <HabitRow key={habit.goalId} habit={habit} habits={habits} />
        ))}
      </ul>
    </section>
  ));
}
