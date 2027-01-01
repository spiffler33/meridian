/**
 * The Pulse page's window onto the pulses.
 *
 * Capture is the whole point, so capture is what this optimises for: the write
 * goes to the outbox and the line renders, with no network anywhere in the
 * path. A push happens later — on the debounce, on the next foreground — and
 * the line is already the owner's either way.
 *
 * It reads on mount, and again whenever the session changes: a pull landing with
 * another device's notes, a fold, a write made elsewhere in this tab. It used to
 * read once, and a first open could then show an empty page until it was opened
 * again. Another TAB's write is still unseen until this one's session is reset,
 * which is the staleness the architecture documents.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { subscribeSession } from '../lib/entities';
import type { PulseEffect, PulseRow } from '../lib/entities';
import { pulsesForDay } from '../lib/pulse';
import { scheduleFlush } from '../lib/sync';
import { onCaptureChanged } from '../pulse/changes';
import {
  applyPulseEffect,
  approvePulseVocabProposal,
  codeCapturedPulse,
  codeUncodedPulses,
  correctPulse,
  createPulse,
  deletePulse,
  dismissPulseEffect,
  dismissPulseVocabProposal,
  getPulses,
} from '../services/data';

/**
 * The floor between two foreground sweeps. See the foreground effect below for
 * why a floor exists at all: without it a declined pulse is re-billed on every
 * pickup.
 */
const SWEEP_MIN_INTERVAL_MS = 5 * 60 * 1000;

export interface Pulses {
  /** The day's pulses, oldest first — the page reads downward into the box. */
  today: PulseRow[];
  /** The store has answered at least once. Until then an empty day is not known to be empty. */
  known: boolean;
  /** Capture one. Resolves false when nothing was saved, so the box can keep the text. */
  capture: (text: string) => Promise<boolean>;
  remove: (id: string) => void;
  /**
   * Put corrected words in a line's place, at the moment the line was about.
   * Resolves false when nothing was written, so the editor can keep the words.
   */
  correct: (id: string, text: string) => Promise<boolean>;
  /**
   * Apply that proposal on that pulse, and drop its chip.
   *
   * The effect itself, never its position: an apply shifts the rest of the
   * list down, so a second tap landing before the repaint — or after a repaint
   * that never came — would name a different proposal (see `applyPulseEffect`).
   */
  applyEffect: (pulseId: string, effect: PulseEffect) => void;
  /** Drop the chip and keep the coding. Carried by value, for the same reason. */
  dismissEffect: (pulseId: string, effect: PulseEffect) => void;
  /** Approve the vocabulary proposal. Always a tap — it has no auto path. */
  applyVocab: (pulseId: string) => void;
  dismissVocab: (pulseId: string) => void;
}

