/**
 * An earlier text of a day's note, and the two things that can be done with it.
 *
 * Both are ordinary writes through `services/dayNote`, over the words shown
 * beside them and no others: if the note says something else by then, nothing is
 * written and that is said. What is taken the place of stays in the journal and
 * among the day's earlier versions, so either can be taken back the same way.
 */

import { useRef, useState } from 'react';

import { keepBoth, replaceDayNote } from '../../services/dayNote';
import { formatDay } from '../direction/days';

export function PutBack({
  day,
  text,
  standing,
  onDone,
}: {
  day: string;
  text: string;
  /** What the note says now, as it is shown to the owner here. */
  standing: string;
  onDone: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false);
  const date = formatDay(day, { day: 'numeric', month: 'long' });

  const write = async (next: string) => {
    if (running.current) return;
    running.current = true;
    setProblem(null);
    try {
      if ((await replaceDayNote(day, standing, next)) === next) onDone();
      else setProblem('The note had changed, so nothing was written. Look at what it says now, and try again.');
    } catch {
      setProblem('That was not saved. Nothing has changed; try again.');
    } finally {
      running.current = false;
    }
  };

  return (
    <>
      <div className="lkd-actions">
        <button type="button" className="lk-link" aria-label={`Put this back, ${date}`} onClick={() => void write(text)}>
          Put this back
        </button>
        {standing.trim() === '' ? null : (
          <button type="button" className="lk-link" aria-label={`Keep both, ${date}`} onClick={() => void write(keepBoth(standing, text, ''))}>
            Keep both
          </button>
        )}
      </div>
      {problem === null ? null : (
        <p role="alert" className="lk-small">
          {problem}
        </p>
      )}
    </>
  );
}
