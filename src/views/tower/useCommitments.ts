/**
 * What the owner has said they will do, as the commitments sheet shows it.
 *
 * The records are Tower's own, read and written through the same services as
 * ever: nothing is copied, moved or renamed. A due time and an estimate come
 * only from the item's `areaLink`, where the owner put them.
 *
 * Done is believed only once it is kept, the same as a habit's circle: from the
 * tap until the write has landed the circle is held, and says nothing new.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { localDay } from '../../direction';
import { readAreaLinkRows } from '../../lib/directionRows';
import type { AreaLinkRow } from '../../lib/directionRows';
import { subscribeSession } from '../../lib/entities';
import { compareCodeUnits } from '../../lib/order';
import { scheduleFlush } from '../../lib/sync';
import { createTowerItem, getTowerItems, updateTowerItem } from '../../services/data';
import { completeCommitment, getLastCommand, getProfile, undoLastCommand } from '../../services/direction';
import type { TowerItem, TowerStatus } from '../../types';
import { dateWords, nearDayWords } from '../direction/words';
import { commitmentWords, towerRef } from './commitment';

export interface Commitment {
  item: TowerItem;
  pinned: boolean;
  /** What is recorded of it, in a few words, or nothing. Never that it is late. */
  facts: string[];
}

interface Lists {
  today: string;
  /** Things to do, and things finished since the sheet was opened, where they were. */
  open: Commitment[];
  waiting: Commitment[];
  /** Things to show up to. There is no circle for one: having been planned is not having been there. */
  events: Commitment[];
  someday: Commitment[];
  /** Newest first. */
  done: Commitment[];
}

function factsOf(item: TowerItem, link: AreaLinkRow | undefined, zone: string, today: string): string[] {
  const facts: string[] = [];
  if (link?.pinned === true) facts.push('first');
  if (link !== undefined && (link.dueAt !== null || link.estimateMin !== null)) facts.push(commitmentWords(link, zone, today));
  // A day somebody hoped for, while it is still ahead. Gone by, it is nothing.
  else if (item.expectsBy !== undefined && item.expectsBy >= today) {
    const day = nearDayWords(item.expectsBy, today);
    facts.push(item.isEvent ? day : `by ${day}`);
  }
  if (item.status === 'waiting' && item.waitingOn) facts.push(`on ${item.waitingOn}`);
  return facts;
}

/** What was put first, then what has a time, soonest first, then the newest. No other order is the app's to make up. */
function inOrder(links: ReadonlyMap<string, AreaLinkRow>) {
  const link = (item: TowerItem) => links.get(towerRef(item.id));
  return (a: TowerItem, b: TowerItem): number =>
    Number(link(b)?.pinned ?? false) - Number(link(a)?.pinned ?? false) ||
    compareCodeUnits(link(a)?.dueAt ?? '~', link(b)?.dueAt ?? '~') ||
    compareCodeUnits(b.createdAt, a.createdAt) ||
    compareCodeUnits(a.id, b.id);
}

async function readLists(finishedHere: ReadonlyMap<string, TowerStatus>): Promise<Lists> {
  const [items, { preferences }] = await Promise.all([getTowerItems(true), getProfile()]);
  const links = new Map(readAreaLinkRows().map(link => [link.id, link]));
  const today = localDay(Date.now(), preferences.timeZone);
  const sorted = [...items].sort(inOrder(links));
  const shown = (item: TowerItem): Commitment => {
    const link = links.get(towerRef(item.id));
    return { item, pinned: link?.pinned ?? false, facts: factsOf(item, link, preferences.timeZone, today) };
  };
  const pick = (wanted: (item: TowerItem) => boolean) => sorted.filter(wanted).map(shown);
  const was = (item: TowerItem) => (item.status === 'done' ? finishedHere.get(item.id) : item.status);
  return {
    today,
    open: pick(item => !item.isEvent && was(item) === 'active'),
    waiting: pick(item => !item.isEvent && was(item) === 'waiting'),
    events: pick(item => item.isEvent && (item.status === 'active' || item.status === 'waiting')),
    someday: pick(item => item.status === 'someday'),
    done: items
      .filter(item => item.status === 'done')
      .sort((a, b) => compareCodeUnits(b.doneAt ?? '', a.doneAt ?? '') || compareCodeUnits(a.id, b.id))
      .map(item => ({
        item,
        pinned: false,
        facts: item.doneAt === undefined ? [] : [dateWords(localDay(Date.parse(item.doneAt), preferences.timeZone), today)],
      })),
  };
}

