/**
 * Pulse, as a small sheet: say it or type it, and it is a note.
 *
 * It is the fast way in, so it asks for nothing it does not need. A plain note
 * is saved on one control and finished; nothing has to be classified, reviewed
 * or waited for. What the app can offer to do with a note appears after the
 * note is safe, and closing the sheet instead is just as good an answer.
 *
 * What it can offer comes two ways. By default it is a few chips made from the
 * app's own state, which know nothing of the note. Where the owner has switched
 * on something that reads notes, the note is sent once it is saved, and the
 * sheet shows what it said (`Receipt.tsx`); the chips are then one tap away, as
 * the way to do it by hand, rather than a row of things the note may just have
 * denied.
 *
 * Opened by a tap, it goes straight to the microphone: one tap starts, one tap
 * stops, and the keyboard is one tap away throughout. Opened by its shortcut it
 * puts the keyboard in the field. Opened any other way — a
 * reload that kept the owner's place, the browser's Back or Forward — it waits
 * at the field, because nobody asked for a microphone. It has to have been on
 * the page, closed, to have seen the tap: mount it with the view, and open the
 * layer `pulse` from the click itself.
 *
 * The sheet draws. `capture.ts` does the work and `machine.ts` says what may
 * happen next; nothing here decides either.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

import { Icon } from '../components/lake/icons';
import { Sheet } from '../components/lake/Sheet';
import { deviceTimeZone, timeLabel } from '../lib/calendar';
import { isLayerOpen, subscribeLayers } from '../lib/layers';
import { createCapture } from './capture';
import { RetryWords } from './RetryWords';
import { CaptureSettings } from './CaptureSettings';
import { ClipPlayer } from './ClipPlayer';
import type { PulseSheetProps } from './contract';
import { leadsToKept, linesFor, titleFor } from './copy';
import { useOverHistoryPage } from './historyPage';
import { canSave, isBlank, offersRecording, showsRecorder } from './machine';
import { Receipt } from './Receipt';
import { Suggestions } from './Suggestions';
import { clock } from './time';
import { TwoTap } from './TwoTap';
import { showsByHand } from './understood';
import './capture.css';

/** What the shell opens this sheet as. */
const LAYER = 'pulse';

/**
 * What opened the sheet: the owner's own tap, a key of theirs, or nobody here.
 *
 * A microphone is opened because somebody tapped one and for no other reason,
 * so this goes by what caused the opening and never by how lately anything was
 * touched. The layer store tells its listeners from inside whatever opened the
 * layer: for a tap, while the browser is still handling the click; for Forward,
 * while it is handling a `popstate`. `window.event` is the event being handled
 * at that moment, so it is the answer, and nothing here depends on whether a
 * timer, a render or an effect happens to come first.
 *
 * What was not seen to be a tap is not one. A reload with the sheet up and a
 * view come back to with its sheet still open were opened by nobody here, and
 * an opening the store had to put off until the last one had closed is made in
 * the browser's event and not in the owner's. Record is one tap away in all of
 * them.
 *
 * A shortcut is a key and not a tap. It opens no microphone, and puts the
 * keyboard in the field and not on Record, where a stray Enter would ask for one.
 */
type OpenedBy = 'tap' | 'key' | null;

function useOpenedBy(): () => OpenedBy {
  const by = useRef<OpenedBy>(null);

  // A layout effect, so that it is listening before there is a microphone on
  // the screen to tap.
  useLayoutEffect(() => {
    let wasOpen = isLayerOpen(LAYER);
    return subscribeLayers(() => {
      const isOpen = isLayerOpen(LAYER);
      if (isOpen !== wasOpen) {
        const type = isOpen ? window.event?.type : undefined;
        by.current = type === 'click' ? 'tap' : type === 'keydown' ? 'key' : null;
      }
      wasOpen = isOpen;
    });
  }, []);

  return useCallback(() => {
    // Asked for once is asked for once.
    const asked = by.current;
    by.current = null;
    return asked;
  }, []);
}

function VoiceSetup({ refresh }: { refresh: () => Promise<void> }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details className="pc-retry" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>Set up voice</summary>
      {expanded && <CaptureSettings onSummary={refresh} />}
    </details>
  );
}

