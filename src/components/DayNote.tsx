/**
 * A day's note, to read and to add to.
 *
 * It saves by itself. The field is not there until the day has been read, so an
 * old day is never offered as an empty one; why that matters is in
 * `services/dayNote`, which does all of it.
 */

import { useState, useSyncExternalStore } from 'react';

import { openDayNote } from '../services/dayNote';
import { Section } from './Section';

export function DayNote({ date }: { date: string }) {
  // One field to a day. Given another day this is another field, and the words
  // that were in the last one stay with the day they were written on.
  return <Field key={date} date={date} />;
}

function Field({ date }: { date: string }) {
  const [note] = useState(() => openDayNote(date));
  const { recorded, draft, problem } = useSyncExternalStore(note.subscribe, note.getState);
  const text = draft ?? recorded;

  return (
    <Section
      label="thoughts"
      aside={
        <span className="text-xs text-text-muted tabular-nums">
          {draft !== null ? 'saving' : text === null || text === '' ? '' : text.length}
        </span>
      }
    >
      {text === null ? (
        problem === null ? (
          <p role="status" className="shell-wait text-sm text-text-muted">
            reading this day.
          </p>
        ) : null
      ) : (
        <textarea
          value={text}
          onChange={(event) => note.write(event.target.value)}
          onBlur={note.settle}
          aria-label="thoughts"
          placeholder="what's on your mind?"
          className="w-full h-28 font-read text-base text-text bg-transparent rounded p-0 resize-none placeholder:text-text-muted"
        />
      )}
      {problem === null ? null : (
        <p role="alert" className="text-sm text-text">
          {problem === 'unread'
            ? 'this day’s note could not be read, so there is nowhere to write yet. nothing has been changed.'
            : 'not saved on this device. what you wrote is still here.'}{' '}
          <button type="button" onClick={note.retry} className="text-accent underline underline-offset-2">
            try again
          </button>
        </p>
      )}
    </Section>
  );
}
