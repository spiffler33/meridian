/**
 * An area's habits, under its intention, and what one year of each came to.
 *
 * Folded away until asked for, and not there at all where an area has none: an
 * intention is whole without one. Each habit is a line of its own. Nothing here
 * adds one to another, sets a count against the days there were, or puts them
 * in any order but the one their light has.
 *
 * The counts come from the same months the habit's own sheet draws, and the
 * words from the same place as that sheet's, so the two cannot disagree. A month
 * with nothing recorded is blank. It is not known to be nought.
 */

import { useId, useState } from 'react';

import { Icon } from '../../components/lake/icons';
import { UNIT_TIMES } from '../../direction/habitTypes';
import type { HabitMonth, HabitSummary } from '../../direction/habitTypes';
import type { Area } from '../../direction/types';
import { openLayer } from '../../lib/layers';
import { habitLayer, openHabitOn } from '../../now/habitLayer';
import { besideWords, countWords, keptDays, keptWords, monthName, runWords, sumWords, timesWords } from '../../now/habitWords';
import type { Habits } from '../../now/useHabits';
import { countOf } from './words';

/** How many, in what this habit is counted in: occurrences where it asks for those, and otherwise the days that were kept. */
function tally({ kind, period }: HabitSummary, counts: HabitMonth['counts']): { count: number; words: string | null } {
  if (kind !== 'ceiling' && period?.unit === UNIT_TIMES) return { count: counts.times, words: counts.times > 0 ? timesWords(counts.times) : null };
  const count = keptDays(kind, counts);
  return { count, words: keptWords(kind, count) };
}

/** What a year's months come to together. An amount is added up only in the one unit the habit is in. */
function wholeYear(habit: HabitSummary, months: readonly HabitMonth[]): string[] {
  const sum = (of: (counts: HabitMonth['counts']) => number) => months.reduce((all, { counts }) => all + of(counts), 0);
  const counts = { days: sum(one => one.days), times: sum(one => one.times), missed: sum(one => one.missed ?? 0) };
  const amounts = months.flatMap(({ amount }) => (amount === undefined ? [] : [amount]));
  const inAll =
    amounts.length === 0
      ? null
      : sumWords({
          amount: {
            value: amounts.reduce((all, { value }) => all + value, 0),
            unit: amounts[0].unit,
            ...(amounts.some(({ estimated }) => estimated === true) ? { estimated: true } : {}),
          },
        });
  return [tally(habit, counts).words, besideWords(habit.kind, counts), inAll].filter(words => words !== null);
}

function Month({ habit, month, held }: { habit: HabitSummary; month: string; held: HabitMonth | null }) {
  const name = monthName(month);
  const letter = name.charAt(0);
  // It has not come. Nothing can be said of it, and there is nothing to open.
  if (held === null)
    return (
      <li data-ahead="true">
        <span>
          <span aria-hidden="true">{letter}</span>
          <span className="sr-only">{name}, not yet</span>
        </span>
      </li>
    );
  const { count, words } = tally(habit, held.counts);
  const beside = besideWords(habit.kind, held.counts);
  // Said to have gone the other way, and not once kept: recorded, and no number of anything.
  const other = count === 0 && (held.counts.days > 0 || (held.counts.missed ?? 0) > 0);
  const said = [words, beside].filter(one => one !== null);
  return (
    <li>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={[name, ...(said.length > 0 ? said : [other ? 'something recorded' : 'nothing recorded'])].join(', ')}
        onClick={() => openHabitOn(habit.goalId, month)}
      >
        {letter}
        <span className="year-count">{count > 0 ? countWords(count, '').trim() : other ? <span className="year-else" /> : null}</span>
      </button>
    </li>
  );
}

/** A line that begins a paragraph begins with a capital, whichever fact came first. */
const sentence = (line: string) => line.charAt(0).toUpperCase() + line.slice(1);

function HabitYear({ habit, year, habits }: { habit: HabitSummary; year: number; habits: Habits }) {
  const present = habit.month.month;
  const months = Array.from({ length: 12 }, (_, at) => {
    const month = `${year}-${String(at + 1).padStart(2, '0')}`;
    return { month, held: month > present ? null : habits.month(habit.goalId, month) };
  });
  const run = present.startsWith(`${year}-`) ? runWords(habit.streak) : null;
  const facts = [...wholeYear(habit, months.flatMap(({ held }) => (held === null ? [] : [held]))), ...(run === null ? [] : [run])];
  return (
    <li>
      <button type="button" className="year-habit" aria-haspopup="dialog" onClick={() => openLayer(habitLayer(habit.goalId))}>
        {habit.title}
        <Icon name="chevron-right" />
      </button>
      {facts.length === 0 ? null : <p className="lk-small">{sentence(facts.join(' · '))}</p>}
      <ul className="year-twelve" aria-label={`${habit.title}, ${year} month by month`}>
        {months.map(({ month, held }) => (
          <Month key={month} habit={habit} month={month} held={held} />
        ))}
      </ul>
    </li>
  );
}

export function YearHabits({ area, label, year, habits }: { area: Area; label: string; year: number; habits: Habits }) {
  const [open, setOpen] = useState(false);
  const body = useId();
  const kept = habits.summaries(area);
  if (kept.length === 0) return null;
  const many = countOf(kept.length, 'habit');
  return (
    <div className="year-kept">
      <button
        type="button"
        className="lk-link"
        aria-expanded={open}
        aria-controls={body}
        aria-label={`${many}, ${label}`}
        onClick={() => setOpen(!open)}
      >
        {many}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      <ul id={body} hidden={!open}>
        {open ? kept.map(habit => <HabitYear key={habit.goalId} habit={habit} year={year} habits={habits} />) : null}
      </ul>
    </div>
  );
}
