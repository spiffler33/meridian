/**
 * Pulse, as a small sheet: say it or type it, and it is a note.
 *
 * It is the fast way in, so it asks for nothing it does not need. A plain note
 * is saved on one control and finished; nothing has to be classified, reviewed
 * or waited for. What the app can offer to do with a note appears after the
 * note is safe, and closing the sheet instead is just as good an answer.
 *
 * Opened by a tap, it goes straight to the microphone: one tap starts, one tap
 * stops, and the keyboard is one tap away throughout. Opened any other way — a
 * reload that kept the owner's place, the browser's Back or Forward — it waits
 * at the field, because nobody asked for a microphone. It has to have been on
 * the page, closed, to know the difference: mount it with the view and open it,
 * rather than mounting it open.
 *
 * The sheet draws. `capture.ts` does the work and `machine.ts` says what may
 * happen next; nothing here decides either.
 */

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

import { Icon } from '../components/lake/icons';
import { Sheet } from '../components/lake/Sheet';
import { deviceTimeZone, timeLabel } from '../lib/calendar';
import { createCapture } from './capture';
import { ClipPlayer } from './ClipPlayer';
import type { PulseSheetProps } from './contract';
import { leadsToKept, linesFor, titleFor } from './copy';
import { useOverHistoryPage } from './historyPage';
import { canSave, isBlank, offersRecording, showsRecorder } from './machine';
import { Suggestions } from './Suggestions';
import { clock } from './time';
import { TwoTap } from './TwoTap';
import './capture.css';

/**
 * Whether the owner's own tap is what is opening the sheet.
 *
 * Open layers are kept in the browser's history, so a reload, a Back or a
 * Forward can bring the sheet up with nobody having touched a microphone. Two
 * of those can be told for certain and are asked first: a sheet that arrives
 * already open was brought by the page it came with, and one that opens while
 * the browser is moving through its history was brought by that.
 *
 * Only then is the browser asked whether a tap is still fresh. On its own that
 * is not enough, because it stays fresh for seconds: a tap on anything at all,
 * and then Back, would have opened the microphone.
 */
function useOpenedByTap(open: boolean): () => boolean {
  const wasClosedHere = useRef(false);
  const inHistoryMove = useRef(false);

  useEffect(() => {
    if (!open) wasClosedHere.current = true;
  }, [open]);

  useEffect(() => {
    let timer = 0;
    const onMove = () => {
      inHistoryMove.current = true;
      window.clearTimeout(timer);
      // Everything the move opens, it opens in this same turn.
      timer = window.setTimeout(() => {
        inHistoryMove.current = false;
      }, 0);
    };
    // Capturing, so as to know before whoever opens the sheet on this event.
    window.addEventListener('popstate', onMove, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', onMove, true);
    };
  }, []);

  return useCallback(() => {
    if (!wasClosedHere.current || inHistoryMove.current) return false;
    const activation: UserActivation | undefined = navigator.userActivation;
    return activation === undefined || activation.isActive;
  }, []);
}

