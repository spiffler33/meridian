/**
 * The wall clock, as often as Now needs it and no more.
 *
 * Now says "in 1h 45m", and that sentence goes stale by itself. This hook
 * holds the current instant and moves it:
 *
 *   - on every minute boundary (aligned to the boundary, not sixty seconds
 *     after mount, so the interval ticks over when a watch would);
 *   - when the app comes back to the foreground or regains focus — a phone
 *     that slept through midnight wakes up on the right day without a reload,
 *     and a laptop that changed timezone is re-read at the same moment;
 *   - at `wakeAtMs`, when the projection has said it stops being true sooner
 *     than the next minute.
 *
 * No timer runs while the page is hidden. It is the only place in the app
 * that reads `Date.now()` for Now: everything downstream takes the instant as
 * an argument, which is what lets a browser test own the clock.
 */

import { useEffect, useState } from 'react';

const MINUTE_MS = 60_000;

/** Browsers clamp long timeouts and drift on short ones; never schedule tighter than this. */
const MIN_DELAY_MS = 250;

export function useNowClock(wakeAtMs: number | null): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let timer = 0;

    const schedule = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== 'visible') return;
      const current = Date.now();
      const nextMinute = MINUTE_MS - (current % MINUTE_MS);
      const untilWake = wakeAtMs !== null && wakeAtMs > current ? wakeAtMs - current : Infinity;
      const delay = Math.max(MIN_DELAY_MS, Math.min(nextMinute, untilWake));
      timer = window.setTimeout(tick, delay);
    };

    const tick = () => {
      setNowMs(Date.now());
      schedule();
    };

    const onForeground = () => {
      if (document.visibilityState === 'visible') tick();
      else window.clearTimeout(timer);
    };

    schedule();
    document.addEventListener('visibilitychange', onForeground);
    window.addEventListener('focus', onForeground);
    window.addEventListener('pageshow', onForeground);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onForeground);
      window.removeEventListener('focus', onForeground);
      window.removeEventListener('pageshow', onForeground);
    };
  }, [wakeAtMs]);

  return nowMs;
}
