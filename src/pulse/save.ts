/**
 * The one way captured words become a pulse, whichever surface they came from.
 *
 * First persist the note, then schedule sync. The caller can now ask the
 * selected provider for a reading. Network failures cannot undo the save.
 */

import { scheduleFlush } from '../lib/sync';
import { correctPulse, createPulse } from '../services/data';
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
 * there is one pulse. Its caller handles any reading after save.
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

  afterSaving();
  return { id: saved.id, at: saved.at, text: saved.text };
}

/** Everything that follows from a note that is already safe. None of it can undo that. */
function afterSaving(): void {
  try {
    scheduleFlush();
  } catch {
    // The outbox has it. The next foreground pushes it.
  }
  announceCaptureChanged();
}
