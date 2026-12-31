/**
 * How the Direction screen reads and writes.
 *
 * One snapshot, read whole, shared with every section through context: no two
 * parts of the page can disagree about what is true. Every write goes through
 * `useWrite`, which is where the screen's promises are kept — one at a time, a
 * re-load before it counts as finished, and a refusal that says so and leaves
 * whatever the owner typed exactly where it was.
 *
 * Nothing here is optimistic. These writes are local and land in a few
 * milliseconds; showing a change before it is durable would buy nothing and
 * would have to be taken back in public when it was refused.
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { useNowClock } from '../../hooks/useNowClock';
import type { DirectionGateway, DirectionSnapshot } from './gateway';

// ============================================================================
// Reading
// ============================================================================

export interface SnapshotState {
  /** The last one that loaded, or null before the first has. */
  snapshot: DirectionSnapshot | null;
  /** The latest load was refused. What is on screen, if anything, is the one before it. */
  failed: boolean;
  /** Read again. Resolves once an answer newer than this call is on screen. */
  refresh: () => Promise<void>;
}

/**
 * The snapshot, kept true: on mount, when the gateway says something changed,
 * on the minute, and on coming back to the foreground — a page left open
 * through midnight, or past the end of the work morning, must not go on
 * showing the day before.
 */
export function useSnapshot(gateway: DirectionGateway | undefined): SnapshotState {
  const [snapshot, setSnapshot] = useState<DirectionSnapshot | null>(null);
  const [failed, setFailed] = useState(false);

  // A write re-loads, and the announcement that write causes re-loads as well.
  // Rather than race them, a call made during a load asks that load to go
  // round once more, and everyone waiting gets the last answer.
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);

  const refresh = useCallback((): Promise<void> => {
    if (gateway === undefined) return Promise.resolve();
    if (running.current !== null) {
      again.current = true;
      return running.current;
    }
    const read = async () => {
      // A turn later, so that `running` is set before anything here can finish.
      await Promise.resolve();
      do {
        again.current = false;
        try {
          const next = await gateway.load();
          if (again.current) continue;
          // Drawn now rather than soon: whoever waited on this is about to ask
          // what the page looks like, and where the focus went.
          flushSync(() => {
            setSnapshot(next);
            setFailed(false);
          });
        } catch {
          if (!again.current) setFailed(true);
        }
      } while (again.current);
      running.current = null;
    };
    running.current = read();
    return running.current;
  }, [gateway]);

  const minute = useNowClock(null);
  useEffect(() => {
    void refresh();
  }, [refresh, minute]);

  useEffect(
    () =>
      gateway?.subscribe(() => {
        void refresh();
      }),
    [gateway, refresh]
  );

  return { snapshot, failed, refresh };
}

// ============================================================================
// Sharing it with the sections
// ============================================================================

export interface DirectionScreen {
  gateway: DirectionGateway;
  snapshot: DirectionSnapshot;
  refresh: () => Promise<void>;
}

export const DirectionContext = createContext<DirectionScreen | null>(null);

export function useDirection(): DirectionScreen {
  const screen = useContext(DirectionContext);
  if (screen === null) throw new Error('useDirection must be used inside the Direction screen');
  return screen;
}

// ============================================================================
// Writing
// ============================================================================

export interface Write {
  /** The last one was refused, and nothing was written. */
  failed: boolean;
  /**
   * Run one write. Resolves true once it is durable and the screen shows it.
   *
   * A second call while one is running does nothing, so a double tap is one
   * act. That guard is here rather than in a `disabled` attribute because a
   * control that disables itself drops the focus of whoever pressed it.
   */
  run: (write: () => Promise<unknown>) => Promise<boolean>;
}

/**
 * If the control that was pressed went away with the change it made — a row
 * removed, an undo spent — the focus goes to the heading of its section
 * instead of falling back to the top of the page.
 */
function focusKeeper(): () => void {
  const pressed = document.activeElement;
  const home = pressed?.closest('section')?.querySelector<HTMLElement>('[data-focus-home]');
  return () => {
    if (pressed?.isConnected || document.activeElement !== document.body) return;
    home?.focus({ preventScroll: true });
  };
}

export function useWrite(): Write {
  const { refresh } = useDirection();
  const [failed, setFailed] = useState(false);
  const running = useRef(false);

  const run = useCallback(
    async (write: () => Promise<unknown>): Promise<boolean> => {
      if (running.current) return false;
      running.current = true;
      const keepFocus = focusKeeper();
      setFailed(false);
      try {
        await write();
      } catch {
        // The reason is dropped rather than shown: a gateway may throw anything,
        // and nothing it throws has been written to be read.
        running.current = false;
        setFailed(true);
        return false;
      }
      await refresh();
      running.current = false;
      keepFocus();
      return true;
    },
    [refresh]
  );

  return { failed, run };
}

// ============================================================================
// Editors that open in place
// ============================================================================

export interface InlineEditor {
  open: boolean;
  show: () => void;
  hide: () => void;
  /** Goes on the control that opens it, which gets the focus back when it closes. */
  opener: React.RefCallback<HTMLButtonElement>;
}

export function useInlineEditor(): InlineEditor {
  const [open, setOpen] = useState(false);
  const control = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (wasOpen.current && !open) control.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  const opener = useCallback((node: HTMLButtonElement | null) => {
    control.current = node;
  }, []);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  return { open, show, hide, opener };
}
