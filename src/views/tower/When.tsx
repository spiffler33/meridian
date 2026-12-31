/**
 * "when?" — the one thing Tower asks that it never asked before, and only if
 * the owner taps it.
 *
 * Set in the row's own metadata, in the row's own type. It reads back what was
 * recorded, or says `when?`, and opens the commitment sheet either way.
 */

import { useEffect, useState } from 'react';

import { localDay } from '../../direction';
import { readAreaLinkRows } from '../../lib/directionRows';
import { subscribeSession } from '../../lib/entities';
import { openLayer } from '../../lib/layers';
import { getProfile } from '../../services/direction';
import type { TowerItem } from '../../types';
import { NOTHING_RECORDED, commitLayer, commitmentWords, towerRef } from './commitment';

/** What each linked item reads back, by ref. An item that is not here has nothing recorded. */
type Readings = ReadonlyMap<string, string>;

const NONE: Readings = new Map();

async function readAll(): Promise<Readings> {
  // Nothing linked, nothing to word: the zone is not worth a trip to the store.
  if (readAreaLinkRows().length === 0) return NONE;
  const { preferences } = await getProfile();
  const today = localDay(Date.now(), preferences.timeZone);
  return new Map(readAreaLinkRows().map(link => [link.id, commitmentWords(link, preferences.timeZone, today)]));
}

/**
 * Kept true by the session announcing its folds and by coming back to the
 * foreground, which is when "today" can have moved. No clock ticks on this
 * page: that was decided long before this was here.
 */
export function useCommitmentWords(): (item: TowerItem) => string {
  const [readings, setReadings] = useState<Readings>(NONE);

  useEffect(() => {
    let live = true;
    let queued = false;
    const read = () => {
      queued = false;
      if (!live) return;
      void readAll().then(
        next => {
          if (live) setReadings(next);
        },
        // What is on screen stays: it was true when it was read.
        () => undefined
      );
    };
    // One edit can announce several folds; one reading answers them all.
    const soon = () => {
      if (queued) return;
      queued = true;
      window.setTimeout(read, 0);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') soon();
    };
    soon();
    const unsubscribe = subscribeSession(soon);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return item => readings.get(towerRef(item.id)) ?? NOTHING_RECORDED;
}

export function When({ item, words }: { item: TowerItem; words: string }) {
  return (
    <button
      type="button"
      onClick={() => openLayer(commitLayer(item.id))}
      aria-label={`${words} ${item.text}`}
      // The target reaches past the small type it is set in, into the space around
      // it and no further: the words above are the item's own, and tapping them edits it.
      className="relative text-text-muted transition-colors after:absolute after:-inset-x-2 after:-bottom-3 after:-top-1 after:content-[''] hover:text-accent"
    >
      {words}
    </button>
  );
}
