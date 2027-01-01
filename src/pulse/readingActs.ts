/**
 * Having a saved note read, and what can then be done about what it said.
 *
 * Outside React, like the sheet's controller, and used by both places a note is
 * saved by hand: the capture sheet, and the Pulse page, where one is typed or
 * corrected. `understood.ts` says what may follow what, and the `NoteReader`
 * does it. This sees to it that each control does one thing once.
 */

import type { CapturedNote, NoteReader, Undo } from './contract';
import { MISSED } from './receiptCopy';
import { habitLines, lineOf, QUESTION } from './understood';
import type { LineChange, Reading, ReadingEvent } from './understood';

/** What can be done once a saved note has been read. Each does nothing when there is no such line, or while that line is busy. */
export interface ReadingActs {
  /** Ask again about a note that came back unread. The owner's tap, and one request. */
  readAgain: () => void;
  /** Record what one line offers, or take back what it recorded. */
  toggle: (line: string) => void;
  /** Answer the one question: with one of its answers, or with null to leave things as they are. */
  answer: (choice: string | null) => void;
  /** Carry out one proposal. `ref` is which open commitment it is about, where there is a choice. */
  accept: (line: string, ref: string | null) => void;
  /** Take back an answer, or a proposal that was carried out. */
  undo: (line: string) => void;
}

interface Around {
  /** Reads a saved note, where the owner has switched that on. */
  notes: NoteReader | undefined;
  /** The note on screen and how its reading stands at this instant, which may be ahead of the last render. */
  now: () => { id: string; note: CapturedNote; reading: Reading | null } | null;
  /** Something happened to the reading of that note. */
  tell: (id: string, event: ReadingEvent) => void;
}

export function createReadingActs({ notes, now, tell }: Around): ReadingActs & {
  /** Have a note that has just been saved read. Whoever calls this has already said that it is out. */
  read: (id: string, note: CapturedNote) => Promise<void>;
  /** Say that it is out, and have it read. */
  begin: (id: string, note: CapturedNote) => void;
  /** Another note is on screen. What could be undone was the last one's. */
  forget: () => void;
} {
  /** The way back from whatever a line has carried out. */
  const undos = new Map<string, Undo>();
  const current = () => now()?.reading ?? null;

  /**
   * Have the note that has just been saved read, once.
   *
   * It is the owner's save that leads here, or their own "try again", and nothing
   * else does. The sheet may be closed long before the answer comes: what is
   * clear in it is recorded all the same, because that is what was switched on,
   * and it is then on the habit's own sheet with a way to correct it.
   */
  async function read(id: string, note: CapturedNote): Promise<void> {
    if (notes === undefined) return;
    try {
      const came = await notes.read(note);
      tell(id, came.read ? { type: 'understood', came } : { type: 'unread', why: came.why });
    } catch (error) {
      // A reader is asked never to reject. One that does has still not read it.
      if (import.meta.env.DEV) console.error('Failed to have a note read:', error);
      tell(id, { type: 'unread', why: 'failed' });
    }
  }

  /** One control on one line. The line is busy from the tap, and ends where the work left it. */
  async function act(line: string, work: (reader: NoteReader, note: CapturedNote) => Promise<LineChange>): Promise<void> {
    const here = now();
    const standing = lineOf(here?.reading ?? null, line);
    if (notes === undefined || here === null || standing === null || standing.busy) return;
    const { id, note } = here;
    tell(id, { type: 'acting', line });
    try {
      const change = await work(notes, note);
      tell(id, { type: 'acted', line, change });
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to act on what a note said:', error);
      tell(id, { type: 'notActed', line });
    }
  }

  /** What was understood, while it is on the sheet. */
  const understood = () => {
    const reading = current();
    return reading?.phase === 'back' ? reading.came.effects : null;
  };

  function toggle(line: string): void {
    const effects = understood();
    const effect = effects === null ? undefined : habitLines(effects).find((one) => one.id === line);
    if (effect === undefined) return;
    void act(line, async (reader, note) => {
      if (lineOf(current(), line)?.standing === 'done') {
        await reader.drop(note, effect);
        return { standing: 'offered' };
      }
      return { standing: 'done', mark: await reader.keep(note, effect), undoable: true };
    });
  }

  function answer(choice: string | null): void {
    const question = understood()?.question ?? null;
    if (question === null) return;
    if (choice === null) {
      void act(QUESTION, async () => ({ standing: 'declined' }));
      return;
    }
    if (question.kind === 'contradiction') {
      if (choice !== MISSED) return;
      void act(QUESTION, async (reader, note) => {
        const undo = await reader.overrule(note, question);
        if (undo !== null) undos.set(QUESTION, undo);
        const clear = question.claims.every((claim) => claim.counted === 'ceiling');
        return { standing: 'done', mark: clear ? 'check' : 'miss', chose: choice, undoable: undo !== null };
      });
      return;
    }
    const picked = question.choices.find((one) => one.id === choice);
    if (picked === undefined) return;
    void act(QUESTION, async (reader, note) => {
      const mark = await reader.keep(note, picked);
      undos.set(QUESTION, () => reader.drop(note, picked));
      return { standing: 'done', mark, chose: choice, undoable: true };
    });
  }

  function accept(line: string, ref: string | null): void {
    const proposal = understood()?.proposals.find((one) => one.id === line);
    if (proposal === undefined || lineOf(current(), line)?.standing === 'done') return;
    void act(line, async (reader, note) => {
      undos.set(line, await reader.carryOut(note, proposal, ref));
      return { standing: 'done', chose: ref, undoable: true };
    });
  }

  function undo(line: string): void {
    const back = undos.get(line);
    if (back === undefined || lineOf(current(), line)?.undoable !== true) return;
    void act(line, async () => {
      await back();
      undos.delete(line);
      return { standing: 'offered' };
    });
  }

  function begin(id: string, note: CapturedNote): void {
    tell(id, { type: 'reading' });
    void read(id, note);
  }

  function readAgain(): void {
    const here = now();
    if (here?.reading?.phase === 'unread') begin(here.id, here.note);
  }

  return { read, begin, readAgain, toggle, answer, accept, undo, forget: () => undos.clear() };
}
