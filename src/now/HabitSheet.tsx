/**
 * One habit's own sheet: its month, its run, and any one day of it.
 *
 * The month is drawn in the lake's own terms. A day that was kept — done, or
 * for a ceiling clear — is a small light under its date, and a run is the string
 * those lights hang on. A blank day is a date with nothing under it, and nothing
 * here remarks on it; a day that has not come cannot be touched.
 *
 * A day can be opened, and that is the one place where the other thing can be
 * said: that it was not done, or that it happened. It is a control of its own,
 * because it is a different thing to say from taking a tap back, and this is
 * also where a source that is wrong is corrected.
 */

import { useEffect, useId, useRef, useState } from 'react';

import { Icon } from '../components/lake/icons';
import { Sheet } from '../components/lake/Sheet';
import { dayLabel } from '../direction';
import type { HabitDay, HabitKind, HabitMonth, HabitSummary } from '../direction/habitTypes';
import { useLayers } from '../hooks/useLayer';
import { closeLayer, openLayer } from '../lib/layers';
import { Problem, handingOn } from './HabitRows';
import { DayLight, HabitMark } from './HabitMark';
import { editGoalLayer } from './goalLayer';
import { habitOpen } from './habitLayer';
import {
  addMonths,
  againstWords,
  beforeWords,
  besideWords,
  countWords,
  dayAmountWords,
  dayNumber,
  dayWords,
  keptDays,
  keptWords,
  monthName,
  monthOf,
  monthTitle,
  periodWords,
  runLength,
  runOf,
  spanWords,
  statusWords,
  sumWords,
} from './habitWords';
import { isMorning } from './morning';
import { columns, moveFrom, weeksOf } from './month';
import { standingOf } from './standing';
import type { Habits } from './useHabits';
import type { LightVM } from './viewModel';
import { sentenceCase } from './words';
import { WORLDS } from './worlds';

// ============================================================================
// The figures
// ============================================================================

/**
 * The month's days and the run, each once, in the heading's face. There is no
 * third figure and no sum of the two. Of a ceiling, that it happened is said
 * under them in a line of its own: it is a fact, and it is not a figure. The
 * month's own sentences (`HabitMonth.facts`) are not drawn: they say these same
 * counts, for a place where there are no figures.
 */
function Figures({ kind, month }: { kind: HabitKind; month: HabitMonth }) {
  const { counts, streak } = month;
  const days = keptWords(kind, keptDays(kind, counts));
  const run = runOf(streak);
  const before =
    beforeWords(streak) === null || streak.last === undefined ? null : `${runLength(streak.last.length, streak.unit)} before that`;
  const beside = besideWords(kind, counts);
  const sum = sumWords(month);
  const often = kind === 'ceiling' || counts.times === counts.days ? '' : `, ${countWords(counts.times, 'times')}`;
  const span = run?.from === undefined || run.to === undefined ? '' : `, ${spanWords(run.from, run.to)}`;
  return (
    <>
      {days === null && run === null ? null : (
        <div className="hab-figures">
          {days === null ? null : (
            <p>
              <span className="hab-figure">{days}</span> in {monthName(month.month)}
              {often}
            </p>
          )}
          {run === null ? null : (
            <p>
              <span className="hab-figure">{runLength(run.length, run.unit)}</span>{' '}
              {run.current ? `in a row${before === null ? '' : `, ${before}`}` : `last run${span}`}
            </p>
          )}
        </div>
      )}
      {beside === null ? null : (
        <p className="lk-small hab-fact">
          {sentenceCase(beside)} in {monthName(month.month)}.
        </p>
      )}
      {sum === null ? null : <p className="lk-small hab-fact">{sentenceCase(sum)}.</p>}
    </>
  );
}

// ============================================================================
// The calendar
// ============================================================================