export interface Commitments {
  /** Null until they have been read. */
  lists: Lists | null;
  /** They could not be read. What is shown, if anything, is from before. */
  unread: boolean;
  /** Resolves true once it is on the record. */
  add: (text: string) => Promise<boolean>;
  /** The circle: done, or, for something finished here, not done after all. */
  tap: (item: TowerItem) => void;
  /** Out of the older records and back among what there is to do. */
  bringBack: (item: TowerItem) => void;
  held: (id: string) => boolean;
  problem: (id: string) => string | null;
}

/** Long enough that the second half of a double tap does not take back the first. */
const SETTLE_MS = 400;

const NOT_SAVED = 'That was not saved. Nothing has changed; try again.';

export function useCommitments(): Commitments {
  const [lists, setLists] = useState<Lists | null>(null);
  const [unread, setUnread] = useState(false);
  const [holding, setHolding] = useState<ReadonlySet<string>>(new Set());
  const [problems, setProblems] = useState<Readonly<Record<string, string>>>({});

  /** What was finished since this was opened, and how it stood: it stays where it was, so that it can be taken back there. */
  const finishedHere = useRef(new Map<string, TowerStatus>());
  const inFlight = useRef(new Set<string>());
  const landedAt = useRef(new Map<string, number>());
  const reading = useRef(0);

  const read = useCallback(async (): Promise<void> => {
    reading.current += 1;
    const mine = reading.current;
    try {
      const next = await readLists(finishedHere.current);
      if (mine !== reading.current) return;
      setLists(next);
      setUnread(false);
    } catch {
      if (mine === reading.current) setUnread(true);
    }
  }, []);

  useEffect(() => {
    let live = true;
    let queued = false;
    const soon = () => {
      if (queued) return;
      queued = true;
      window.setTimeout(() => {
        queued = false;
        if (live) void read();
      }, 0);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') soon();
    };
    soon();
    const stop = subscribeSession(soon);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      stop();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [read]);

  /** One thing at a time of any one item, and held until what is shown has caught up. */
  const change = useCallback(
    async (id: string, write: () => Promise<unknown>): Promise<void> => {
      if (inFlight.current.has(id)) return;
      if (performance.now() - (landedAt.current.get(id) ?? Number.NEGATIVE_INFINITY) < SETTLE_MS) return;
      inFlight.current.add(id);
      setHolding(new Set(inFlight.current));
      setProblems(all => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)));
      try {
        await write();
        scheduleFlush();
        landedAt.current.set(id, performance.now());
        await read();
      } catch {
        setProblems(all => ({ ...all, [id]: NOT_SAVED }));
      } finally {
        inFlight.current.delete(id);
        setHolding(new Set(inFlight.current));
      }
    },
    [read]
  );

  const tap = useCallback(
    (item: TowerItem) => {
      const ref = towerRef(item.id);
      void change(item.id, async () => {
        if (item.status !== 'done') {
          finishedHere.current.set(item.id, item.status);
          // The same command as the check beside the headline, so either undoes the other.
          if ((await completeCommitment(ref, Date.now())) === null) throw new Error('There was nothing to complete.');
          return;
        }
        const last = await getLastCommand();
        if (last?.ref === ref && (await undoLastCommand()) === 'undone') return;
        // Something else has been finished since. It goes back by its own record.
        await updateTowerItem(item.id, { status: finishedHere.current.get(item.id) ?? 'active' });
      });
    },
    [change]
  );

  const bringBack = useCallback(
    (item: TowerItem) => void change(item.id, () => updateTowerItem(item.id, { status: 'active' })),
    [change]
  );

  const add = useCallback(
    async (text: string): Promise<boolean> => {
      try {
        await createTowerItem({ text });
      } catch {
        return false;
      }
      scheduleFlush();
      await read();
      return true;
    },
    [read]
  );

  return { lists, unread, add, tap, bringBack, held: id => holding.has(id), problem: id => problems[id] ?? null };
}
