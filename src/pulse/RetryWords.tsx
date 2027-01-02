import { useEffect, useRef, useState } from 'react';
import type { Transcribed } from './transcription';
import { isBlank } from './machine';
import { NOTICE_TEXT, noticeForUnheard } from './copy';

/** A second transcript is a proposal. Only an explicit choice replaces a draft. */
export function RetryWords({ request, applyTranscript }: {
  request: (signal: AbortSignal) => Promise<Transcribed>;
  applyTranscript: (text: string) => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [alternative, setAlternative] = useState('');
  const [message, say] = useState('');
  const active = useRef<AbortController | null>(null);
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => () => { active.current?.abort(); }, []);

  function keep() {
    setAlternative('');
    say('');
    if (details.current) details.current.open = false;
  }

  async function again() {
    if (active.current) return;
    const out = new AbortController();
    active.current = out;
    setBusy(true);
    say('');
    try {
      const result = await request(out.signal);
      if (out.signal.aborted) return;
      if (result.text !== null && !isBlank(result.text)) {
        setAlternative(result.text);
      } else {
        const notice = noticeForUnheard(result.text === null ? result.why : 'silent');
        say(notice ? NOTICE_TEXT[notice] : 'Your draft is unchanged.');
      }
    } catch {
      if (!out.signal.aborted) say('Could not transcribe again. Your draft is unchanged.');
    } finally {
      active.current = null;
      if (!out.signal.aborted) setBusy(false);
    }
  }

  async function replace() {
    if (busy || !alternative) return;
    setBusy(true);
    try { await applyTranscript(alternative); keep(); }
    catch { say('Could not replace the draft. Your words are still here.'); }
    finally { setBusy(false); }
  }

  return (
    <details className="pc-retry" ref={details}>
      <summary>More</summary>
      {alternative ? <>
        <p className="lk-kicker">New transcript</p>
        <p className="lk-text" role="status">{alternative}</p>
        <div className="pc-row">
          <button type="button" className="lk-link" disabled={busy} onClick={keep}>Keep my edits</button>
          <button type="button" className="lk-link" disabled={busy} onClick={() => void replace()}>Use new transcript</button>
        </div>
      </> : <>
        <p className="lk-small">Try the original audio with automatic language detection. Compare the result before replacing your words.</p>
        <button type="button" className="lk-link" disabled={busy} onClick={() => void again()}>
          {busy ? 'Listening again…' : 'Retry transcription'}
        </button>
      </>}
      {message && <p className="lk-small" role="status">{message}</p>}
    </details>
  );
}
