/**
 * Words for one line of the stream, typed in the line's own place: a recording
 * being typed out, a pulse being corrected.
 *
 * It behaves like the box at the foot of the page because it is the same act.
 * Enter saves, Escape leaves, and words that could not be saved stay where they
 * are with one line saying so.
 */

import { useEffect, useRef, useState } from 'react';

import { isBlank } from './machine';

type Standing = 'open' | 'saving' | 'failed';

export function LineEditor({
  label,
  initial,
  onSave,
  onLeave,
  onChange,
}: {
  /** The field's accessible name. */
  label: string;
  initial: string;
  /** Resolves true once the words are durable. The caller then takes this away. */
  onSave: (text: string) => Promise<boolean>;
  onLeave: () => void;
  onChange?: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const [standing, setStanding] = useState<Standing>('open');
  // Taken in the tap itself. A second one arrives before the render that would
  // have disabled the control.
  const busy = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const node = field.current;
    if (node === null) return;
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
  }, []);

  const save = async () => {
    if (busy.current || isBlank(text)) return;
    busy.current = true;
    setStanding('saving');
    const saved = await onSave(text).catch(() => false);
    busy.current = false;
    if (!saved) setStanding('failed');
  };

  return (
    <div className="space-y-2">
      <textarea
        ref={field}
        rows={2}
        value={text}
        readOnly={standing === 'saving'}
        aria-label={label}
        enterKeyHint="done"
        onChange={(event) => {
          setText(event.target.value);
          setStanding('open');
          onChange?.(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            onLeave();
            return;
          }
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void save();
        }}
        className="block w-full resize-none border-b border-border bg-transparent font-read text-base text-text transition-colors placeholder:text-text-muted focus:border-accent focus:outline-none"
      />
      <div className="flex items-baseline gap-4 text-xs">
        <button
          type="button"
          onClick={() => void save()}
          disabled={standing === 'saving' || isBlank(text)}
          className="py-2 text-accent hover:underline disabled:text-text-muted disabled:no-underline"
        >
          {standing === 'saving' ? 'saving' : 'save'}
        </button>
        <button type="button" onClick={onLeave} className="py-2 text-text-muted transition-colors hover:text-text">
          cancel
        </button>
        {standing === 'failed' ? (
          <span role="alert" className="text-error">
            not saved. the words are still here.
          </span>
        ) : null}
      </div>
    </div>
  );
}
