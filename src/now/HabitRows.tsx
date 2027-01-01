/**
 * A light's habits, one to a row: its name and how it stands on the left, and
 * today's circle on the right, under the thumb.
 *
 * They are two controls. The circle says something about today. The rest of the
 * row opens the habit's own month and says nothing about anything.
 */

import { useRef } from 'react';

import { Icon } from '../components/lake/icons';
import type { HabitDay, HabitSummary } from '../direction/habitTypes';
import { openLayer } from '../lib/layers';
import { HabitMark } from './HabitMark';
import { habitLayer } from './habitLayer';
import { rowFacts } from './habitWords';
import { byOwnTap } from './standing';
import type { Habits } from './useHabits';
import { useSourceAnswer } from './useSourceAnswer';
import { sentenceCase } from './words';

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
  return (
    <div className="hab-source" data-lit={lit ? 'true' : undefined}>
      <span className="lk-small">{newest.label}</span>
      <button
        ref={correct}
        type="button"
        className="lk-link"
        aria-label={`Not right. Take “${newest.label}” off ${habit.title}`}
        onClick={event => handingOn(event, () => habits.retract(habit, day, newest.observationId), next)}
      >
        Not right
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

export function HabitRow({ habit, habits }: { habit: HabitSummary; habits: Habits }) {
  const { goalId, title, kind, today } = habit;
  const facts = rowFacts(habit);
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
        {facts.history === null ? null : <span className="hab-history">{sentenceCase(facts.history)}</span>}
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
      <Problem>{habits.problem(goalId, today)}</Problem>
    </li>
  );
}

/**
 * A light's habits, in the order it was given them. Every one is a row, whether
 * or not there is a number behind it: a walk that is ticked when it happens is
 * as much a habit as three a week.
 */
export function HabitRows({ rows, habits, label }: { rows: HabitSummary[]; habits: Habits; label: string }) {
  return (
    <ul className="hab-list" aria-label={label}>
      {rows.map(habit => (
        <HabitRow key={habit.goalId} habit={habit} habits={habits} />
      ))}
    </ul>
  );
}
