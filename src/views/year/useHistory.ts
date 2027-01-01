/**
 * Everything the year and a day of it are drawn from, read together.
 *
 * Habits answer from the engine's own reader and the rest of a day from the book
 * of days; neither goes through the provider, whose days are for the pages that
 * are not this one. Read again whenever the journal or the profile changes.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import type { Profile } from '../../direction/types';
import { readMergedYearThemes, subscribeSession } from '../../lib/entities';
import { readDayBook } from '../../services/dayBook';
import type { DayBook } from '../../services/dayBook';
import { getProfile, subscribeDeviceTier } from '../../services/direction';
import { liveHabits } from '../../services/habits';
import type { LiveHabits } from '../../services/habits';

export interface YearHistory {
  profile: Profile;
  book: DayBook;
  /** The one line the old app kept for a whole year. */
  themes: ReadonlyMap<number, string>;
  recordedOn: LiveHabits['recordedOn'];
  months: LiveHabits['months'];
}

export interface HistoryState {
  /** Null until the journal has answered. A page with nothing on it would be a statement. */
  history: YearHistory | null;
  failed: boolean;
  retry: () => void;
}

type Held = Pick<YearHistory, 'profile' | 'book' | 'themes'> & { asOf: number };

export function useHistory(): HistoryState {
  const [held, setHeld] = useState<Held | null>(null);
  const [failed, setFailed] = useState(false);

  const read = useCallback(async (): Promise<void> => {
    try {
      await liveHabits().ready();
      const profile = await getProfile();
      const book = await readDayBook(profile.preferences.timeZone);
      const themes = new Map(readMergedYearThemes().map(({ year, theme }) => [year, theme.trim()]));
      setHeld(was => ({ profile, book, themes, asOf: (was?.asOf ?? 0) + 1 }));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    let live = true;
    let queued = false;
    // One commit announces itself more than once, and one reading answers all of it.
    const again = () => {
      if (queued) return;
      queued = true;
      window.setTimeout(() => {
        queued = false;
        if (live) void read();
      }, 0);
    };
    again();
    const stops = [subscribeSession(again), subscribeDeviceTier(again), liveHabits().habits.subscribe(again)];
    return () => {
      live = false;
      for (const stop of stops) stop();
    };
  }, [read]);

  const history = useMemo<YearHistory | null>(() => {
    if (held === null) return null;
    const { profile, book, themes } = held;
    const { recordedOn, months } = liveHabits();
    return { profile, book, themes, recordedOn, months };
  }, [held]);

  return { history, failed, retry: () => void read() };
}
