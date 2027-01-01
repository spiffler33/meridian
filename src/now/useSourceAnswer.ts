/**
 * What happens when a circle is tapped that the owner's own tap did not light.
 *
 * Nothing is written, because there is nothing of theirs to take back. The line
 * that says what did light it is lit itself for a moment, and holds the focus:
 * that is where it can be corrected.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** Long enough to look down and find it. */
const ANSWER_MS = 1200;

export function useSourceAnswer(): { correct: React.RefObject<HTMLButtonElement | null>; lit: boolean; answer: () => void } {
  const correct = useRef<HTMLButtonElement>(null);
  const [asked, setAsked] = useState(0);
  const [lit, setLit] = useState(false);

  useEffect(() => {
    if (asked === 0) return;
    const timer = window.setTimeout(() => setLit(false), ANSWER_MS);
    return () => window.clearTimeout(timer);
  }, [asked]);

  const answer = useCallback(() => {
    setAsked(times => times + 1);
    setLit(true);
    correct.current?.focus({ preventScroll: true });
  }, []);
  return { correct, lit, answer };
}
