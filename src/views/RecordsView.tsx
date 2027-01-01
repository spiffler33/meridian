/**
 * Older records — what the first Meridian kept, for whoever wants to look.
 *
 * On no menu: Year has a link to it, and the old checklist's address lands here.
 * It is read and not filled in. Nothing on it can be ticked, and a list with
 * nothing in it is not drawn.
 */

import { useCallback, useEffect, useState } from 'react';

import { EnergySection } from '../components/EnergySection';
import { PacksSection } from '../components/PacksSection';
import { Records } from '../components/Records';
import { Icon } from '../components/lake/icons';
import type { CalendarMirror } from '../lib/calendar';
import { subscribeSession } from '../lib/entities';
import { putAwayOldHabit, readOldChecklist } from '../services/oldChecklist';
import type { OldHabit } from '../services/oldChecklist';
import { useApp } from '../store/AppContext';
import './direction/direction.css';
import { formatDay } from './direction/days';
import { Section } from './direction/parts';
import { ReplacedNotesLink, ReplacedNotesSheet } from './year/ReplacedNotes';
import { countOf } from './year/words';
import './year/year.css';

const dateOf = (day: string) => formatDay(day, { day: 'numeric', month: 'short', year: 'numeric' });

function Checklist() {
  const [habits, setHabits] = useState<OldHabit[] | null>(null);
  const [problem, setProblem] = useState<'unread' | 'unsaved' | null>(null);

  const read = useCallback(async () => {
    try {
      setHabits(await readOldChecklist());
      setProblem(null);
    } catch {
      setProblem('unread');
    }
  }, []);
  useEffect(() => {
    const again = () => void read();
    const start = window.setTimeout(again, 0);
    const stop = subscribeSession(again);
    return () => {
      window.clearTimeout(start);
      stop();
    };
  }, [read]);

  if (habits === null && problem === null) return null;
  return (
    <Section title="The old checklist">
      {problem === null ? null : (
        <p role="alert" className="lk-text">
          {problem === 'unread' ? 'It could not be read from this device. Nothing has been changed.' : 'That was not saved. Nothing has changed.'}{' '}
          {problem === 'unread' ? (
            <button type="button" className="lk-link" onClick={() => void read()}>
              Try again
            </button>
          ) : null}
        </p>
      )}
      {habits === null ? null : habits.length === 0 ? (
        <p className="lk-small">Nothing was ever ticked or listed on it here.</p>
      ) : (
        <ul className="lkd-list year-habits">
          {habits.map(({ id, label, days, first, last, putAway }) => (
            <li key={id}>
              <span>
                <span className="lkd-name">{label}</span>
                <span className="lk-small records-when">
                  {first === null || last === null
                    ? 'Never ticked'
                    : `${countOf(days, 'day')}, ${first === last ? dateOf(first) : `${dateOf(first)} to ${dateOf(last)}`}`}
                </span>
              </span>
              {putAway === null ? null : (
                <button
                  type="button"
                  className="lk-link records-away"
                  aria-label={putAway ? `Bring back ${label}` : `Put away ${label}`}
                  onClick={() => void putAwayOldHabit(id, !putAway).then(read, () => setProblem('unsaved'))}
                >
                  {putAway ? 'Bring back' : 'Put away'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Packs() {
  const { state, addPack, archivePackById, logPackSession, removePackSession } = useApp();
  if (state.packs.length === 0) return null;
  return (
    <PacksSection
      packs={state.packs}
      onLogSession={async (packId, date, note) => logPackSession({ packId, date, note })}
      onRemoveSession={removePackSession}
      onCreatePack={async (label, total) => addPack({ label, total })}
      onArchivePack={archivePackById}
    />
  );
}

export function RecordsView({ mirror, selectedDate }: { mirror: CalendarMirror | null; selectedDate: string }) {
  // Drawn when it is asked for: it adds up the whole stream to draw itself.
  const [weeks, setWeeks] = useState(false);
  return (
    <div className="lkd-kit">
      <div className="lk lkd">
        <div className="lkd-body records">
          <Checklist />
          <Records>
            <Packs />
          </Records>
          <Section title="Week by week">
            <button type="button" className="lkd-row" aria-expanded={weeks} onClick={() => setWeeks(!weeks)}>
              <span className="lkd-row-words">
                <span className="lkd-name">Where the hours went</span>
              </span>
              <Icon name={weeks ? 'chevron-up' : 'chevron-down'} />
            </button>
            {weeks ? <EnergySection mirror={mirror} startDate={selectedDate} /> : null}
          </Section>
          <ReplacedNotesLink />
        </div>
      </div>
      <ReplacedNotesSheet />
    </div>
  );
}
