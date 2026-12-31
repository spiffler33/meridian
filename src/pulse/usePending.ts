/**
 * What is waiting on this device, kept current for whoever is showing it.
 *
 * It looks on mount, whenever capture says something changed, and when the app
 * comes back to the screen — a recording left on by another tab has ended by
 * then. Looking also clears up after notes that were saved and never tidied
 * away (`reconcile`), which is why opening the Pulse page is enough to recover.
 */

import { useEffect, useState } from 'react';

import { onCaptureChanged } from './changes';
import { reconcile } from './pending';
import type { PendingCapture } from './pending';

/** Records this app wrote, in an order it chose: the same list serialises the same. */
function same(a: readonly PendingCapture[], b: readonly PendingCapture[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export interface Pending {
  waiting: readonly PendingCapture[];
  /** The last look got no answer, so `waiting` is only what was known before it. */
  unread: boolean;
}

export function usePending(): Pending {
  const [waiting, setWaiting] = useState<readonly PendingCapture[]>([]);
  const [unread, setUnread] = useState(false);

  useEffect(() => {
    // The latest look is the answer, whatever order they finish in.
    let latest = 0;
    let live = true;
    const look = () => {
      latest += 1;
      const mine = latest;
      reconcile().then(
        (found) => {
          // Most looks find nothing new, and a list that is only a new array
          // would still have everything downstream believe it had changed.
          if (!live || mine !== latest) return;
          setWaiting((shown) => (same(shown, found) ? shown : found));
          setUnread(false);
        },
        (error: unknown) => {
          // What is on screen stays. An empty list would say they were gone.
          if (live && mine === latest) setUnread(true);
          if (import.meta.env.DEV) console.error('Failed to read what is waiting:', error);
        }
      );
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') look();
    };

    look();
    const unsubscribe = onCaptureChanged(look);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return { waiting, unread };
}
