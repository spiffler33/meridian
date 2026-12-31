/**
 * What was said or typed and never became a note, on the page where notes live.
 *
 * Each can be played, typed out, or thrown away, and nothing here happens by
 * itself: a recording is not removed for being old, and is not turned into
 * words by waiting. The section is there only while something is in it, or while
 * this device cannot say whether anything is.
 *
 * Typing one out saves it as the pulse it always was going to be — under the id
 * it was given when the owner began, at the moment they began — so it lands in
 * the stream where it was said and not where it was typed.
 */

import { useEffect, useRef, useState } from 'react';

import { Section } from '../components/Section';
import { dayKey, timeLabel } from '../lib/calendar';
import { formatShortDate, getToday } from '../utils/dates';
import { announceCaptureChanged } from './changes';
import { ClipPlayer } from './ClipPlayer';
import { WORDS_DELAY_MS } from './limits';
import { LineEditor } from './LineEditor';
import { isBlank } from './machine';
import { discard, keepWords, loadSound, settle } from './pending';
import type { PendingCapture } from './pending';
import { saveNote } from './save';
import { TwoTap } from './TwoTap';
import './capture.css';

/** `14:05` today, `11 Jan 14:05` on any other day. */
function whenLabel(at: string, timeZone: string): string {
  const time = timeLabel(at, timeZone);
  const instant = Date.parse(at);
  if (!Number.isFinite(instant)) return time;
  const day = dayKey(instant, timeZone);
  return day === getToday() ? time : `${formatShortDate(day)} ${time}`;
}

interface KeptRecordingsProps {
  waiting: readonly PendingCapture[];
  /** This device could not be asked what it holds, which is not the same as holding nothing. */
  unread: boolean;
  timeZone: string;
}

export function KeptRecordings({ waiting, unread, timeZone }: KeptRecordingsProps) {
  if (waiting.length === 0 && !unread) return null;
  return (
    <div className="mt-6">
      <Section label="waiting">
        {unread ? (
          <p role="status" className="text-xs text-text-muted">
            recordings and drafts kept on this device cannot be read right now. close meridian and open it again to
            look once more. notes are not affected.
          </p>
        ) : (
          <p className="text-xs text-text-muted">
            not notes yet. each stays on this device until it is typed out or discarded.
          </p>
        )}
        <ul className="space-y-4">
          {waiting.map((capture) => (
            <KeptRow key={capture.id} capture={capture} timeZone={timeZone} />
          ))}
        </ul>
      </Section>
    </div>
  );
}

function KeptRow({ capture, timeZone }: { capture: PendingCapture; timeZone: string }) {
  const [typing, setTyping] = useState(false);
  const [failed, setFailed] = useState(false);
  const when = whenLabel(capture.at, timeZone);
  const name = `${capture.audio === null ? 'the words' : 'the recording'} from ${when}`;

  // What is being typed is written down as it goes, for the reason the sheet
  // does it: this page can be reloaded under the owner's hands.
  const unwritten = useRef<string | null>(null);
  const timer = useRef(0);
  const { id, at, heardBy } = capture;
  const wordsOnly = capture.audio === null;
  useEffect(() => {
    if (!typing) return;
    return () => {
      window.clearTimeout(timer.current);
      timer.current = 0;
      const text = unwritten.current;
      unwritten.current = null;
      if (text === null) return;
      // Said out loud this time: the line shows these words once this is gone.
      void keepWords({ id, at }, { text, heardBy }).then(announceCaptureChanged, () => undefined);
    };
  }, [typing, id, at, heardBy]);

  const write = (text: string) => {
    if (wordsOnly && isBlank(text)) {
      // Cleared to be typed again. Writing that down would leave nothing in
      // this capture, and the next look would tidy it away mid-sentence. The
      // words it had stand until there are others, or it is discarded.
      unwritten.current = null;
      return;
    }
    unwritten.current = text;
    // One on its way takes the latest with it, so steady typing cannot put it off.
    if (timer.current !== 0) return;
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      const latest = unwritten.current;
      if (latest !== null) void keepWords({ id, at }, { text: latest, heardBy }).catch(() => undefined);
    }, WORDS_DELAY_MS);
  };

  const finish = async (text: string): Promise<boolean> => {
    try {
      await saveNote({ id, at, text });
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to save a kept recording:', error);
      return false;
    }
    // Safe now, so its sound can go. Anything still on its way to be kept is
    // dropped with it.
    window.clearTimeout(timer.current);
    timer.current = 0;
    unwritten.current = null;
    void settle(id).catch(() => undefined);
    return true;
  };

  return (
    <li className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3">
        <time dateTime={at} className="font-mono text-xs tabular-nums text-text-muted">
          {when}
        </time>
        {capture.audio !== null ? (
          <ClipPlayer load={() => loadSound(id)} durationMs={capture.audio.durationMs} name={name} />
        ) : null}
        <span className="ml-auto flex items-baseline gap-4 text-xs">
          {typing ? null : (
            <button
              type="button"
              onClick={() => setTyping(true)}
              aria-label={`${isBlank(capture.text) ? 'type out' : 'finish'} ${name}`}
              className="py-2 text-accent hover:underline"
            >
              {isBlank(capture.text) ? 'type it' : 'finish it'}
            </button>
          )}
          <TwoTap
            label="discard"
            confirm="discard for good"
            describe={name}
            className="py-2 text-text-muted transition-colors hover:text-text data-[asked]:text-error"
            onConfirm={() => {
              setFailed(false);
              discard(id).catch(() => setFailed(true));
            }}
          />
        </span>
      </div>
      {typing ? (
        <LineEditor
          label={`what ${name} says`}
          initial={capture.text}
          onSave={finish}
          onLeave={() => setTyping(false)}
          onChange={write}
        />
      ) : isBlank(capture.text) ? null : (
        <p className="font-read text-base text-text">{capture.text}</p>
      )}
      {heardBy !== null && !isBlank(capture.text) ? (
        <p className="text-xs text-text-muted">heard by {heardBy}. it can be wrong: read it before you save.</p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-xs text-error">
          not discarded. it is still on this device.
        </p>
      ) : null}
    </li>
  );
}
