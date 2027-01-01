/**
 * The boundary between a saved note and whatever can read it.
 *
 * Everything that could turn a note into facts goes through `Interpreter`, the
 * way everything that could turn a recording into words goes through
 * `TranscriptionProvider`. One is chosen at a time. The one a new device starts
 * with reads nothing and sends nothing.
 *
 * ── What may call `read` ───────────────────────────────────────────────────
 *
 * Every call sends the owner's words off the device and may be charged for. So
 * who calls it is not left to whoever finds the method. There is one caller,
 * `services/interpretation.ts`, and it asks only for a note the owner has just
 * saved here with their own hand, once for those words, or again for their own
 * tap after it failed. Never on a timer, on opening the app, on a sync, for
 * anything already in the history, or for a note made on another device.
 *
 * A provider makes one request for one call. It never tries again by itself:
 * trying again is the owner's decision, because it is the owner's money.
 *
 * Types only.
 */

import type { InterpretationRequest } from './contract';

/** Whether a provider can be used at this moment. Asked at use time, never at startup. */
export type Availability = { available: true } | { available: false; why: string };

/**
 * Why a provider has no answer.
 *
 *  - `offline`   it could not be sent
 *  - `key`       there is no key, or it was refused
 *  - `credit`    the account behind the key has nothing left to spend
 *  - `busy`      requests are being turned away for now
 *  - `failed`    it was sent and nothing usable came back
 *  - `abandoned` the caller gave up on it
 */
export type NoAnswer = 'offline' | 'key' | 'credit' | 'busy' | 'failed' | 'abandoned';

/** What came of asking. `reply` is exactly what arrived: nothing in it has been checked. */
export type Answer = { answered: true; reply: unknown } | { answered: false; why: NoAnswer };

/**
 * What a look at a provider found, without a note and without a charge.
 *
 *  - `ok`          it is there, and would take a note
 *  - `refused`     the key is not one it knows
 *  - `closed`      it is there, and has not been switched on
 *  - `absent`      what was asked for is not there
 *  - `unconfirmed` could not be told just now
 */
export type Checked = 'ok' | 'refused' | 'closed' | 'absent' | 'unconfirmed';

export interface Interpreter {
  id: string;
  /** Names who read a note, on its receipt: "Read by <label>". */
  label: string;
  /** Where the words go, in words the owner can act on. Shown before it can be switched on. */
  privacy: string;
  /** Who is charged and for what, in the provider's own terms. No price: none has been measured. */
  cost: string;
  availability: () => Promise<Availability>;
  /** Look whether it would work, at no charge. Never rejects. Absent where there is nothing to look at. */
  check?: () => Promise<Checked>;
  /** Read one note. Never rejects. Absent on a provider that reads nothing. */
  read?: (request: InterpretationRequest, signal: AbortSignal) => Promise<Answer>;
}

/** One that can really be asked. */
export type NoteReading = Interpreter & { read: NonNullable<Interpreter['read']> };

export function readsNotes(interpreter: Interpreter): interpreter is NoteReading {
  return interpreter.read !== undefined;
}
