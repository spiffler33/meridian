/**
 * What becomes of a saved note once it has been sent to be read, as a machine.
 *
 *            reading                understood
 *   (null) ─────────▶ out ───────────────────────▶ back
 *                     ▲ │ unread
 *             reading │ ▼
 *                     unread
 *
 * It begins where the capture machine ends. The note is saved, the sheet says
 * so, and all of this is beside that: nothing here can make a saved note look
 * unsaved, and a sheet with nothing switched on never leaves `null`.
 *
 * `back` holds one `Line` for everything the owner can act on, and a line has
 * its own small life. It is offered or it stands, it can be busy, and a tap on
 * a busy one does nothing. The state changes the instant a control is used and
 * not when a render gets round to it, which is what makes the second tap of a
 * double tap find the first one's work already under way.
 *
 * Pure: no clock, no storage, no React, and no words. Those are in
 * `receiptCopy.ts`.
 */

import type { Effects, HabitEffect } from '../interpret/effects';
import type { Mark, Understood, Unread } from './contract';

/**
 *  - `offered`  one tap would do it
 *  - `done`     it is recorded, or carried out
 *  - `declined` the owner said no, and is not asked again
 */
export type Standing = 'offered' | 'done' | 'declined';

export type Line = {
  standing: Standing;
  /** Something is being written for it. */
  busy: boolean;
  /** The last thing asked of it did not happen. */
  failed: boolean;
  /** For a recorded habit, how the day stands. */
  mark: Mark | null;
  /** Which of several it was: a habit for a question, an open commitment for a proposal. */
  chose: string | null;
  /** Whether what was done can be taken back. */
  undoable: boolean;
};

export type Reading =
  | { phase: 'out' }
  | { phase: 'unread'; why: Unread }
  | { phase: 'back'; came: Understood; lines: Readonly<Record<string, Line>> };

/** The one question's line. There is never a second. */
export const QUESTION = 'question';

export type LineChange = Partial<Pick<Line, 'mark' | 'chose' | 'undoable'>> & { standing: Standing };

export type ReadingEvent =
  /** It has been sent. Also how trying again begins. */
  | { type: 'reading' }
  | { type: 'understood'; came: Understood }
  | { type: 'unread'; why: Unread }
  /** A control on one line was used. */
  | { type: 'acting'; line: string }
  | { type: 'acted'; line: string; change: LineChange }
  /** It was not done, and nothing was changed. */
  | { type: 'notActed'; line: string };

const OFFERED: Line = { standing: 'offered', busy: false, failed: false, mark: null, chose: null, undoable: false };

/** Every line there is to act on, as it stands the moment the answer arrives. */
function linesFor({ effects, stored, marks }: Understood): Record<string, Line> {
  const lines = new Map<string, Line>();
  for (const { id } of effects.recorded) {
    // What this device would not store is one tap away, like anything offered.
    lines.set(id, stored ? { ...OFFERED, standing: 'done', mark: marks[id] ?? 'noted', undoable: true } : OFFERED);
  }
  for (const { id } of effects.offered) lines.set(id, OFFERED);
  if (effects.question !== null) lines.set(QUESTION, OFFERED);
  for (const { id } of effects.proposals) lines.set(id, OFFERED);
  return Object.fromEntries(lines);
}

export function reduceReading(state: Reading | null, event: ReadingEvent): Reading | null {
  switch (event.type) {
    case 'reading':
      // From nothing, or from a failure. An answer that has come is the answer.
      return state === null || state.phase === 'unread' ? { phase: 'out' } : state;

    case 'understood':
      if (state?.phase !== 'out') return state;
      return { phase: 'back', came: event.came, lines: linesFor(event.came) };

    case 'unread':
      if (state?.phase !== 'out') return state;
      // Switched off since the sheet came up. There is nothing to report about
      // something the owner chose not to have.
      return event.why === 'off' ? null : { phase: 'unread', why: event.why };

    case 'acting':
      return change(state, event.line, (line) => (line.busy ? line : { ...line, busy: true, failed: false }));

    case 'acted':
      return change(state, event.line, (line) => (line.busy ? { ...OFFERED, ...event.change } : line));

    case 'notActed':
      return change(state, event.line, (line) => (line.busy ? { ...line, busy: false, failed: true } : line));
  }
}

function change(state: Reading | null, id: string, next: (line: Line) => Line): Reading | null {
  const line = lineOf(state, id);
  if (state?.phase !== 'back' || line === null) return state;
  const changed = next(line);
  return changed === line ? state : { ...state, lines: { ...state.lines, [id]: changed } };
}

/** One line as it stands, or null when there is no such line. An own key only: an id is data. */
export function lineOf(state: Reading | null, id: string): Line | null {
  return state?.phase === 'back' && Object.hasOwn(state.lines, id) ? state.lines[id] : null;
}

/** The habit lines, recorded first, each in the order it was said. */
export function habitLines({ recorded, offered }: Effects): HabitEffect[] {
  return [...recorded, ...offered];
}

/** Whether what the app suggests without reading the note should be on screen at once, rather than one tap away. */
export function showsByHand(state: Reading | null): boolean {
  return state === null || state.phase === 'unread';
}
