/**
 * The year, month by month.
 *
 * A month says what was recorded in it: days per area, and each habit under its
 * own name. There is no share of anything here, no grade and no total of the
 * five, and a month with nothing in it says nothing about itself.
 *
 * Opened, it is a calendar. A date carries a dot for each area something was done
 * in and a small ring when something else was recorded, and its name says all of
 * it in words. Every date that has come can be opened.
 */

import { useId, useMemo, useRef, useState } from 'react';

import { Icon } from '../../components/lake/icons';
import { addDays, isoWeekday } from '../../direction';
import { AREAS } from '../../direction/types';
import type { Area } from '../../direction/types';
import { openLayer } from '../../lib/layers';
import { habitLayer } from '../../now/habitLayer';
import { columns } from '../../now/month';
import type { MonthHistory } from '../../services/habitHistory';
import { NOTHING } from '../../services/dayBook';
import { formatDay } from '../direction/days';
import { Dot } from '../direction/parts';
import { areaLabel } from '../direction/words';
import { dayLayer } from './dayLayer';
import type { YearHistory } from './useHistory';
import { countOf, habitLine, recordWords } from './words';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** What a date has on it. */
function useDayMarks(history: YearHistory, days: readonly string[]) {
  return useMemo(
    () =>
      new Map(
        days.map(day => {
          const { habits, checklist } = history.recordedOn(day);
          const record = history.book.get(day) ?? NOTHING;
          const done = new Set<Area>([
            ...habits.filter(habit => habit.kind !== 'ceiling' && habit.day.status === 'confirmed').map(habit => habit.area),
            ...checklist.flatMap(tick => tick.areas),
          ]);
          const areas = AREAS.filter(area => done.has(area));
          return [day, { areas, words: recordWords(history.profile.preferences.labels, areas, habits, checklist, record) }];
        })
      ),
    [history, days]
  );
}

