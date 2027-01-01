/** What one day's note has said before. Folded away, and there only where there is something earlier to see. */

import { useCallback, useEffect, useRef, useState } from 'react';

import { Icon } from '../../components/lake/icons';
import { subscribeSession } from '../../lib/entities';
import { readNoteHistory } from '../../services/noteHistory';
import { PutBack } from './PutBack';
import { whenWords } from './words';

type History = Awaited<ReturnType<typeof readNoteHistory>>;

export function NoteVersions({ day, zone }: { day: string; zone: string }) {
  const [history, setHistory] = useState<History | null>(null);
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState('');
  const head = useRef<HTMLButtonElement>(null);

  const read = useCallback(async () => {
    // Nothing is lost by not showing them: the note itself is above, and says so when it cannot be read.
    setHistory(await readNoteHistory(day).catch(() => null));
  }, [day]);
  useEffect(() => {
    const again = () => void read();
    const start = window.setTimeout(again, 0);
    const stop = subscribeSession(again);
    return () => {
      window.clearTimeout(start);
      stop();
    };
  }, [read]);

  const standing = history?.versions.find(version => version.stands)?.text ?? '';
  if (history === null || !history.versions.some(version => !version.stands)) return null;
  return (
    <div className="day-versions">
      <button ref={head} type="button" className="lk-link" aria-expanded={open} onClick={() => setOpen(!open)}>
        Earlier versions
        <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      <p role="status" className="lk-small">
        {said}
      </p>
      {open ? (
        <ul className="lkd-list">
          {history.versions.map(({ text, atMs, device, stands }) => (
            <li key={`${atMs} ${text}`}>
              <p className="lk-small">
                {whenWords(atMs, zone)}
                {device === history.thisDevice ? '' : ', on another device'}
                {stands ? ' · what it says now' : ''}
              </p>
              <p className="lk-text day-written">{text}</p>
              {stands ? null : (
                <PutBack
                  day={day}
                  text={text}
                  standing={standing}
                  onDone={() => {
                    setSaid('Done. What it replaced is kept here too.');
                    head.current?.focus({ preventScroll: true });
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
