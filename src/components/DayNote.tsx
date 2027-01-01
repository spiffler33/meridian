/**
 * What was written about a day, and a way to change it.
 *
 * It is shown as words. A day is opened to see what it held, and a box waiting
 * to be filled on every one of them would be asking for something; so the field
 * comes when it is asked for. It saves by itself, and there is neither the words
 * nor a field until the day has been read: why that matters is in
 * `services/dayNote`, which does all of it.
 */

import { useState, useSyncExternalStore } from 'react';

import { openDayNote } from '../services/dayNote';

export function DayNote({ date }: { date: string }) {
  // One field to a day. Given another day this is another field, and the words
  // that were in the last one stay with the day they were written on.
  return <Note key={date} date={date} />;
}

function Note({ date }: { date: string }) {
  const [note] = useState(() => openDayNote(date));
  const { recorded, draft, problem } = useSyncExternalStore(note.subscribe, note.getState);
  const [writing, setWriting] = useState(false);
  const text = draft ?? recorded;

  const problemLine =
    problem === null ? null : (
      <p role="alert" className="lk-text">
        {problem === 'unread'
          ? 'This day’s note could not be read, so there is nowhere to write yet. Nothing has been changed.'
          : 'Not saved on this device. What you wrote is still here.'}{' '}
        <button type="button" onClick={note.retry} className="lk-link">
          Try again
        </button>
      </p>
    );

  if (text === null)
    return (
      problemLine ?? (
        <p role="status" className="lk-small shell-wait">
          Reading this day.
        </p>
      )
    );

  if (!writing && draft === null)
    return (
      <>
        {text === '' ? null : <p className="lk-text day-written">{text}</p>}
        <button type="button" className="lk-link" onClick={() => setWriting(true)}>
          {text === '' ? 'Write a note' : 'Edit the note'}
        </button>
        {problemLine}
      </>
    );

  return (
    <>
      <textarea
        value={text}
        onChange={(event) => note.write(event.target.value)}
        onBlur={note.settle}
        aria-label="The day’s note"
        rows={5}
        className="lk-field"
        autoFocus
        // At the end of what is there, which is where somebody adding to it starts.
        onFocus={(event) => event.target.setSelectionRange(event.target.value.length, event.target.value.length)}
      />
      <div className="day-writing">
        <button
          type="button"
          className="lk-link"
          onClick={() => {
            note.settle();
            setWriting(false);
          }}
        >
          Done
        </button>
        {/* Said by the field's own state, so it is never "saved" before it is. */}
        <span role="status" className="lk-small">
          {draft === null ? '' : 'Saving'}
        </span>
      </div>
      {problemLine}
    </>
  );
}
