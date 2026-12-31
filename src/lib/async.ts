/**
 * The two ways this app keeps async work from overlapping.
 *
 * `queued` runs everything handed to it one at a time, in order. `singleFlight`
 * runs one thing at a time and hands every caller who arrives mid-run the same
 * promise. Both were written out in full in three or two places before this
 * module existed, with the same comments each time.
 *
 * Pure plumbing: no imports, no IndexedDB, no fetch.
 */

/**
 * A queue that runs work one call at a time, in call order.
 *
 * Each returned queue owns its own chain, so two of them never block each
 * other. The chain itself must never carry a rejection forward — one failed
 * turn would then fail every turn queued behind it — so the tail is always a
 * settled-to-undefined promise. The caller still sees its own result exactly
 * as it settled.
 */
export function queued(): <T>(work: () => Promise<T>) => Promise<T> {
  let chain: Promise<void> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const run = chain.then(work);
    inHand += 1;
    const settled = () => {
      inHand -= 1;
      if (inHand === 0) releaseIdleWaiters();
    };
    chain = run.then(settled, settled);
    return run;
  };
}

/**
 * How much queued work the whole app has in hand: every turn waiting or
 * running, across every queue made by `queued`.
 *
 * Every durable write in the app goes through one of those queues — a journal
 * commit, a device-only setting, a kept recording. So this is the one honest
 * answer to "is anything still being written?", and it is asked before the page
 * is ever reloaded underneath the owner (main.tsx). A write that has been
 * started and not yet landed is exactly what a reload would lose.
 */
let inHand = 0;
let idleWaiters: (() => void)[] = [];

function releaseIdleWaiters(): void {
  const waiting = idleWaiters;
  idleWaiters = [];
  for (const resolve of waiting) resolve();
}

/** Turns waiting or running, in every queue. Zero means nothing is being written. */
export function queuedWork(): number {
  return inHand;
}

/**
 * Resolves the next time every queue is empty — including work that was queued
 * while waiting. Immediately, when nothing is in hand.
 *
 * "Empty" is true only at the instant it resolves: ask `queuedWork()` again
 * before acting on it, in the same tick.
 */
export function whenQueuesIdle(): Promise<void> {
  if (inHand === 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    idleWaiters.push(resolve);
  });
}

/**
 * One run at a time: a call arriving while a run is in flight joins it rather
 * than starting a second one, and its arguments are ignored.
 *
 * That is the intended behaviour at both call sites — a sync whose only
 * argument is the token, where the token cannot have changed in the seconds a
 * run takes. The memo clears when the run settles, so the next call starts a
 * fresh one.
 */
export function singleFlight<A extends unknown[], T>(
  run: (...args: A) => Promise<T>
): (...args: A) => Promise<T> {
  let running: Promise<T> | null = null;
  return (...args: A): Promise<T> => {
    if (!running) {
      running = run(...args).finally(() => {
        running = null;
      });
    }
    return running;
  };
}
