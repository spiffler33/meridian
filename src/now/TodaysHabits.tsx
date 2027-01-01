/**
 * Today's habits, folded away at the foot of the Field Journal.
 *
 * It is there for a day when they are all to be seen in one place, and it is
 * shut until somebody opens it, every time the journal is. It lists what is
 * asked today and can be tapped, from every light that has any, and it never
 * says how many of them there are or how many are done: there is no such thing
 * here as having finished the list. They are the same circles the lights have,
 * a ceiling's among them, and mean the same.
 *
 * The lights stand just above this paper, so a circle tapped here is answered
 * on the water at once.
 */

import { useEffect, useId, useRef, useState } from 'react';

import { Icon } from '../components/lake/icons';
import type { HabitSummary } from '../direction/habitTypes';
import { openLayer } from '../lib/layers';
import { HabitMark } from './HabitMark';
import { Problem, SourceLine } from './HabitRows';
import { habitLayer } from './habitLayer';
import { statusWords } from './habitWords';
import type { Habits } from './useHabits';
import { useSourceAnswer } from './useSourceAnswer';
import { FOLDED_AFTER_MS } from './usePaperFit';
import type { LightVM } from './viewModel';

function prefersStillness(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function Row({ habit, light, habits }: { habit: HabitSummary; light: LightVM; habits: Habits }) {
  const circle = useRef<HTMLButtonElement>(null);
  const { correct, lit, answer } = useSourceAnswer();
  // A check says "done" by itself. What a ceiling's circle has been told is not
  // as plain from its drawing, so it is there in a word.
  const spoken = habit.today.status === 'confirmed' || habit.today.status === 'missed';
  const said = habit.kind === 'ceiling' && spoken ? statusWords(habit.kind, habit.today.status) : null;
  // And before it has been told anything, what a tap would say: for a ceiling that is the opposite of what a
  // bare circle beside its name suggests, and here there is no heading over it to say so.
  const asks = habit.kind === 'ceiling' && !spoken ? 'clear today?' : null;
  return (
    <li className="now-habit" data-area={light.area} style={{ '--beam': light.color } as React.CSSProperties}>
      <button type="button" className="now-habit-open" aria-haspopup="dialog" onClick={() => openLayer(habitLayer(habit.goalId))}>
        <span className="now-habit-title">{habit.title}</span>
        <span className="now-habit-area">
          {light.label}
          {said === null ? null : ` · ${said}`}
          {asks === null ? null : ` · ${asks}`}
        </span>
        <span className="now-sr">Open its month</span>
      </button>
      <HabitMark
        ref={circle}
        title={habit.title}
        kind={habit.kind}
        day={habit.today}
        when="today"
        held={habits.held(habit.goalId, habit.today)}
        onTap={() => {
          if (habits.tap(habit, habit.today) === 'elsewhere') answer();
        }}
      />
      <SourceLine habit={habit} day={habit.today} habits={habits} next={() => circle.current} correct={correct} lit={lit} />
      <Problem>{habits.problem(habit.goalId, habit.today)}</Problem>
    </li>
  );
}

export interface TodaysHabitsProps {
  habits: Habits;
  lights: readonly LightVM[];
  /** Whether the journal is open. Folding it puts this away too, once nobody can see it go. */
  journalOpen: boolean;
  pageRef: React.RefObject<HTMLDivElement | null>;
}

export function TodaysHabits({ habits, lights, journalOpen, pageRef }: TodaysHabitsProps) {
  const [open, setOpen] = useState(false);
  const section = useRef<HTMLElement>(null);
  const list = useId();

  useEffect(() => {
    if (journalOpen) return;
    const timer = window.setTimeout(() => setOpen(false), FOLDED_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [journalOpen]);

  // Opened at the foot of the page, it would open out of sight. Bring its head
  // to the top, as far as the page goes.
  useEffect(() => {
    const page = pageRef.current;
    if (!open || !page || !section.current) return;
    const top = section.current.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
    page.scrollTo?.({ top, behavior: prefersStillness() ? 'auto' : 'smooth' });
  }, [open, pageRef]);

  const rows = lights.flatMap(light =>
    habits
      .summaries(light.area)
      .filter(habit => habit.checkable)
      .map(habit => ({ habit, light }))
  );
  if (rows.length === 0) return null;

  return (
    <section ref={section} className="now-habits">
      <h2>
        <button type="button" aria-expanded={open} aria-controls={list} onClick={() => setOpen(was => !was)}>
          <span className="now-kicker">Today’s habits</span>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} />
        </button>
      </h2>
      <ul id={list}>{open ? rows.map(({ habit, light }) => <Row key={habit.goalId} habit={habit} light={light} habits={habits} />) : null}</ul>
    </section>
  );
}
