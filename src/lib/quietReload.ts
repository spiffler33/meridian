/**
 * Reloading onto a new build without taking anything out of the owner's hands.
 *
 * A new service worker means the page should reload onto the build it serves
 * (main.tsx says why). A reload destroys whatever is not yet durable: a
 * sentence in a field, a recording in progress, and — the one that is easy to
 * miss — a write that has been started and has not landed. Tower's box disables
 * itself while it saves; disabling drops focus; and a reload on that
 * `focusout` arrived before the commit had reached the outbox. The sentence
 * was in no journal, no outbox and no field. It was simply gone.
 *
 * So "quiet" is four things, all of them, at the same instant:
 *
 *   1. a calm second since anybody last touched anything, so a tap's own
 *      consequences have had time to be queued;
 *   2. no write queued or running, in any queue (`queuedWork`);
 *   3. nothing in hand on the page: no field in use, none holding words, none
 *      disabled mid-save, no sheet, no dialog, no capture (`isBusy`);
 *   4. and after a wait for (2), a fresh calm second, because the end of one
 *      write is often the start of the next.
 *
 * A page that was busy is looked at again every few seconds, and at once (plus
 * the calm second) whenever anything happens on it.
 *
 * Hidden is not an exception. Putting the app away the moment after pressing
 * Enter is ordinary, and the write is no further along for the page being out
 * of sight.
 *
 * Everything the page knows is passed in, so this can be tested without one.
 */

export interface QuietReloadDeps {
  /** Do it. Called at most once. */
  reload: () => void;
  /** Is anything in the owner's hands on the page right now? */
  isBusy: () => boolean;
  /** How many writes are queued or running. */
  queuedWork: () => number;
  /** Resolves the next time that is zero. */
  whenQueuesIdle: () => Promise<void>;
  /** How long nothing must have happened. */
  calmMs?: number;
  /** How soon to look again at a page that was busy. */
  recheckMs?: number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface QuietReload {
  /** A new build is waiting: reload when it is quiet. */
  want: () => void;
  /**
   * Something happened — a key, a tap, a field left, a sheet closed, the app
   * put away. If a reload is wanted, the calm second starts again from now.
   */
  nudge: () => void;
  /** True once the reload has been asked for. */
  done: () => boolean;
}

export const CALM_MS = 1000;
export const RECHECK_MS = 5000;

export function createQuietReload(deps: QuietReloadDeps): QuietReload {
  const calmMs = deps.calmMs ?? CALM_MS;
  const recheckMs = deps.recheckMs ?? RECHECK_MS;
  const setTimer = deps.setTimer ?? ((run: () => void, ms: number) => globalThis.setTimeout(run, ms));
  const clearTimer = deps.clearTimer ?? ((handle: unknown) => globalThis.clearTimeout(handle as number));

  let wanted = false;
  let reloaded = false;
  let waitingOnWrites = false;
  let timer: unknown = null;

  const nudge = () => {
    if (!wanted || reloaded) return;
    if (timer !== null) clearTimer(timer);
    timer = setTimer(settle, calmMs);
  };

  function settle(): void {
    timer = null;
    if (!wanted || reloaded) return;

    if (deps.queuedWork() > 0) {
      // Wait for the writes, then take a fresh calm second rather than going
      // at once: what finished may have re-enabled a field, or queued more.
      if (!waitingOnWrites) {
        waitingOnWrites = true;
        const again = () => {
          waitingOnWrites = false;
          nudge();
        };
        deps.whenQueuesIdle().then(again, again);
      }
      return;
    }

    // Nothing is being written. Is anything being held? If so, ask again
    // shortly, as well as at the next nudge. Leaving a field, closing a sheet
    // and putting the app away are all nudges, but they are not the only way a
    // page stops being busy: a sheet closed in the same instant the app was put
    // away finishes leaving with nobody touching anything, and a box
    // re-enables itself when its save lands. Without this the update simply
    // waited for the next visit.
    if (deps.isBusy()) {
      timer = setTimer(settle, recheckMs);
      return;
    }

    reloaded = true;
    deps.reload();
  }

  return {
    want() {
      wanted = true;
      nudge();
    },
    nudge,
    done: () => reloaded,
  };
}

/** Input types that hold words or a value somebody typed. A tick, a file and a slider do not. */
const TYPED: readonly string[] = [
  'text',
  'search',
  'url',
  'tel',
  'email',
  'password',
  'number',
  'date',
  'time',
  'datetime-local',
  'month',
  'week',
];

/**
 * Is a field on the page holding something, or in the middle of saving it?
 *
 * A field with words in it is unsent words, focused or not. A DISABLED field is
 * the app's own sign that it is saving what was just in it — the case that
 * lost a sentence — so it counts even though it is empty and cannot be focused.
 */
export function fieldInHand(root: ParentNode): boolean {
  for (const field of Array.from(root.querySelectorAll('input, textarea'))) {
    if (field instanceof HTMLTextAreaElement) {
      if (field.disabled || field.value !== '') return true;
    } else if (field instanceof HTMLInputElement && TYPED.includes(field.type)) {
      if (field.disabled || field.value !== '') return true;
    }
  }
  for (const editable of Array.from(root.querySelectorAll('[contenteditable]'))) {
    if (editable.getAttribute('contenteditable') === 'false') continue;
    if ((editable.textContent ?? '').trim() !== '') return true;
  }
  return false;
}

/**
 * Is the owner in the middle of something on this page?
 *
 * `openLayers` is passed in rather than imported so this file stays free of
 * the history module, and so a test can say what is open.
 */
export function pageIsBusy(doc: Document, openLayers: () => readonly string[]): boolean {
  const active = doc.activeElement;
  if (
    active instanceof HTMLElement &&
    (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)
  ) {
    return true;
  }
  if (openLayers().some((id) => id === 'pulse' || id.startsWith('sheet:'))) return true;
  // The older modals are not layers, but they are just as much in hand.
  if (doc.querySelector('[role="dialog"]') !== null) return true;
  return fieldInHand(doc);
}
