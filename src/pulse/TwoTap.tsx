/**
 * A control for something that cannot be taken back: the first tap asks, in the
 * control's own place, and the second does it.
 *
 * In place, so there is no dialogue to read and nothing covers what is about to
 * go. The question puts itself away — on leaving the control, and after a few
 * seconds regardless, because Safari does not focus a button that is tapped and
 * so never reports it being left. A tap made a minute ago must not arm one made
 * now.
 */

import { useEffect, useState } from 'react';

const ASKED_FOR_MS = 4_000;

export function TwoTap({
  label,
  confirm,
  onConfirm,
  className,
  describe,
}: {
  label: string;
  /** What the control says once it has been tapped: what will happen, not "are you sure". */
  confirm: string;
  onConfirm: () => void;
  className?: string;
  /** Names what it acts on, for whoever cannot see what it sits beside. */
  describe?: string;
}) {
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    if (!asked) return;
    const timer = window.setTimeout(() => setAsked(false), ASKED_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [asked]);

  const words = asked ? confirm : label;
  const name = asked ? `${confirm}: ${describe}` : `${label} ${describe}`;
  return (
    <button
      type="button"
      className={className}
      data-asked={asked ? 'true' : undefined}
      aria-label={describe === undefined ? undefined : name}
      onBlur={() => setAsked(false)}
      onClick={() => {
        if (!asked) {
          setAsked(true);
          return;
        }
        setAsked(false);
        onConfirm();
      }}
    >
      {words}
    </button>
  );
}
