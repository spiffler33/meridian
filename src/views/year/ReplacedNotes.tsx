/**
 * The notes that were written over, and a way to have them back.
 *
 * Opened on purpose, from Older records or from the foot of Settings. Nothing
 * else mentions it or counts them.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { Icon } from '../../components/lake/icons';
import { Sheet } from '../../components/lake/Sheet';
import { useLayer } from '../../hooks/useLayer';
import { subscribeSession } from '../../lib/entities';
import { openLayer } from '../../lib/layers';
import { ownerZone } from '../../lib/zone';
import { readReplacedNotes } from '../../services/noteHistory';
import type { ReplacedNote } from '../../services/noteHistory';
import '../direction/direction.css';
import { formatDay } from '../direction/days';
import { PutBack } from './PutBack';
import { whenWords } from './words';
import './year.css';

const LAYER = 'sheet:replaced-notes';

export function ReplacedNotesLink() {
  return (
    <button type="button" className="lk-link lkd-add" aria-haspopup="dialog" onClick={() => openLayer(LAYER)}>
      Notes that were written over
      <Icon name="chevron-right" />
    </button>
  );
}

function List() {
  const [notes, setNotes] = useState<ReplacedNote[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [said, setSaid] = useState('');
  const status = useRef<HTMLParagraphElement>(null);
  const zone = ownerZone();

  const read = useCallback(async () => {
    try {
      setNotes(await readReplacedNotes());
      setFailed(false);
    } catch {
      setFailed(true);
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

  return (
    <div className="lkd-kit">
      <p className="lk-text">
        Earlier versions of Meridian could replace a day’s note without showing it. Nothing was deleted; these are the
        notes that were replaced.
      </p>
      <p ref={status} role="status" tabIndex={-1} className="lk-small">
        {said}
      </p>
      {failed ? (
        <p role="alert" className="lk-text">
          The journal could not be read from this device. Nothing has been changed.{' '}
          <button type="button" className="lk-link" onClick={() => void read()}>
            Try again
          </button>
        </p>
      ) : null}
      {notes === null ? (
        failed ? null : (
          <p className="lk-small shell-wait">Reading the journal.</p>
        )
      ) : notes.length === 0 ? (
        <p className="lk-text">There are none to put back.</p>
      ) : (
        <ul className="lkd-list replaced">
          {notes.map(({ day, lost, standing, replacedAtMs }) => {
            const date = formatDay(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
            return (
              <li key={day}>
                <h3 className="lkd-name">{date}</h3>
                <p className="lk-small">Replaced {whenWords(replacedAtMs, zone)}</p>
                {lost.map(({ text, atMs }) => (
                  <div key={`${atMs} ${text}`} className="replaced-text">
                    <p className="lk-small">Written {whenWords(atMs, zone)}</p>
                    <p className="lk-text day-written">{text}</p>
                    <PutBack
                      day={day}
                      text={text}
                      standing={standing}
                      onDone={() => {
                        setSaid(`Done. ${date} says it again.`);
                        // Its row may be gone, and the keyboard with it.
                        status.current?.focus({ preventScroll: true });
                      }}
                    />
                  </div>
                ))}
                <p className="lk-small">{standing.trim() === '' ? 'The note is blank now.' : 'What it says now'}</p>
                {standing.trim() === '' ? null : <p className="lk-text day-written">{standing}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ReplacedNotesSheet() {
  const { open, hide } = useLayer(LAYER);
  return (
    <Sheet open={open} onClose={hide} label="Notes that were written over" kicker="Older records" title="Notes that were written over">
      <List />
    </Sheet>
  );
}
