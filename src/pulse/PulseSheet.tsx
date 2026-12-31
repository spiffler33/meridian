/**
 * Pulse, as a small sheet: say it or type it, and it is a note.
 *
 * It is the fast way in, so it asks for nothing it does not need. A plain note
 * is saved on one control and finished; nothing has to be classified, reviewed
 * or waited for. What the app can offer to do with a note appears after the
 * note is safe, and closing the sheet instead is just as good an answer.
 *
 * The sheet draws. `capture.ts` does the work and `machine.ts` says what may
 * happen next; nothing here decides either.
 */

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';

import { Sheet } from '../components/lake/Sheet';
import { deviceTimeZone, timeLabel } from '../lib/calendar';
import { createCapture } from './capture';
import type { PulseSheetProps } from './contract';
import { NOTICE_TEXT } from './copy';
import { canSave } from './machine';
import type { CaptureState } from './machine';
import { Suggestions } from './Suggestions';
import './capture.css';

function titleFor(state: CaptureState): string {
  switch (state.phase) {
    case 'saved':
      return 'Saved';
    default:
      return 'A quick note';
  }
}

export function PulseSheet({ open, onClose, suggestions, onOpenHistory, onSaved }: PulseSheetProps) {
  const [capture] = useState(createCapture);
  const state = useSyncExternalStore(capture.subscribe, capture.getState);

  const fieldId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const done = useRef<HTMLButtonElement>(null);

  // Whoever closes the sheet — its own controls, Back, or the shell — it closes
  // here, so there is one place unfinished work is put away.
  useEffect(() => {
    if (!open) return;
    capture.open();
    return () => capture.close();
  }, [open, capture]);

  // The control that saved is gone once it has. Focus left on a removed element
  // falls to the page behind, and Escape and Tab with it.
  const { phase } = state;
  useEffect(() => {
    if (open && phase === 'saved') done.current?.focus({ preventScroll: true });
  }, [open, phase]);

  const save = async () => {
    const note = await capture.save();
    if (note !== null) onSaved?.(note);
  };

  const history = (
    <button type="button" className="lk-link" onClick={onOpenHistory}>
      Pulse history
    </button>
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      label="Capture a note"
      kicker="Pulse"
      title={titleFor(state)}
      initialFocus="first-field"
    >
      {phase === 'saved' && state.note !== null ? (
        <>
          <p className="lk-small pc-line" role="status">
            On this device since {timeLabel(state.note.at, deviceTimeZone())}
          </p>
          <p className="lk-text pc-said">{state.note.text}</p>
          <Suggestions key={state.note.id} suggestions={suggestions} note={state.note} />
          <div className="pc-foot">
            {history}
            <button ref={done} type="button" className="lk-option lk-primary pc-act" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <>
          <label className="pc-hidden" htmlFor={fieldId}>
            The note
          </label>
          <textarea
            ref={field}
            id={fieldId}
            className="lk-field pc-field"
            rows={3}
            value={state.text}
            readOnly={phase === 'saving'}
            placeholder="What’s happening?"
            enterKeyHint="done"
            onChange={(event) => capture.type(event.target.value)}
            onKeyDown={(event) => {
              // Enter saves, as it does in the box on the Pulse page. Not while
              // an input method is still composing: that Enter is choosing a
              // word, not finishing the note.
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void save();
            }}
          />
          {state.notice !== null ? (
            <p className="lk-small pc-line" role="status">
              {NOTICE_TEXT[state.notice]}
            </p>
          ) : null}
          <div className="pc-foot">
            {history}
            <button
              type="button"
              className="lk-option lk-primary pc-act"
              disabled={!canSave(state)}
              onClick={() => void save()}
            >
              {phase === 'saving' ? 'Saving' : 'Save'}
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}
