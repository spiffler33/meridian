/**
 * The reload that waits.
 *
 * The defect these exist for: a sentence sent from Tower while an update was
 * waiting vanished — the box disabled itself to save, lost focus, and the page
 * reloaded on that `focusout` before the commit reached the outbox. Each test
 * that says "Q15" fails against a reload that only asked "is a field focused?".
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queued, queuedWork, whenQueuesIdle } from './async';
import { CALM_MS, RECHECK_MS, createQuietReload, fieldInHand, pageIsBusy } from './quietReload';

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Let promise callbacks run without moving the clock. */
async function microtasks(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('every queue, counted', () => {
  it('counts a turn from the moment it is queued until it has settled, across queues', async () => {
    const first = queued();
    const second = queued();
    const gate = deferred();
    expect(queuedWork()).toBe(0);

    const a = first(() => gate.promise);
    const b = first(async () => 'b');
    const c = second(async () => 'c');
    // Queued is in hand, whether or not it has started.
    expect(queuedWork()).toBe(3);

    await c;
    await microtasks();
    expect(queuedWork()).toBe(2);

    gate.resolve();
    await Promise.all([a, b]);
    await microtasks();
    expect(queuedWork()).toBe(0);
  });

  it('counts a failed turn as finished, and still tells its caller it failed', async () => {
    const queue = queued();
    await expect(queue(() => Promise.reject(new Error('disk full')))).rejects.toThrow('disk full');
    await microtasks();
    expect(queuedWork()).toBe(0);
  });

  it('says idle only when work queued during the wait has finished too', async () => {
    const queue = queued();
    const one = deferred();
    const two = deferred();
    let idle = false;

    void queue(() => one.promise);
    void whenQueuesIdle().then(() => {
      idle = true;
    });
    // More arrives while somebody is waiting for idle.
    void queue(() => two.promise);

    one.resolve();
    await microtasks();
    expect(idle).toBe(false);

    two.resolve();
    await microtasks();
    expect(idle).toBe(true);
    expect(queuedWork()).toBe(0);
  });

  it('is idle at once when nothing is in hand', async () => {
    let idle = false;
    void whenQueuesIdle().then(() => {
      idle = true;
    });
    await microtasks();
    expect(idle).toBe(true);
  });
});

function harness(options: { busy?: () => boolean } = {}) {
  const reload = vi.fn();
  let busy = false;
  const quiet = createQuietReload({
    reload,
    isBusy: options.busy ?? (() => busy),
    queuedWork,
    whenQueuesIdle,
  });
  return {
    reload,
    quiet,
    setBusy(value: boolean) {
      busy = value;
    },
  };
}

describe('reloading when it is quiet', () => {
  it('does nothing at all until a new build is waiting', async () => {
    const { reload, quiet } = harness();
    quiet.nudge();
    await vi.advanceTimersByTimeAsync(CALM_MS * 5);
    expect(reload).not.toHaveBeenCalled();
  });

  it('waits a calm second on a quiet page, then reloads once', async () => {
    const { reload, quiet } = harness();
    quiet.want();
    await vi.advanceTimersByTimeAsync(CALM_MS - 1);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(reload).toHaveBeenCalledTimes(1);

    // Never twice in one load, whatever happens next.
    quiet.want();
    quiet.nudge();
    await vi.advanceTimersByTimeAsync(CALM_MS * 3);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(quiet.done()).toBe(true);
  });

  it('starts the calm second again at every touch', async () => {
    const { reload, quiet } = harness();
    quiet.want();
    for (let i = 0; i < 6; i += 1) {
      await vi.advanceTimersByTimeAsync(CALM_MS - 100);
      quiet.nudge();
    }
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(CALM_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('holds while something is in hand, and goes a calm second after it is put down', async () => {
    const { reload, quiet, setBusy } = harness();
    setBusy(true);
    quiet.want();
    await vi.advanceTimersByTimeAsync(CALM_MS * 10);
    expect(reload).not.toHaveBeenCalled();

    setBusy(false);
    // Putting it down is itself an event: a field left, a sheet closed.
    quiet.nudge();
    await vi.advanceTimersByTimeAsync(CALM_MS - 1);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('looks again by itself at a page that stopped being busy with nobody touching it', async () => {
    // A sheet closed in the same instant the app was put away: the one check
    // found it still leaving, and nothing happened afterwards to ask again.
    const { reload, quiet, setBusy } = harness();
    setBusy(true);
    quiet.want();
    await vi.advanceTimersByTimeAsync(CALM_MS);
    expect(reload).not.toHaveBeenCalled();

    setBusy(false);
    await vi.advanceTimersByTimeAsync(RECHECK_MS - 1);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps holding, however long, while it stays in hand', async () => {
    const { reload, quiet, setBusy } = harness();
    setBusy(true);
    quiet.want();
    await vi.advanceTimersByTimeAsync(RECHECK_MS * 40);
    expect(reload).not.toHaveBeenCalled();
  });

  it('Q15: does not reload while a write is queued, however quiet the page looks', async () => {
    const commit = queued();
    const landed = deferred();
    const { reload, quiet } = harness();

    quiet.want();
    // Enter: the write is queued, the box disables itself and loses focus.
    void commit(() => landed.promise);
    quiet.nudge();

    // The store is slow. Far longer than a calm second passes.
    await vi.advanceTimersByTimeAsync(CALM_MS * 30);
    expect(reload).not.toHaveBeenCalled();

    // It lands. Not at once even then: a fresh calm second first.
    landed.resolve();
    await microtasks();
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(CALM_MS - 1);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('Q15: a write that finishes by queueing another is waited for too', async () => {
    const commit = queued();
    const first = deferred();
    const second = deferred();
    const { reload, quiet } = harness();

    quiet.want();
    void commit(() => first.promise).then(() => commit(() => second.promise));
    await vi.advanceTimersByTimeAsync(CALM_MS * 2);

    first.resolve();
    await microtasks();
    await vi.advanceTimersByTimeAsync(CALM_MS * 5);
    expect(reload).not.toHaveBeenCalled();

    second.resolve();
    await microtasks();
    await vi.advanceTimersByTimeAsync(CALM_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('Q15: a failed write does not hold the update for ever, and does not reload mid-failure either', async () => {
    const commit = queued();
    const failing = deferred();
    const { reload, quiet } = harness();

    quiet.want();
    commit(() => failing.promise).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(CALM_MS * 3);
    expect(reload).not.toHaveBeenCalled();

    failing.reject(new Error('quota'));
    await microtasks();
    await vi.advanceTimersByTimeAsync(CALM_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('still asks the page after the writes land: a field put back in use holds it', async () => {
    const commit = queued();
    const landed = deferred();
    const { reload, quiet, setBusy } = harness();

    quiet.want();
    void commit(() => landed.promise);
    await vi.advanceTimersByTimeAsync(CALM_MS);

    // The save finishes and the owner is straight back in the box.
    landed.resolve();
    setBusy(true);
    await microtasks();
    await vi.advanceTimersByTimeAsync(CALM_MS * 5);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('what counts as in hand on the page', () => {
  it('Q15: a field disabled while it saves counts, though it is empty and cannot be focused', () => {
    document.body.innerHTML = '<input type="text" placeholder="what needs doing?" value="" disabled />';
    expect(document.activeElement).toBe(document.body);
    expect(fieldInHand(document)).toBe(true);
    expect(pageIsBusy(document, () => [])).toBe(true);
  });

  it('words left in a field count, focused or not', () => {
    document.body.innerHTML = '<textarea></textarea><input type="text" />';
    expect(fieldInHand(document)).toBe(false);
    (document.querySelector('textarea') as HTMLTextAreaElement).value = 'half a thought';
    expect(fieldInHand(document)).toBe(true);
  });

  it('a tick, a radio, a slider and a file picker hold no words', () => {
    document.body.innerHTML =
      '<input type="checkbox" checked /><input type="radio" checked /><input type="range" value="4" /><input type="file" /><input type="hidden" value="x" />';
    expect(fieldInHand(document)).toBe(false);
    expect(pageIsBusy(document, () => [])).toBe(false);
  });

  it('a focused field counts even when empty', () => {
    document.body.innerHTML = '<input type="text" />';
    (document.querySelector('input') as HTMLInputElement).focus();
    expect(pageIsBusy(document, () => [])).toBe(true);
  });

  it('capture, a sheet and an older modal count; the journal being open does not', () => {
    expect(pageIsBusy(document, () => ['journal'])).toBe(false);
    expect(pageIsBusy(document, () => ['journal', 'pulse'])).toBe(true);
    expect(pageIsBusy(document, () => ['sheet:light:build'])).toBe(true);
    document.body.innerHTML = '<div role="dialog"></div>';
    expect(pageIsBusy(document, () => [])).toBe(true);
  });

  it('an empty, quiet page is not busy', () => {
    document.body.innerHTML = '<main><button>Expand</button><input type="text" /></main>';
    expect(pageIsBusy(document, () => [])).toBe(false);
  });
});