export function PulseSheet({ open, onClose, suggestions, onOpenHistory, onSaved }: PulseSheetProps) {
  const [capture] = useState(createCapture);
  const state = useSyncExternalStore(capture.subscribe, capture.getState);
  const waiting = useSyncExternalStore(capture.subscribe, capture.getWaiting);
  // Over the Pulse page, the way there is to get out of its way.
  const overHistory = useOverHistoryPage();
  const toHistory = overHistory ? onClose : onOpenHistory;

  const fieldId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  /** Whatever the owner would press next in the current phase. */
  const next = useRef<HTMLButtonElement>(null);
  const openedByTap = useOpenedByTap(open);

  // Whoever closes the sheet — its own controls, Back, or the shell — it closes
  // here, so there is one place unfinished work is put away and one place the
  // microphone is let go.
  useEffect(() => {
    if (!open) return;
    capture.open({ tapped: openedByTap() });
    return () => capture.close();
  }, [open, capture, openedByTap]);

  // The shell's single-letter shortcuts belong to the views, and the views are
  // behind this. Without it a stray key on a laptop leaves the page in the
  // middle of a sentence. Escape is let through: closing is what it is for.
  useEffect(() => {
    if (!open) return;
    const contain = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') event.stopPropagation();
    };
    document.addEventListener('keydown', contain);
    return () => document.removeEventListener('keydown', contain);
  }, [open]);

  /*
   * Focus follows the phase, because the control that ends one is gone in the
   * next, and focus dropped on the page behind takes Escape and Tab with it.
   *
   * A sheet that has just told the owner to type puts them in the field, and
   * the two moments with one obvious next thing — a recording to stop, a note
   * that is saved — put them on it. Beyond that focus is only ever rescued,
   * never taken: someone already typing stays where they are, and nothing opens
   * a phone's keyboard they did not ask for.
   */
  const { phase, notice } = state;
  useEffect(() => {
    if (!open) return;
    // Read afresh: on the way up, the effect above has already moved on from
    // the state this render was made of.
    const now = capture.getState();
    if (now.phase === 'ready' && now.notice !== null) {
      field.current?.focus({ preventScroll: true });
      return;
    }
    const active = document.activeElement;
    const lost = active === null || active === document.body;
    if (now.phase === 'recording' || now.phase === 'saved' || lost) next.current?.focus({ preventScroll: true });
  }, [open, phase, notice, capture]);

  const save = async () => {
    const note = await capture.save();
    if (note !== null) onSaved?.(note);
  };

  /** The field has to be on the page before it is focused, and a phone opens its keyboard only within the tap. */
  const turnToField = () => {
    flushSync(() => capture.typeInstead());
    field.current?.focus({ preventScroll: true });
  };

  /** Nothing was wanted after all. With no words in the field there is nothing left to stay open for. */
  const cancel = () => {
    capture.cancel();
    if (isBlank(capture.getState().text)) onClose();
  };

  const lines = (
    // One region, there in every phase, so a change in it is read out. The
    // title is repeated in it, unseen, because a heading changing is silent.
    <div role="status">
      <span className="pc-hidden">{titleFor(state)}.</span>
      {(phase === 'saved' && state.note !== null
        ? [`${timeLabel(state.note.at, deviceTimeZone())} · on this device`]
        : linesFor(state)
      ).map((line) => (
        <p key={line} className="lk-small pc-line">
          {line}
        </p>
      ))}
    </div>
  );

  const history = (
    <button type="button" className="lk-link pc-history" onClick={toHistory}>
      {waiting === 0 ? 'Pulse history' : `Pulse history · ${waiting} waiting`}
    </button>
  );

  const recorder = (
    <div className="pc-recorder">
      {phase === 'asking' ? (
        <span className="pc-round pc-round-idle" aria-hidden="true">
          <Icon name="mic" />
        </span>
      ) : (
        <>
          <Elapsed />
          <button
            ref={next}
            type="button"
            className="pc-round pc-stop"
            aria-label="Stop recording"
            disabled={phase !== 'recording'}
            onClick={capture.stop}
          >
            <Icon name="square" />
          </button>
        </>
      )}
      <div className="pc-row">
        <button type="button" className="lk-link" onClick={cancel}>
          Cancel
        </button>
        <button type="button" className="lk-link" onClick={turnToField}>
          Type instead
        </button>
      </div>
    </div>
  );

  const { clip } = state;
  const blank = isBlank(state.text);
  const writing = (
    <>
      {clip !== null ? (
        <div className="pc-row pc-clip">
          <ClipPlayer load={capture.loadClip} durationMs={clip.durationMs} name="the recording" />
          <TwoTap
            className="lk-link"
            label="Discard"
            confirm="Discard for good"
            describe="the recording"
            onConfirm={capture.discard}
          />
        </div>
      ) : null}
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
        placeholder={clip === null ? 'What’s happening?' : 'What you said'}
        enterKeyHint="done"
        onChange={(event) => capture.type(event.target.value)}
        onKeyDown={(event) => {
          // Enter saves, as it does in the box on the Pulse page. Not while an
          // input method is still composing: that Enter is choosing a word, not
          // finishing the note.
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void save();
        }}
      />
      {clip !== null && blank ? (
        <p className="lk-small pc-line">The dictation key on your keyboard works here.</p>
      ) : null}
      {leadsToKept(notice) ? (
        <button type="button" className="lk-option pc-lead pc-act-wide" onClick={toHistory}>
          See what is waiting
        </button>
      ) : null}
      <div className="pc-row pc-foot">
        {offersRecording(state) ? (
          <button ref={next} type="button" className="lk-option pc-act" onClick={capture.record}>
            <Icon name="mic" size="1.35em" />
            Record
          </button>
        ) : null}
        {clip !== null && clip.kept && blank ? (
          <button type="button" className="lk-option pc-act" onClick={onClose}>
            Keep for later
          </button>
        ) : null}
        {clip === null && !blank && notice === 'restored' ? (
          <TwoTap
            className="lk-option pc-act"
            label="Discard"
            confirm="Discard for good"
            describe="these words"
            onConfirm={capture.discard}
          />
        ) : null}
        {clip !== null && blank ? (
          <button
            ref={next}
            type="button"
            className="lk-option lk-primary pc-act"
            onClick={() => field.current?.focus({ preventScroll: true })}
          >
            Type it
          </button>
        ) : (
          <button
            type="button"
            className="lk-option lk-primary pc-act"
            disabled={!canSave(state)}
            onClick={() => void save()}
          >
            {phase === 'saving' ? 'Saving' : 'Save'}
          </button>
        )}
      </div>
      {history}
    </>
  );

  return (
    <Sheet open={open} onClose={onClose} label="Capture a note" kicker="Pulse" title={titleFor(state)}>
      {lines}
      {phase === 'saved' && state.note !== null ? (
        <>
          <p className="lk-text pc-said">{state.note.text}</p>
          <Suggestions key={state.note.id} suggestions={suggestions} note={state.note} />
          <div className="pc-row pc-foot">
            {history}
            <button ref={next} type="button" className="lk-option lk-primary pc-act" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : showsRecorder(state) ? (
        recorder
      ) : (
        writing
      )}
    </Sheet>
  );
}

/** How long this has been recording. It counts from when it appears, which is when the recorder started. */
function Elapsed() {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    const from = performance.now();
    const timer = window.setInterval(() => setMs(performance.now() - from), 250);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="pc-clock" role="timer">
      {clock(ms)}
    </span>
  );
}
