/**
 * One day's note, from the journal and back to it.
 *
 * A note is one field, and the last write to a field wins. So an editor that
 * does not know what a day already says will replace it, and the words that go
 * are ones nobody was shown. That has happened here three ways. Only the last
 * two weeks used to be read, so an older day opened blank over the note it had,
 * and one letter typed there took its place. One field served every day, so
 * stepping from one to the next wrote the first day's note onto the second. And
 * the field was drawn before the store had answered, so a day opened from its
 * address saved the blank it had started with over the note that then arrived.
 *
 * Three rules, and they are the whole of this file:
 *
 *   1. a day is read before anything can be written to it. Until then it is not
 *      an empty day, it is one that has not been read;
 *   2. what is written replaces the words that were on the screen and no others.
 *      If the journal holds something else by then, nothing is written and both
 *      are kept (`keepBoth`);
 *   3. what has been typed is not let go of. It is saved after a pause, when the
 *      field is left, when the page goes and when the app is put away, and a
 *      write that fails leaves it where it is and says so.
 *
 * Any page with a day on it that can be written to uses this, and not the
 * provider's copy of the days.
 */

import { hydrate, readMergedDailyEntries, subscribeSession } from '../lib/entities';
import { scheduleFlush } from '../lib/sync';
import { upsertDailyEntry } from './data';

/** How long the typing has to have stopped. */
const PAUSE_MS = 500;

// ============================================================================
// The journal's end
// ============================================================================

/** What the journal holds for the day. Nothing recorded is no words. */
function held(date: string): string {
  return readMergedDailyEntries().find((entry) => entry.date === date)?.reflection ?? '';
}

export async function readDayNote(date: string): Promise<string> {
  await hydrate();
  return held(date);
}

/**
 * Put `text` in the place of `over`, and answer with what the day says now.
 *
 * That is `text` when it was written. It is something else when `over` is no
 * longer what was there, and then nothing has been written: the answer is what
 * the caller had not seen. Rejects when the store could not take it.
 */
export async function replaceDayNote(date: string, over: string, text: string): Promise<string> {
  await hydrate();
  const now = held(date);
  if (now !== over) return now;
  await upsertDailyEntry(date, { reflection: text });
  scheduleFlush();
  return text;
}

/**
 * One note out of two: what arrived from another device while this one was being
 * written, and what was being written over `over`, which both began from.
 *
 * Words that were added go under what arrived. Where the owner was changing the
 * note rather than adding to it, both are kept whole: a line said twice can be
 * taken out by the person who wrote it, and a line that is gone cannot be put
 * back.
 */
export function keepBoth(arrived: string, draft: string, over: string): string {
  if (arrived === '') return draft;
  const added = (draft.startsWith(over) ? draft.slice(over.length) : draft).trim();
  if (added === '') return arrived;
  return arrived.endsWith('\n') ? arrived + added : `${arrived}\n${added}`;
}

// ============================================================================
// The editor's end
// ============================================================================

export interface DayNoteState {
  /** What the journal holds. Null until it has answered, and there is no field to type in until then. */
  recorded: string | null;
  /** What is in the field and not in the journal yet. Null when there is nothing of the kind. */
  draft: string | null;
  /** `unread`: the day could not be read. `unsaved`: the draft could not be stored, and is still here. */
  problem: 'unread' | 'unsaved' | null;
}

export interface DayNote {
  getState: () => DayNoteState;
  /** The day is read for the first listener, and what is unsaved is saved when the last one goes. */
  subscribe: (listener: () => void) => () => void;
  write: (text: string) => void;
  /** Save now, not after a pause. */
  settle: () => void;
  /** Whatever failed, once more. */
  retry: () => void;
}

/**
 * The note of one day, open to be written. Outside React, because the last save
 * is made by a field that has already gone.
 */
export function openDayNote(date: string): DayNote {
  let state: DayNoteState = { recorded: null, draft: null, problem: null };
  const listeners = new Set<() => void>();
  let pause: ReturnType<typeof setTimeout> | undefined;
  let saving = false;
  let stop: (() => void) | null = null;

  const set = (next: Partial<DayNoteState>) => {
    state = { ...state, ...next };
    for (const tell of [...listeners]) tell();
  };

  async function read(): Promise<void> {
    try {
      const recorded = await readDayNote(date);
      // Not pulled out from under somebody writing. What arrived in the meantime
      // is met when their words are saved.
      if (state.draft === null) set({ recorded, problem: null });
    } catch {
      // A day that has been read stays on the screen: a save asks again anyway.
      if (state.recorded === null) set({ problem: 'unread' });
    }
  }

  async function save(): Promise<void> {
    clearTimeout(pause);
    const { recorded, draft } = state;
    // One at a time. The one that is out looks for more when it lands.
    if (saving || recorded === null || draft === null) return;
    saving = true;
    try {
      const now = await replaceDayNote(date, recorded, draft);
      // The field may have gone on being typed in while this was on its way.
      const typed = state.draft ?? draft;
      const text = now === draft ? typed : keepBoth(now, typed, recorded);
      set({ recorded: now, draft: text === now ? null : text, problem: null });
    } catch {
      set({ problem: 'unsaved' });
    } finally {
      saving = false;
    }
    if (state.problem === null) later();
  }

  /** After a pause while there is a field, and at once when it has gone. */
  function later(): void {
    clearTimeout(pause);
    if (state.draft === null) return;
    if (listeners.size === 0) void save();
    else pause = setTimeout(() => void save(), PAUSE_MS);
  }

  function attend(): () => void {
    void read();
    const putAway = () => {
      if (document.visibilityState === 'hidden') void save();
    };
    const gone = () => void save();
    document.addEventListener('visibilitychange', putAway);
    window.addEventListener('pagehide', gone);
    const unsubscribe = subscribeSession(() => void read());
    return () => {
      document.removeEventListener('visibilitychange', putAway);
      window.removeEventListener('pagehide', gone);
      unsubscribe();
      void save();
    };
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      stop ??= attend();
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stop?.();
        stop = null;
      };
    },
    write(text) {
      if (state.recorded === null) return;
      // Back to what it was is nothing to save, unless something else is on its
      // way to the journal at this moment.
      set({ draft: text === state.recorded && !saving ? null : text });
      later();
    },
    settle: () => void save(),
    retry: () => void (state.problem === 'unread' ? read() : save()),
  };
}
