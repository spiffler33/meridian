/**
 * One capture sheet's worth of work, outside React.
 *
 * The machine in `machine.ts` says what may happen; this makes it happen. It
 * lives outside the component because everything it waits for — the browser's
 * permission prompt, a recorder handing over its last piece, a write to
 * IndexedDB — outlives a render and may outlive the sheet, and because its
 * state has to change the instant a control is used: the second tap of a double
 * tap must find the save already under way, not the render that has yet to say
 * so.
 */

import { newId } from '../lib/entities';
import type { CapturedNote } from './contract';
import { canSave, INITIAL, reduce } from './machine';
import type { CaptureEvent, CaptureIdentity, CaptureState } from './machine';
import { saveNote } from './save';

export interface Capture {
  getState: () => CaptureState;
  subscribe: (listener: () => void) => () => void;
  /** The sheet has come up. */
  open: () => void;
  /** The sheet is going away, however that came about. Unfinished work is kept, never dropped. */
  close: () => void;
  type: (text: string) => void;
  /** Resolves with the note once it is durable, or null when nothing was saved. */
  save: () => Promise<CapturedNote | null>;
  discard: () => void;
}

/** A new capture's identity: the id its pulse will carry, and the instant it began. */
function begin(): CaptureIdentity {
  return { id: newId(), at: new Date().toISOString() };
}

export function createCapture(): Capture {
  let state: CaptureState = INITIAL;
  const listeners = new Set<() => void>();

  function send(event: CaptureEvent): void {
    const next = reduce(state, event);
    if (next === state) return;
    state = next;
    for (const listener of Array.from(listeners)) listener();
  }

  async function save(): Promise<CapturedNote | null> {
    if (!canSave(state) || state.capture === null) return null;
    const { id, at } = state.capture;
    const text = state.text;
    send({ type: 'save' });
    try {
      const note = await saveNote({ id, at, text });
      send({ type: 'saved', id, note });
      return note;
    } catch (error) {
      // Nothing was written. The words are still in the field, under the same
      // id, so the next attempt is the same note and not a second one.
      if (import.meta.env.DEV) console.error('Failed to save a captured note:', error);
      send({ type: 'saveFailed', id });
      return null;
    }
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open: () => send({ type: 'opened' }),
    close: () => undefined,
    type: (text) => send({ type: 'type', text, capture: state.capture ?? begin() }),
    save,
    discard: () => send({ type: 'discard' }),
  };
}
