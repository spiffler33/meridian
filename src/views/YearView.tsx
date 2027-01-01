/**
 * Year — what it was meant for, and what was recorded.
 *
 * First the intentions, area by area, in the owner's own words, with the habits
 * that go with each folded under it; then the months.
 * It used to open on a grade: how consistent, how many perfect days, how long a
 * streak of anything at all, out of every day that had gone by. None of that is
 * worked out any more. A date opens what that day held, and a habit's run is in
 * its own month, one tap from here.
 */

import type { LightVM } from '../now/viewModel';
import { Icon } from '../components/lake/icons';
import { AREAS } from '../direction/types';
import { GoalSheet } from '../now/GoalSheet';
import { HabitSheet } from '../now/HabitSheet';
import '../now/habits.css';
import { useHabits } from '../now/useHabits';
import type { Habits } from '../now/useHabits';
import type { DirectionGateway } from './direction/gateway';
import { liveHabits } from '../services/habits';
import type { ViewType } from '../types';
import { getToday } from '../utils/dates';
import './direction/direction.css';
import { Dot, Section } from './direction/parts';
import { areaLabel } from './direction/words';
import { DaySheet } from './year/DaySheet';
import { Months } from './year/Months';
import { useHistory } from './year/useHistory';
import type { YearHistory } from './year/useHistory';
import { YearHabits } from './year/YearHabits';
import './year/year.css';

export interface YearViewProps {
  selectedYear: number;
  onYearChange: (year: number) => void;
  selectedDate: string;
  onViewChange: (view: ViewType) => void;
  /** The five as the lake names them, for the head of a habit's sheet. */
  lights: readonly LightVM[];
  /** Direction's door to the store, for changing a habit from its own sheet. Left out, the sheet leads to Direction. */
  gateway?: DirectionGateway;
}

function Intentions({
  year,
  today,
  history,
  habits,
  onViewChange,
}: {
  year: number;
  today: string;
  history: YearHistory;
  habits: Habits;
  onViewChange: (view: ViewType) => void;
}) {
  const { goals, preferences } = history.profile;
  const theme = history.themes.get(year) ?? '';
  return (
    <Section title="Intentions">
      {theme === '' ? null : <p className="lk-text lkd-own">{theme}</p>}
      <ul className="lkd-list year-intentions">
        {AREAS.map(area => (
          <li key={area}>
            <Dot area={area} />
            <div>
              <span className="lkd-name">{areaLabel(preferences.labels, area)}</span>
              {goals
                .filter(goal => goal.active && goal.area === area && goal.intentionYear === year)
                .map(goal => (
                  <span key={goal.id} className="lk-text lkd-own">
                    {goal.text}
                  </span>
                ))}
              {/* A year that has not begun has intentions and nothing to count. */}
              {year > Number(today.slice(0, 4)) ? null : (
                <YearHabits area={area} label={areaLabel(preferences.labels, area)} year={year} habits={habits} />
              )}
            </div>
          </li>
        ))}
      </ul>
      <button type="button" className="lk-link lkd-add" onClick={() => onViewChange('direction')}>
        Change them in Direction
      </button>
    </Section>
  );
}

export function YearView({ selectedYear, onYearChange, selectedDate, onViewChange, lights, gateway }: YearViewProps) {
  const { history, failed, retry } = useHistory();
  const habits = useHabits(liveHabits().habits);
  const today = getToday();
  const known = (goalId: string) => habits.find(goalId) !== null;

  return (
    <>
      <div className="lkd-kit">
        <div className="lk lkd">
          <div className="lkd-body">
            <div className="year-head">
              <h2 className="lk-title">{selectedYear}</h2>
              <div>
                <button type="button" className="year-step" aria-label={`Back to ${selectedYear - 1}`} onClick={() => onYearChange(selectedYear - 1)}>
                  <Icon name="chevron-left" />
                </button>
                <button type="button" className="year-step" aria-label={`On to ${selectedYear + 1}`} onClick={() => onYearChange(selectedYear + 1)}>
                  <Icon name="chevron-right" />
                </button>
              </div>
            </div>

            {failed ? (
              <p role="alert" className="lk-text">
                {history === null
                  ? 'This device’s records could not be read. Nothing has been changed.'
                  : 'This device’s records could not be read again just now, so this page may be a little behind.'}{' '}
                <button type="button" className="lk-link" onClick={retry}>
                  Try again
                </button>
              </p>
            ) : null}

            {history === null ? (
              failed ? null : (
                <p role="status" className="lk-small shell-wait">
                  Reading what is on this device.
                </p>
              )
            ) : (
              <>
                <Intentions key={selectedYear} year={selectedYear} today={today} history={history} habits={habits} onViewChange={onViewChange} />
                {selectedYear > Number(today.slice(0, 4)) ? null : (
                  <Section title="Month by month">
                    <Months key={selectedYear} year={selectedYear} today={today} chosen={selectedDate} history={history} known={known} />
                  </Section>
                )}
                <button type="button" className="lk-link lkd-add" onClick={() => onViewChange('records')}>
                  Older records
                  <Icon name="chevron-right" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      <DaySheet history={history} failed={failed} retry={retry} today={today} known={known} />
      <HabitSheet habits={habits} lights={lights} ready={history !== null} goDirection={() => onViewChange('direction')} editable={gateway !== undefined} />
      {gateway === undefined ? null : <GoalSheet gateway={gateway} lights={lights} />}
    </>
  );
}