export function PulseSheet({ open, onClose, suggestions, onOpenHistory, onSaved, reader }: PulseSheetProps) {
  const [capture] = useState(() => createCapture(reader));
  const state = useSyncExternalStore(capture.subscribe, capture.getState);
  const waiting = useSyncExternalStore(capture.subscribe, capture.getWaiting);
  /** The recording here can be sent for its words: switched on, a key saved, and not already out. */
  const voiceReady = useSyncExternalStore(capture.subscribe, capture.getVoiceReady);
  const textOnly = useSyncExternalStore(capture.subscribe, capture.getTextOnly);
  const canHear = useSyncExternalStore(capture.subscribe, capture.getCanHear);
  // Over the Pulse page, the way there is to get out of its way.
  const overHistory = useOverHistoryPage();
  const toHistory = overHistory ? onClose : onOpenHistory;

  const fieldId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  /** Whatever the owner would press next in the current phase. */
  const next = useRef<HTMLButtonElement>(null);
  const openedBy = useOpenedBy();
  /** Opened from a key: whoever did it has a keyboard under their hands, and the field is where it types. */
  const keyed = useRef(false);

  // Whoever closes the sheet — its own controls, Back, or the shell — it closes
  // here, so there is one place unfinished work is put away and one place the
  // microphone is let go.
  useEffect(() => {
    if (!open) return;
    const by = openedBy();
    keyed.current = by === 'key';
    capture.open({ tapped: by === 'tap' });
    return () => capture.close();
  }, [open, capture, openedBy]);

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
  const { phase, notice, reading } = state;
  useEffect(() => {
    if (!open) return;
    // Read afresh: on the way up, the effect above has already moved on from
    // the state this render was made of.
    const now = capture.getState();
    if (now.phase === 'ready' && (now.notice !== null || keyed.current || textOnly)) {
      keyed.current = false;
      field.current?.focus({ preventScroll: true });
      return;
    }
    const active = document.activeElement;
    const lost = active === null || active === document.body;
    if (now.phase === 'recording' || now.phase === 'saved' || lost) next.current?.focus({ preventScroll: true });
  }, [open, phase, notice, capture, textOnly]);

  // The same rescue, and only that, for what follows a saved note: an answer
  // that was tapped is gone once it is given. Whoever is on another control, or
  // has not moved from Done, stays there.
  useEffect(() => {
    if (!open || reading === null) return;
    const active = document.activeElement;
    if (active === null || active === document.body) next.current?.focus({ preventScroll: true });
  }, [open, reading]);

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
  const clipId = state.capture?.id;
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
        className={'lk-field pc-field' + (state.expecting ? ' pc-streaming' : '')}
        rows={clip ? Math.max(3, Math.min(8, Math.ceil((state.text.length || state.preview?.length || 0) / 34))) : 3}
        aria-busy={state.expecting}
        value={state.text}
        readOnly={phase === 'saving'}
        placeholder={state.expecting
          ? state.preview ? (state.preview.length > 195 ? '…' + state.preview.slice(-190) : state.preview) : 'Listening back…'
          : clip === null ? 'What’s happening?' : 'What you said'}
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
      {open && voiceReady && clip && clipId && !blank && phase === 'recorded' && !state.expecting ? (
        <RetryWords key={clipId} request={signal => capture.retryWords(clipId, signal)}
          applyTranscript={text => {
            const current = capture.getState();
            if (current.capture?.id === clipId && current.phase === 'recorded') capture.type(text);
          }} />
      ) : null}
      {open && clip && !voiceReady && !textOnly && phase === 'recorded' ? (
        <VoiceSetup refresh={capture.refreshReader} />
      ) : null}
      {clip !== null && blank && !state.expecting && !voiceReady ? (
        <p className="lk-small pc-line">The dictation key on your keyboard works here.</p>
      ) : null}
      {leadsToKept(notice) ? (
        <button type="button" className="lk-option pc-lead pc-act-wide" onClick={toHistory}>
          See what is waiting
        </button>
      ) : null}
      {textOnly && blank && clip === null ? (
        <p className="lk-small pc-line">Claude reads typed notes. Choose OpenAI in Settings for voice.</p>
      ) : null}
      <div className="pc-row pc-foot">
        {!textOnly && offersRecording(state) ? (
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
        {state.expecting ? null : clip !== null && blank && canHear ? (
          // The owner's tap, and one request. The field above is still there to type in instead.
          <button ref={next} type="button" className="lk-option lk-primary pc-act" onClick={capture.hear}>
            Turn into words
          </button>
        ) : clip !== null && blank ? (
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
          {reading !== null ? <Receipt reading={reading} acts={capture} /> : null}
          <Suggestions key={state.note.id} suggestions={suggestions} note={state.note} away={!showsByHand(reading)} />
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
