/**
 * The one way captured words become a pulse, whichever surface they came from.
 *
 * It is the existing path and nothing beside it: `createPulse`, then the same
 * fire-and-forget coding the typed box has always triggered, then the debounced
 * push. What it adds is the order in which failure is allowed to matter —
 * everything up to the durable write can fail and says so, nothing after it can
 * make a saved note look lost.
 */

import { scheduleFlush } from '../lib/sync';
import { codeCapturedPulse, correctPulse, createPulse } from '../services/data';
import { announceCaptureChanged } from './changes';
import type { CapturedNote } from './contract';

/** A note about to be written, under the id and instant it was begun with. */
export interface NoteToSave {
  id: string;
  /** ISO instant the owner began. */
  at: string;
  text: string;
}

const inFlight = new Map<string, Promise<CapturedNote>>();

/**
 * Write one note. Resolves once it is durable on this device; rejects when it
 * is not, and then nothing was written and the caller still has the words.
 *
 * Safe to call twice for one capture. While the first call is out a second
 * joins it, and after it a repeat finds the pulse already there. Either way
 * there is one pulse and one call to the coder.
 */
export function saveNote(note: NoteToSave): Promise<CapturedNote> {
  const running = inFlight.get(note.id);
  if (running !== undefined) return running;

  const attempt = write(note).finally(() => {
    inFlight.delete(note.id);
  });
  inFlight.set(note.id, attempt);
  return attempt;
}

async function write({ id, at, text }: NoteToSave): Promise<CapturedNote> {
  const row = await createPulse(text, { id, at });
  // An earlier attempt can have landed and still been reported as lost, and the
  // owner may have changed the words before trying again. The words they pressed
  // save on are the ones that stand, and the first ones give way to them.
  const saved = row.text === text.trim() ? row : await correctPulse(row.id, text);

  afterSaving(saved.id);
  return { id: saved.id, at: saved.at, text: saved.text };
}

/** Everything that follows from a note that is already safe. None of it can undo that. */
function afterSaving(id: string): void {
  try {
    scheduleFlush();
  } catch {
    // The outbox has it. The next foreground pushes it.
  }
  announceCaptureChanged();
  // Fired, never awaited: a confirmed note does not wait for its coding, and a
  // coding that fails leaves the words exactly as they are. One call, for this
  // line — the backlog belongs to the sweep in `usePulses`.
  void codeCapturedPulse(id).then(announceCaptureChanged, () => undefined);
}
