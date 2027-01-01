/**
 * The readings on the Pulse page: one for each note saved there by hand since
 * the page was opened, and none for any other.
 *
 * A note gets here by being typed into the box or by being corrected, both of
 * which are the owner saving words, or by their own tap on a line that was never
 * read: one saved with no connection, say. Nothing else calls `read`: not opening the
 * page, not changing the day, not a note that arrives from another device. What
 * is kept here is what to show. What was recorded is on the record, whether or
 * not this page is still open when the answer comes.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { CapturedNote, NoteReader } from './contract';
import { createReadingActs } from './readingActs';
import type { ReadingActs } from './readingActs';
import { reduceReading } from './understood';
import type { Reading } from './understood';

export interface ReadingOf {
  reading: Reading;
  acts: ReadingActs;
}

export interface Readings {
  of: (noteId: string) => ReadingOf | null;
  /** Something is switched on that could read a line, as of when this page was opened. */
  on: boolean;
  /** The owner has just saved this note here. Has it read, if that is switched on. */
  read: (note: CapturedNote) => void;
}

export function useReadings(reader: NoteReader | undefined): Readings {
  const [shown, setShown] = useState<ReadonlyMap<string, ReadingOf>>(new Map());
  /** As of this instant, which a second tap has to find and a render may not have caught up with. */
  const latest = useRef<ReadonlyMap<string, ReadingOf>>(shown);
  const [on, setOn] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    void reader?.isOn().then(
      (answer) => {
        if (live.current) setOn(answer);
      },
      () => undefined
    );
    return () => {
      live.current = false;
    };
  }, [reader]);

  const read = useCallback(
    (note: CapturedNote) => {
      if (reader === undefined) return;
      const { id } = note;
      let reading: Reading | null = null;
      const acts = createReadingActs({
        notes: reader,
        now: () => ({ id, note, reading }),
        tell: (_, event) => {
          reading = reduceReading(reading, event);
          const next = new Map(latest.current);
          if (reading === null) next.delete(id);
          else next.set(id, { reading, acts });
          latest.current = next;
          if (live.current) setShown(next);
        },
      });
      void reader.isOn().then(
        (on) => {
          if (on) acts.begin(id, note);
        },
        () => undefined
      );
    },
    [reader]
  );

  return { of: (noteId) => shown.get(noteId) ?? null, on, read };
}
