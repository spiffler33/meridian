/**
 * A part of the day, and the days it falls on.
 *
 * Shared by a context and the work morning. The inputs hold text until they
 * are read, so a half-typed time is never mistaken for a time.
 */

import type { DayWindow } from '../../direction/types';
import { Field, Pill, PillGroup } from './parts';
import { endMinutesOfTime, minutesOfTime, timeOfMinutes } from './days';
import { WEEKDAYS } from './words';

/** What the inputs hold. `days` empty means every day, as it does in a `DayWindow` without any. */
export interface WindowText {
  start: string;
  end: string;
  days: number[];
}

export function windowText(window: DayWindow | null | undefined, fallback: WindowText): WindowText {
  if (window === null || window === undefined) return fallback;
  return {
    start: timeOfMinutes(window.startMin),
    end: timeOfMinutes(window.endMin),
    days: window.days ?? [],
  };
}

/** The window the inputs describe, or what is missing from them. */
export function readWindow(text: WindowText): { window: DayWindow } | { error: string } {
  const startMin = minutesOfTime(text.start);
  const endMin = endMinutesOfTime(text.end);
  if (startMin === null || endMin === null) return { error: 'Choose both times.' };
  if (endMin <= startMin) return { error: 'The end has to be after the start, on the same day.' };
  const everyDay = text.days.length === 0 || text.days.length === WEEKDAYS.length;
  return { window: { startMin, endMin, ...(everyDay ? {} : { days: [...text.days].sort((a, b) => a - b) }) } };
}

interface WindowFieldsProps {
  value: WindowText;
  onChange: (value: WindowText) => void;
  startLabel: string;
  endLabel: string;
  error: string | null;
}

export function WindowFields({ value, onChange, startLabel, endLabel, error }: WindowFieldsProps) {
  return (
    <div className="lkd-window">
      <div className="lkd-pair">
        <Field label={startLabel}>
          {wiring => (
            <input
              {...wiring}
              type="time"
              className="lk-field"
              value={value.start}
              onChange={event => onChange({ ...value, start: event.target.value })}
            />
          )}
        </Field>
        <Field label={endLabel} error={error}>
          {wiring => (
            <input
              {...wiring}
              type="time"
              className="lk-field"
              value={value.end}
              onChange={event => onChange({ ...value, end: event.target.value })}
            />
          )}
        </Field>
      </div>
      <PillGroup legend="Days" hint={value.days.length === 0 ? 'None picked means every day.' : undefined}>
        {WEEKDAYS.map((name, index) => {
          const day = index + 1;
          return (
            <Pill
              key={name}
              type="checkbox"
              label={name}
              checked={value.days.includes(day)}
              onChange={checked =>
                onChange({
                  ...value,
                  days: checked ? [...value.days, day] : value.days.filter(entry => entry !== day),
                })
              }
            >
              {name.slice(0, 3)}
            </Pill>
          );
        })}
      </PillGroup>
    </div>
  );
}
