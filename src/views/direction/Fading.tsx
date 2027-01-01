/**
 * The review horizon: how long a context with no end lasts when nothing more is
 * said about it. It is set up once, so it is in Settings; what it does to one
 * context is said on that context, in Direction.
 */

import { useState } from 'react';

import { Editor, Field, Section } from './parts';
import { useDirection, useInlineEditor, useWrite } from './useDirection';
import { daysWords } from './words';

/** A year of saying nothing. What is stored reads back only up to here. */
const MAX_FADE_DAYS = 366;

function FadeEditor({ onDone }: { onDone: () => void }) {
  const { gateway, snapshot } = useDirection();
  const { failed, run } = useWrite();
  const [text, setText] = useState(String(snapshot.profile.preferences.openContextFadeDays));
  const [attempt, setAttempt] = useState(0);

  const days = text.trim() === '' ? NaN : Number(text);
  const error =
    Number.isInteger(days) && days >= 1 && days <= MAX_FADE_DAYS ? null : `A whole number of days, 1 to ${MAX_FADE_DAYS}.`;

  const save = async () => {
    if (error !== null) {
      setAttempt(attempt + 1);
      return;
    }
    if (await run(() => gateway.saveFadeDays(days))) onDone();
  };

  return (
    <Editor
      label="When an open-ended context fades"
      failed={failed}
      attempt={attempt}
      onSave={() => void save()}
      onCancel={onDone}
    >
      <Field label="Days until it fades" error={attempt > 0 ? error : null}>
        {wiring => (
          <input
            {...wiring}
            type="text"
            inputMode="numeric"
            className="lk-field lkd-short"
            autoFocus
            value={text}
            onChange={event => setText(event.target.value)}
          />
        )}
      </Field>
    </Editor>
  );
}

export function Fading() {
  const { snapshot } = useDirection();
  const { open, show, hide, opener } = useInlineEditor();
  if (open)
    return (
      <Section title="Open-ended contexts">
        <FadeEditor onDone={hide} />
      </Section>
    );
  return (
    <Section title="Open-ended contexts">
    <div className="lkd-said">
      <p className="lk-small">
        An open-ended context fades after {daysWords(snapshot.profile.preferences.openContextFadeDays)}, unless you say
        it is still true.
      </p>
      <button
        ref={opener}
        type="button"
        className="lk-link"
        aria-label="Change when an open-ended context fades"
        onClick={show}
      >
        Change
      </button>
    </div>
    </Section>
  );
}