/** `onSaved` hears of each line the owner has just saved on this page, typed or corrected, once it is durable. */
export function usePulses(day: string, timeZone: string, onSaved?: (saved: PulseRow) => void): Pulses {
  const [rows, setRows] = useState<PulseRow[]>([]);
  const [known, setKnown] = useState(false);

  // Nothing may be set after the view closes: a capture is a write to
  // IndexedDB and its answer outlives whatever the owner typed it into.
  const live = useRef(true);
  // Ends the backlog sweep when the page it was opened for is gone, so a
  // glance at Pulse cannot leave a queue of paid calls running behind the app.
  const sweeper = useRef<AbortController | null>(null);
  useEffect(() => {
    live.current = true;
    const controller = new AbortController();
    sweeper.current = controller;
    return () => {
      live.current = false;
      controller.abort();
    };
  }, []);

  /**
   * Lines deleted or replaced here since the page opened.
   *
   * A re-read that began before one of those writes still has the line in it,
   * and everything after would then keep it: the merge below cannot tell a line
   * the store has never heard of from one it has just let go. What the owner
   * took away stays away, whichever read lands last.
   */
  const gone = useRef(new Set<string>());
  /** Lines saved on this page that no read has come back with yet. */
  const fresh = useRef(new Set<string>());
  /** Which read was asked for last. One that began earlier and ends later has older news. */
  const reads = useRef(0);

  /**
   * Re-read the store into the list, without losing a line captured while the
   * read was in flight.
   *
   * The store is the answer for every pulse it knows about — a coding that
   * landed, a delete that stuck. But a capture that resolved after this read
   * started is only in `previous`, and replacing the list wholesale would take
   * it off the screen until something else refreshed. "Your line disappeared"
   * is the one failure capture must not have. That is for lines saved here and
   * for no others: one that was on screen and is not in the store any more was
   * deleted or corrected on another device, and goes.
   *
   * No name table any more: the chips that named a habit or a tower item left
   * with phase 4, and resolving those ids is exactly the reading fence 9
   * forbids. One chip is left and it names nothing.
   */
  const refresh = useCallback(async () => {
    reads.current += 1;
    const mine = reads.current;
    const stored = await getPulses();
    if (!live.current || mine !== reads.current) return;
    const removed = new Set(gone.current);
    // As they stood for this read, before the ones it did bring back are struck off.
    const unseen = new Set(fresh.current);
    for (const { id } of stored) fresh.current.delete(id);
    setKnown(true);
    setRows((previous) => {
      const known = new Set(stored.map((row) => row.id));
      const missed = previous.filter((row) => !known.has(row.id) && unseen.has(row.id));
      const rows = missed.length === 0 ? stored : [...stored, ...missed];
      return removed.size === 0 ? rows : rows.filter((row) => !removed.has(row.id));
    });
  }, []);

  /**
   * The backlog sweep, then a re-read so a pulse that just went from uncoded
   * to coded repaints. Never awaited by anything the owner is waiting on (O1).
   *
   * One at a time: a second sweep entered while the first is still walking the
   * backlog would re-read the same rows and race its own refresh, and the
   * data layer's per-pulse guard would make every call it managed to start a
   * no-op anyway.
   */
  const sweeping = useRef(false);
  const lastSweptAt = useRef(0);
  const sweepThenRefresh = useCallback(async () => {
    if (sweeping.current) return;
    sweeping.current = true;
    // Every sweep stamps the clock, not just the foreground one, or a pickup
    // moments after an open would walk the same backlog twice and pay twice.
    lastSweptAt.current = Date.now();
    try {
      await codeUncodedPulses(sweeper.current?.signal);
      await refresh();
    } catch (error) {
      // The rows already on screen stay as they are; the next successful
      // read (another save, another open) catches up.
      if (import.meta.env.DEV) console.error('Failed to refresh pulses after coding:', error);
    } finally {
      sweeping.current = false;
    }
  }, [refresh]);

  useEffect(() => {
    void (async () => {
      try {
        await refresh();
      } catch (error) {
        // A store that cannot be read is an empty stream, which is what an
        // owner with nothing captured today sees anyway.
        if (import.meta.env.DEV) console.error('Failed to read pulses:', error);
      }
      // "Uncoded pulses are coded on next open" — this is the open. It is no
      // longer the ONLY place the backlog is walked; see the foreground sweep
      // below. Off the render path already: the initial read has settled.
      void sweepThenRefresh();
    })();
  }, [refresh, sweepThenRefresh]);

  /**
   * Sweep again when the app comes back to the foreground.
   *
   * On-save coding swallows every failure silently (`codeRow`), and the mount
   * sweep above only re-runs when this view is mounted afresh. An installed
   * PWA that is backgrounded and resumed does neither, so one dropped call
   * used to leave a pulse uncoded until the app was next launched cold —
   * measured on real data: a Saturday dinner captured 2026-08-30T01:48Z was
   * still uncoded hours later, with two pulses either side of it coded fine.
   * Nothing on screen said so, and the ledger silently lacked a meal.
   *
   * Picking the phone back up is now the retry, which is the only retry an
   * owner should ever have to perform.
   *
   * `SWEEP_MIN_INTERVAL_MS` is what keeps that from becoming a bill. A pulse
   * the coder DECLINES stays uncoded on purpose (fence 2's null coding is a
   * finished outcome, not a failure), so it is a candidate again on every
   * sweep; without a floor, a phone picked up fifty times would pay for that
   * same pulse fifty times. Five minutes keeps the retry feeling immediate
   * while capping a stubborn pulse at one call per five minutes of use.
   */
  useEffect(() => {
    const onForeground = () => {
      const now = Date.now();
      if (now - lastSweptAt.current < SWEEP_MIN_INTERVAL_MS) return;
      lastSweptAt.current = now;
      void sweepThenRefresh();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') onForeground();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onForeground);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onForeground);
    };
  }, [sweepThenRefresh]);

  // Whatever changed the record, what is on the page is asked for again. A read
  // and nothing else: no note is coded or sent for having arrived.
  useEffect(
    () =>
      subscribeSession(() => {
        refresh().catch((error: unknown) => {
          if (import.meta.env.DEV) console.error('Failed to re-read pulses:', error);
        });
      }),
    [refresh]
  );

  /**
   * Read again when a note is saved somewhere other than the box below: the
   * capture sheet over this page, or a recording typed out on it. A read and
   * nothing else. Whoever saved the line has already sent it to be coded, and
   * the sweeps above are the only things that walk the backlog.
   */
  useEffect(
    () =>
      onCaptureChanged(() => {
        refresh().catch((error: unknown) => {
          if (import.meta.env.DEV) console.error('Failed to re-read pulses:', error);
        });
      }),
    [refresh]
  );

  const capture = useCallback(async (text: string): Promise<boolean> => {
    // An empty Enter is a no-op, not an empty pulse.
    if (text.trim().length === 0) return false;

    // Only the durable write is inside the try, and only its failure answers
    // false. Anything after it throwing would report a write that HAS landed
    // as lost, and the caller hands the text back: a second Enter then makes
    // a duplicate pulse, for one thing the owner said once.
    let saved: PulseRow;
    try {
      saved = await createPulse(text);
    } catch (error) {
      // The line is in no journal and never will be. Saying so is the caller's
      // job — it still has the text, and handing it back is the only way the
      // utterance is not simply lost.
      if (import.meta.env.DEV) console.error('Failed to capture a pulse:', error);
      return false;
    }

    // An edit that never reaches the journal is an edit the other device
    // never sees. The debounce inside collapses a burst into one push.
    scheduleFlush();
    fresh.current.add(saved.id);
    if (live.current) setRows((previous) => [...previous.filter((row) => row.id !== saved.id), saved]);
    onSaved?.(saved);
    // "Coding runs on-save when online" — this line, not the whole history.
    // Fired, not awaited: capture has already resolved by the time this
    // settles, network dead or not (O1). It is not tied to the mount the way
    // the sweep is: this is one call, for the line the owner just typed, and
    // navigating away the same second should not throw its answer away.
    void (async () => {
      try {
        await codeCapturedPulse(saved.id);
        await refresh();
      } catch (error) {
        if (import.meta.env.DEV) console.error('Failed to refresh pulses after coding:', error);
      }
    })();
    return true;
  }, [refresh, onSaved]);

  const remove = useCallback((id: string) => {
    // Optimistic, and put back on a throw. The delete either happened or it
    // did not; a line that reappears is the honest report of the second.
    gone.current.add(id);
    setRows((previous) => previous.filter((row) => row.id !== id));
    void (async () => {
      // Only the durable write is inside the try: anything after it throwing
      // would report a delete that HAS landed as failed, and this catch's
      // recovery — restoring the row from the store — would run for a store
      // that no longer has it.
      try {
        await deletePulse(id);
      } catch (error) {
        if (import.meta.env.DEV) console.error('Failed to delete a pulse:', error);
        gone.current.delete(id);
        // Re-read rather than put a remembered copy back. The write failed, so
        // the store still holds the pulse, and the store is the answer — a copy
        // kept in a closure would also have to be kept correct.
        try {
          await refresh();
        } catch (reread) {
          if (import.meta.env.DEV) console.error('Failed to re-read pulses:', reread);
        }
        return;
      }
      // Same push path as every other write; the debounce collapses a burst.
      scheduleFlush();
    })();
  }, [refresh]);

  /**
   * Correct a line: a new pulse in the old one's place (`correctPulse`).
   *
   * Not optimistic, for the reason a chip is not: the line on screen is what
   * the store holds, and until the write lands that is still the old one. A
   * correction is a new line, so it is coded the way a captured one is — once,
   * by the same call, and never waited for.
   */
  const correct = useCallback(async (id: string, text: string): Promise<boolean> => {
    let corrected: PulseRow;
    try {
      corrected = await correctPulse(id, text);
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to correct a pulse:', error);
      return false;
    }
    // The same words. Nothing was written, so there is nothing to push or code.
    if (corrected.id === id) return true;

    gone.current.add(id);
    scheduleFlush();
    fresh.current.add(corrected.id);
    if (live.current) setRows((previous) => [...previous.filter((row) => row.id !== id && row.id !== corrected.id), corrected]);
    onSaved?.(corrected);
    void (async () => {
      try {
        await codeCapturedPulse(corrected.id);
        await refresh();
      } catch (error) {
        if (import.meta.env.DEV) console.error('Failed to refresh pulses after coding:', error);
      }
    })();
    return true;
  }, [refresh, onSaved]);

  /**
   * Act on a chip, then re-read.
   *
   * Not optimistic, unlike `remove`. A tap here is a write to two entities at
   * once and the answer is whatever the fold says afterwards — showing the
   * chip gone before the commit resolved would mean showing a task spawned
   * that was not. The tap is a local IndexedDB write, so the wait is a frame.
   */
  const act = useCallback((work: () => Promise<void>) => {
    void (async () => {
      // Only work() answers for this catch. scheduleFlush cannot fail in
      // practice, but folding it into the same try would let its failure be
      // reported as "the act failed" — the catch's actual story, "nothing
      // happened", would be false for a write that landed.
      let acted = false;
      try {
        await work();
        acted = true;
      } catch (error) {
        // The chip is still there and still tappable, which is the honest
        // report: nothing happened.
        if (import.meta.env.DEV) console.error('Failed to act on a pulse proposal:', error);
      }
      // Same push path as every other write; the debounce collapses a burst.
      if (acted) scheduleFlush();
      try {
        await refresh();
      } catch (error) {
        if (import.meta.env.DEV) console.error('Failed to re-read pulses:', error);
      }
    })();
  }, [refresh]);

  const applyEffect = useCallback(
    (pulseId: string, effect: PulseEffect) => act(() => applyPulseEffect(pulseId, effect)),
    [act]
  );
  const dismissEffect = useCallback(
    (pulseId: string, effect: PulseEffect) => act(() => dismissPulseEffect(pulseId, effect)),
    [act]
  );
  const applyVocab = useCallback((pulseId: string) => act(() => approvePulseVocabProposal(pulseId)), [act]);
  const dismissVocab = useCallback((pulseId: string) => act(() => dismissPulseVocabProposal(pulseId)), [act]);

  const today = useMemo(() => pulsesForDay(rows, day, timeZone), [rows, day, timeZone]);

  return { today, known, capture, remove, correct, applyEffect, dismissEffect, applyVocab, dismissVocab };
}