function Calendar({ month, today, chosen, history }: { month: string; today: string; chosen: string; history: YearHistory }) {
  const grid = useRef<HTMLTableElement>(null);
  const days = useMemo(() => {
    const all: string[] = [];
    for (let day = `${month}-01`; day.startsWith(month); day = addDays(day, 1)) all.push(day);
    return all;
  }, [month]);
  const marks = useDayMarks(history, days);
  const weekStart = history.profile.preferences.weekStart ?? 1;
  const lead = (isoWeekday(days[0]) - weekStart + 7) % 7;
  const cells: (string | null)[] = [...Array.from({ length: lead }, () => null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);

  // Thirty dates are one Tab stop, and the arrows move about in them.
  const [roved, setRoved] = useState<string | null>(null);
  const stop = [roved, chosen, today].find(day => day !== null && days.includes(day) && day <= today) ?? days[0];
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const to = addDays(stop, step);
    if (to <= today) grid.current?.querySelector<HTMLButtonElement>(`[data-day="${to}"]`)?.focus();
  };

  return (
    <table
      ref={grid}
      className="year-grid"
      role="grid"
      aria-label={formatDay(days[0], { month: 'long', year: 'numeric' })}
      onKeyDown={onKeyDown}
      onFocus={event => setRoved(event.target.dataset.day ?? null)}
    >
      <thead>
        <tr>
          {columns(weekStart).map(weekday => (
            <th key={weekday} scope="col" aria-label={WEEKDAYS[weekday - 1]}>
              <span aria-hidden="true">{WEEKDAYS[weekday - 1].charAt(0)}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <tr key={week}>
            {cells.slice(week * 7, week * 7 + 7).map((day, column) => {
              if (day === null) return <td key={column} role="gridcell" />;
              const number = Number(day.slice(8));
              const name = formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' });
              if (day > today)
                return (
                  <td key={column} role="gridcell" aria-disabled="true">
                    <span className="year-day" data-ahead="true">
                      {number}
                    </span>
                  </td>
                );
              const { areas, words } = marks.get(day) ?? { areas: [], words: [] };
              return (
                <td key={column} role="gridcell">
                  <button
                    type="button"
                    className="year-day"
                    data-day={day}
                    aria-haspopup="dialog"
                    aria-label={[name, ...(words.length === 0 ? ['nothing recorded'] : words)].join(', ')}
                    aria-current={day === today ? 'date' : undefined}
                    tabIndex={day === stop ? 0 : -1}
                    onClick={() => openLayer(dayLayer(day))}
                  >
                    {number}
                    <span className="year-marks" aria-hidden="true">
                      {areas.map(area => (
                        <Dot key={area} area={area} />
                      ))}
                      {areas.length === 0 && words.length > 0 ? <span className="year-else" /> : null}
                    </span>
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Habits({ month, known }: { month: MonthHistory; known: (goalId: string) => boolean }) {
  const rows = AREAS.flatMap(area => month.areas[area].habits.map(habit => ({ area, ...habit })));
  if (rows.length === 0 && month.checklist.length === 0) return null;
  return (
    <ul className="year-habits">
      {rows.map(({ area, goalId, title, ...habit }) => (
        <li key={goalId}>
          <Dot area={area} />
          {/* One that is still kept leads to its own month and run. */}
          {known(goalId) ? (
            <button type="button" className="year-habit" aria-haspopup="dialog" onClick={() => openLayer(habitLayer(goalId))}>
              {title}
              <Icon name="chevron-right" />
            </button>
          ) : (
            <span className="year-habit">{title}</span>
          )}
          <span className="lk-small">{habitLine(habit)}</span>
        </li>
      ))}
      {month.checklist.map(({ habitId, label, days }) => (
        <li key={habitId}>
          <span className="year-else" aria-hidden="true" />
          <span className="year-habit">{label}</span>
          <span className="lk-small">{countOf(days, 'day')}, old checklist</span>
        </li>
      ))}
    </ul>
  );
}

function Month({
  month,
  today,
  chosen,
  startsOpen,
  history,
  known,
}: {
  month: MonthHistory;
  today: string;
  chosen: string;
  startsOpen: boolean;
  history: YearHistory;
  known: (goalId: string) => boolean;
}) {
  const [open, setOpen] = useState(startsOpen);
  const body = useId();
  const { labels } = history.profile.preferences;
  const active = AREAS.filter(area => month.areas[area].days > 0);
  return (
    <li className="year-month">
      <h3>
        <button type="button" className="lkd-row" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)}>
          <span className="lkd-row-words">
            <span className="lkd-name">{formatDay(`${month.month}-01`, { month: 'long' })}</span>
            {active.length === 0 ? null : (
              <span className="lk-small year-areas">
                {active.map(area => `${areaLabel(labels, area)} ${countOf(month.areas[area].days, 'day')}`).join(' · ')}
              </span>
            )}
          </span>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} />
        </button>
      </h3>
      <div id={body} hidden={!open}>
        {open ? (
          <>
            <Calendar month={month.month} today={today} chosen={chosen} history={history} />
            <Habits month={month} known={known} />
          </>
        ) : null}
      </div>
    </li>
  );
}

export function Months({
  year,
  today,
  chosen,
  history,
  known,
}: {
  year: number;
  today: string;
  /** The day the address or the last look was on. Its month is the one that opens. */
  chosen: string;
  history: YearHistory;
  known: (goalId: string) => boolean;
}) {
  const last = year === Number(today.slice(0, 4)) ? today.slice(0, 7) : `${year}-12`;
  // A year that has not begun has no history to show.
  const months = year > Number(today.slice(0, 4)) ? [] : [...history.months(`${year}-01`, last)].reverse();
  const first = months.some(({ month }) => chosen.startsWith(month)) ? chosen.slice(0, 7) : months[0]?.month;
  return (
    <ul className="lkd-list">
      {months.map(month => (
        <Month
          // A new day chosen from outside is a new month to have open.
          key={`${month.month} ${month.month === first ? chosen : ''}`}
          month={month}
          today={today}
          chosen={chosen}
          startsOpen={month.month === first}
          history={history}
          known={known}
        />
      ))}
    </ul>
  );
}
