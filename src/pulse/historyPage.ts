/**
 * Whether the Pulse page is what is on screen.
 *
 * The capture sheet can be opened over it, and there "Pulse history" is not
 * somewhere to go: it is what is already underneath. The page says it is here
 * and the sheet steps aside instead of asking to be taken where it is.
 */

import { useEffect, useSyncExternalStore } from 'react';

let pages = 0;
const listeners = new Set<() => void>();

function change(by: number): void {
  pages += by;
  for (const listener of Array.from(listeners)) listener();
}

/** For the Pulse page: it is here for as long as it is mounted. */
export function useIsHistoryPage(): void {
  useEffect(() => {
    change(1);
    return () => change(-1);
  }, []);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isShown = () => pages > 0;

/** For the sheet: true while the Pulse page is underneath it. */
export function useOverHistoryPage(): boolean {
  return useSyncExternalStore(subscribe, isShown, () => false);
}