const WEEKDAYS: readonly string[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

interface CalendarProps {
  month: HabitMonth;
  habit: HabitSummary;
  picked: string | null;
  onPick: (day: string) => void;
  onPage: (by: -1 | 1) => void;
}

/**
 * A month, as a grid. One Tab stop, with the arrows to move about in it: thirty
 * stops between the head of the sheet and the day below would be thirty reasons
 * not to use a keyboard.
 */
function Calendar({ month, habit, picked, onPick, onPage }: CalendarProps) {
  const title = useId();
  const grid = useRef<HTMLTableElement>(null);
  const today = habit.today.day;
  const weeks = weeksOf(month, today);

  // Where the one stop is: wherever the focus last was, else the day that is
  // open, else today, else the first.
  const days = month.days.filter(day => day.status !== 'future');
  const [roved, setRoved] = useState<string | null>(null);
  const known = (day: string | null) => days.some(item => item.day === day);
  const stop = [roved, picked, today].find(known) ?? days[0]?.day;

  /** A day in another month that a key is on its way to, until that month is on the page. */
  const landing = useRef<string | null>(null);
  const focus = (day: string) =>
    grid.current?.querySelector<HTMLButtonElement>(`button[data-day="${day}"]`)?.focus({ preventScroll: true });
  useEffect(() => {
    if (landing.current !== null) focus(landing.current);
    landing.current = null;
  }, [month.month]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (stop === undefined) return;
    const to = moveFrom(month, stop, event.key, today);
    if (to === undefined) return;
    // The shell steps the selected day with the arrows on some views. Here they
    // are the calendar's, whether or not there is anywhere to go.
    event.preventDefault();
    event.stopPropagation();
    if (to === null) return;
    if (monthOf(to) === month.month) {
      focus(to);
      return;
    }
    landing.current = to;
    onPage(to < month.month ? -1 : 1);
  };

  /** The quieter marks there are in this month, each with the status it is the mark of. */
  const marks = (['against', 'off'] as const).flatMap(standing => {
    const day = month.days.find(item => standingOf(habit.kind, item.status) === standing);
    return day === undefined ? [] : [day.status];
  });

  return (
    <div className="hab-calendar">
      <div className="hab-pager">
        <button
          type="button"
          className="hab-page"
          aria-label={`Back to ${monthName(addMonths(month.month, -1))}`}
          aria-disabled={!month.hasPrevious}
          onClick={() => month.hasPrevious && onPage(-1)}
        >
          <Icon name="chevron-left" />
        </button>
        <h3 id={title} className="hab-month">
          {monthTitle(month.month)}
        </h3>
        <button
          type="button"
          className="hab-page"
          aria-label={`On to ${monthName(addMonths(month.month, 1))}`}
          aria-disabled={!month.hasNext}
          onClick={() => month.hasNext && onPage(1)}
        >
          <Icon name="chevron-right" />
        </button>
      </div>

      <table
        ref={grid}
        className="hab-grid"
        role="grid"
        aria-labelledby={title}
        onKeyDown={onKeyDown}
        onFocus={event => setRoved(event.target.dataset.day ?? null)}
      >
        <thead>
          <tr>
            {columns(month.weekStart).map(weekday => (
              <th key={weekday} scope="col" abbr={WEEKDAYS[weekday - 1]}>
                <span aria-hidden="true">{WEEKDAYS[weekday - 1].charAt(0)}</span>
                <span className="now-sr">{WEEKDAYS[weekday - 1]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, index) => (
            <tr key={index}>
              {week.map((cell, column) => {
                if (cell === null) return <td key={column} role="gridcell" />;
                const { day, isToday, before, after } = cell;
                const label = `${dayLabel(day.day)}, ${dayWords(habit.kind, day)}`;
                const face = (
                  <>
                    <span className="hab-number" aria-hidden="true">
                      {dayNumber(day.day)}
                    </span>
                    <DayLight kind={habit.kind} status={day.status} isToday={isToday} part={day.partial !== undefined} />
                  </>
                );
                if (day.status === 'future') {
                  return (
                    <td key={column} role="gridcell" aria-disabled="true" aria-label={label}>
                      <span className="hab-date" data-standing="ahead">
                        {face}
                      </span>
                    </td>
                  );
                }
                return (
                  <td key={column} role="gridcell" aria-selected={day.day === picked}>
                    <button
                      type="button"
                      className="hab-date"
                      data-day={day.day}
                      data-standing={standingOf(habit.kind, day.status)}
                      data-before={before ? 'true' : undefined}
                      data-after={after ? 'true' : undefined}
                      aria-label={label}
                      aria-current={isToday ? 'date' : undefined}
                      tabIndex={day.day === stop ? 0 : -1}
                      onClick={() => onPick(day.day)}
                    >
                      {face}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {/* What the quieter marks mean, only in a month that has one. */}
      {marks.length === 0 && month.days.every(day => day.partial === undefined) ? null : (
        <p className="lk-small hab-key" aria-hidden="true">
          {month.days.some(day => day.partial !== undefined) ? (
            <span>
              <DayLight kind={habit.kind} status="unknown" part />
              something recorded
            </span>
          ) : null}
          {marks.map(status => (
            <span key={status}>
              <DayLight kind={habit.kind} status={status} />
              {statusWords(habit.kind, status)}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

// ============================================================================
// One day
// ============================================================================

function Day({ habit, day, habits }: { habit: HabitSummary; day: HabitDay; habits: Habits }) {
  const heading = useId();
  const head = useRef<HTMLHeadingElement>(null);
  const circle = useRef<HTMLButtonElement>(null);
  const sources = useRef<HTMLUListElement>(null);
  const isToday = day.day === habit.today.day;
  const date = dayLabel(day.day);
  const amount = dayAmountWords(day);
  const byHand = habit.byHand !== false;
  const standing = standingOf(habit.kind, day.status);
  // Something can have been clear until the evening, so a ceiling can be told
  // that it happened on a day already kept. Something done was done: for that
  // the tap is taken back first. And nobody falls short on a day that was not
  // asked, so there it is not offered.
  const canSayAgainst =
    byHand && !isMorning(habit) && (standing === 'blank' || (habit.kind === 'ceiling' && standing !== 'against'));

  /** Where focus goes from a control that has done its work: the circle, or the day itself where there is none. */
  const next = () => circle.current ?? head.current;

  return (
    <section className="hab-day" aria-labelledby={heading}>
      <div className="hab-day-words">
        <h3 ref={head} id={heading} className="lk-kicker lk-kicker-date" tabIndex={-1}>
          {isToday ? 'Today' : date}
        </h3>
        <p className="hab-stands">
          {sentenceCase(dayWords(habit.kind, day))}
          {amount === null ? null : <span className="hab-amount"> · {amount}</span>}
        </p>
        {/* An empty circle beside something to keep away from could be asking either thing. */}
        {byHand && habit.kind === 'ceiling' && standing === 'blank' ? (
          <p className="lk-small">Tap the circle if it was clear.</p>
        ) : null}
      </div>
      <HabitMark
        ref={circle}
        title={habit.title}
        kind={habit.kind}
        day={day}
        when={isToday ? 'today' : `on ${date}`}
        held={habits.held(habit.goalId, day)}
        onTap={
          byHand
            ? () => {
                // Spoken for, and not by a tap. What can be corrected is below.
                if (habits.tap(habit, day) === 'elsewhere')
                  sources.current?.querySelector('button')?.focus({ preventScroll: true });
              }
            : undefined
        }
      />
      {day.sources.length > 0 ? (
        <ul ref={sources} className="hab-sources">
          {day.sources.map(source => (
            <li key={source.observationId}>
              <span className="hab-said">
                <span className="lk-small">{source.label}</span>
                {source.wording ? <q className="hab-wording">{source.wording}</q> : null}
              </span>
              {/* A tap is taken back with the circle it was made with. */}
              {source.source === 'manual' && standing === 'kept' ? null : (
                <button
                  type="button"
                  className="lk-link"
                  aria-label={
                    source.source === 'manual'
                      ? `Take it back: ${statusWords(habit.kind, day.status)}, ${date}`
                      : `Not right. Take “${source.label}” off ${date}`
                  }
                  onClick={event => handingOn(event, () => habits.retract(habit, day, source.observationId), next)}
                >
                  {source.source === 'manual' ? 'Take it back' : 'Not right'}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {canSayAgainst ? (
        <button
          type="button"
          className="lk-link hab-against"
          aria-label={`${sentenceCase(againstWords(habit.kind))}, ${date}`}
          onClick={event => handingOn(event, () => habits.against(habit, day), next)}
        >
          {sentenceCase(againstWords(habit.kind))}
        </button>
      ) : null}
      <Problem>{habits.problem(habit.goalId, day)}</Problem>
    </section>
  );
}

/**
 * A day opened from the grid, brought into view. On a short phone the words it
 * rests on and the way to correct them are below the edge. It goes only as far
 * as it must, and never so far that the day's own head is lost off the top.
 * Only the sheet is moved: `scrollIntoView` would move whatever is behind it too.
 */
function reveal(panel: HTMLElement): void {
  const sheet = panel.closest('.lk-sheet');
  if (!sheet) return;
  const within = sheet.getBoundingClientRect();
  const at = panel.getBoundingClientRect();
  const by = Math.min(at.bottom - within.bottom, at.top - within.top);
  if (by <= 0) return;
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  sheet.scrollBy?.({ top: by, behavior: still ? 'auto' : 'smooth' });
}

// ============================================================================
// The sheet
// ============================================================================

/** Absent where there is no editor to open, and then Direction is where it is changed. */
type Change = { onChange: () => void; words: string };

interface HabitBodyProps {
  habit: HabitSummary;
  habits: Habits;
  change: Change;
  /** The month it was opened on, or null for the present one. */
  on: string | null;
}

function HabitBody({ habit, habits, change, on }: HabitBodyProps) {
  // Null is the present month, and today in it: neither is written down, so a
  // sheet left open over midnight is still on the right day.
  // There is nothing to open on ahead of it, whatever was asked for.
  const [turned, setTurned] = useState<string | null>(on !== null && on < habit.month.month ? on : null);
  const [opened, setOpened] = useState<string | null>(null);
  const [said, setSaid] = useState('');

  const opening = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = opened === null ? null : opening.current?.querySelector<HTMLElement>('.hab-day');
    if (panel) reveal(panel);
  }, [opened]);

  const present = habit.month.month;
  const shown = turned ?? present;
  const month = habits.month(habit.goalId, shown);
  if (month === null) return null;

  // A ceiling's own words, and never what has happened beside them: together
  // they would be a sum somebody could finish.
  const asked = habit.kind === 'ceiling' ? habit.cadenceWords : (periodWords(habit) ?? habit.cadenceWords);
  const picked = opened ?? (shown === present ? habit.today.day : null);
  const day = month.days.find(item => item.day === picked && item.status !== 'future');

  const turn = (by: -1 | 1) => {
    const next = addMonths(shown, by);
    setTurned(next === present ? null : next);
    setOpened(null);
    const counts = habits.month(habit.goalId, next)?.counts;
    const days = counts === undefined ? null : keptWords(habit.kind, keptDays(habit.kind, counts));
    setSaid(days === null ? monthTitle(next) : `${monthTitle(next)}, ${days}`);
  };

  return (
    <>
      {asked === null ? null : <p className="lk-small hab-asked">{sentenceCase(asked)}</p>}
      <Figures kind={habit.kind} month={month} />
      <Calendar month={month} habit={habit} picked={day?.day ?? null} onPick={setOpened} onPage={turn} />
      <div className="now-sr" role="status">
        {said}
      </div>
      <div ref={opening}>{day === undefined ? null : <Day key={day.day} habit={habit} day={day} habits={habits} />}</div>
      <button type="button" className="lk-link hab-elsewhere" onClick={change.onChange}>
        {change.words}
      </button>
    </>
  );
}

export interface HabitSheetProps {
  habits: Habits;
  lights: readonly LightVM[];
  /** False until the first projection: until then nobody knows whether the habit exists. */
  ready: boolean;
  goDirection: () => void;
  /** Whether the editor can be opened here. */
  editable: boolean;
}

export function HabitSheet({ habits, lights, ready, goDirection, editable }: HabitSheetProps) {
  const layers = useLayers();
  const open = habitOpen(layers);
  // The one that was open, for as long as the sheet takes to leave.
  const [kept, setKept] = useState(open);
  if (open !== null && open.layer !== kept?.layer) setKept(open);

  const habit = kept === null ? null : habits.find(kept.goalId);
  const change: Change =
    habit !== null && isMorning(habit)
      ? { onChange: goDirection, words: 'Change the work morning in Direction' }
      : habit !== null && editable
      ? { onChange: () => openLayer(editGoalLayer(habit.goalId)), words: 'Change this habit' }
      : { onChange: goDirection, words: 'Change this in Direction' };
  const light = habit === null ? undefined : lights.find(item => item.area === habit.area);
  return (
    <Sheet
      open={open !== null}
      onClose={() => {
        if (open !== null) closeLayer(open.layer);
      }}
      label={habit?.title ?? 'A habit'}
      kicker={
        light === undefined ? undefined : (
          <>
            <Icon name={WORLDS[light.area].emblem} className="hab-emblem-small" /> {light.label}
          </>
        )
      }
      title={habit?.title ?? (ready ? 'No longer here' : undefined)}
      world={light}
      tall
      behind={open !== null && layers.at(-1) !== open.layer}
    >
      {habit !== null && light !== undefined ? (
        <div className="hab" style={{ '--beam': light.color } as React.CSSProperties} data-area={light.area}>
          <HabitBody key={kept?.layer} habit={habit} habits={habits} change={change} on={kept?.month ?? null} />
        </div>
      ) : ready ? (
        <p className="lk-text">It is not among what you keep in Direction now. What was recorded about it is still in your journal.</p>
      ) : null}
    </Sheet>
  );
}
