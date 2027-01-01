/**
 * One day, as it was recorded.
 *
 * Nothing here can be ticked, nothing is counted against anything and nothing is
 * said about what is not there. What was written can be changed, and a habit that
 * is still kept leads to its own month, which is where a day is put right.
 */

import { Sheet } from '../../components/lake/Sheet';
import { Icon } from '../../components/lake/icons';
import { DayNote } from '../../components/DayNote';
import { timeLabel } from '../../lib/calendar';
import { closeLayer, openLayer } from '../../lib/layers';
import { DayLight } from '../../now/HabitMark';
import { habitLayer, openHabit } from '../../now/habitLayer';
import { dayAmountWords, dayWords } from '../../now/habitWords';
import { sentenceCase } from '../../now/words';
import { AREA_COLORS } from '../../direction/types';
import { NOTHING } from '../../services/dayBook';
import { useLayers } from '../../hooks/useLayer';
import { useState } from 'react';
import { formatDay, isDay } from '../direction/days';
import { dayLayer, openDay } from './dayLayer';
import { NoteVersions } from './NoteVersions';
import type { YearHistory } from './useHistory';
import { countOf } from './words';

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="day-part">
      <h3 className="lk-kicker">{title}</h3>
      {children}
    </section>
  );
}

function Recorded({ day, history, known }: { day: string; history: YearHistory; known: (goalId: string) => boolean }) {
  const { habits, checklist } = history.recordedOn(day);
  const record = history.book.get(day) ?? NOTHING;
  const zone = history.profile.preferences.timeZone;
  const bare = habits.length === 0 && checklist.length === 0 && !history.book.has(day);
  return (
    <>
      {bare ? <p className="lk-text">Nothing is recorded for this day.</p> : null}

      {habits.length === 0 && checklist.length === 0 ? null : (
        <Part title="Habits">
          <ul className="day-list">
            {habits.map(({ goalId, area, title, kind, day: shown }) => {
              const amount = dayAmountWords(shown);
              return (
                <li key={goalId} style={{ '--beam': AREA_COLORS[area] } as React.CSSProperties}>
                  <DayLight kind={kind} status={shown.status} />
                  {known(goalId) ? (
                    <button type="button" className="year-habit" aria-haspopup="dialog" onClick={() => openLayer(habitLayer(goalId))}>
                      {title}
                      <Icon name="chevron-right" />
                    </button>
                  ) : (
                    <span className="year-habit">{title}</span>
                  )}
                  <span className="lk-small">
                    {sentenceCase(dayWords(kind, shown))}
                    {amount === null ? '' : ` · ${amount}`}
                  </span>
                </li>
              );
            })}
            {checklist.map(({ habitId, label }) => (
              <li key={habitId}>
                <span className="year-else" aria-hidden="true" />
                <span className="year-habit">{label}</span>
                <span className="lk-small">Old checklist</span>
              </li>
            ))}
          </ul>
        </Part>
      )}

      {record.finished.length === 0 ? null : (
        <Part title="Finished">
          <ul className="day-words">
            {record.finished.map(({ id, text }) => (
              <li key={id} className="lk-text">
                {text}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {record.pulses.length === 0 ? null : (
        <Part title="Pulse">
          <ul className="day-words">
            {record.pulses.map(({ id, at, text }) => (
              <li key={id} className="lk-text">
                <time className="lk-small">{timeLabel(at, zone)}</time> {text}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {record.tasks.length === 0 ? null : (
        <Part title="Old tasks">
          <ul className="day-words">
            {record.tasks.map(({ id, text, done }) => (
              <li key={id} className="lk-text">
                {text}
                {done ? <span className="lk-small"> · done</span> : null}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {record.sessions.length === 0 ? null : (
        <Part title="Sessions">
          <ul className="day-words">
            {record.sessions.map(({ id, pack, note }) => (
              <li key={id} className="lk-text">
                {pack}
                {note ? <span className="lk-small"> · {note}</span> : null}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {record.read === 0 && !record.restDay ? null : (
        <p className="lk-small day-also">
          {[record.read > 0 ? `${countOf(record.read, 'thing')} marked read` : '', record.restDay ? 'Marked as a rest day' : '']
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}

      <Part title="Note">
        {record.focus.trim() === '' ? null : <p className="lk-text day-written">{record.focus}</p>}
        <DayNote date={day} />
        <NoteVersions day={day} zone={zone} />
      </Part>
    </>
  );
}

export function DaySheet({
  history,
  failed,
  retry,
  today,
  known,
}: {
  history: YearHistory | null;
  failed: boolean;
  retry: () => void;
  today: string;
  known: (goalId: string) => boolean;
}) {
  const layers = useLayers();
  const open = openDay(layers);
  // The one that was open, for as long as the sheet takes to leave.
  const [kept, setKept] = useState(open);
  if (open !== null && open !== kept) setKept(open);

  const title = kept === null || !isDay(kept) ? 'A day' : formatDay(kept, { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <Sheet
      open={open !== null}
      onClose={() => {
        if (open !== null) closeLayer(dayLayer(open));
      }}
      behind={openHabit(layers) !== null}
      label={title}
      kicker={kept?.slice(0, 4)}
      title={title}
    >
      {kept === null || !isDay(kept) ? null : kept > today ? (
        <p className="lk-text">This day has not come yet.</p>
      ) : history !== null ? (
        <Recorded key={kept} day={kept} history={history} known={known} />
      ) : failed ? (
        <p role="alert" className="lk-text">
          This device’s records could not be read. Nothing has been changed.{' '}
          <button type="button" className="lk-link" onClick={retry}>
            Try again
          </button>
        </p>
      ) : (
        <p role="status" className="lk-small shell-wait">
          Reading this day.
        </p>
      )}
    </Sheet>
  );
}
