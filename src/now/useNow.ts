/**
 * The real wiring behind Now: the store, the calendar mirror and the clock in,
 * a `NowModel` out.
 *
 * This is the only place the pure projection meets the outside world. It reads
 * the facts (`buildProjectionInput`), hands them and the instant to
 * `project`, and gives the scene display-ready strings and a handful of
 * commands. Nothing here decides anything: what deserves attention is the
 * projection's to say, and how it reads is `presentNow`'s.
 *
 * The projection is ephemeral. It is recomputed —
 *   - when the session's folded state changes (an edit here, a pull landing);
 *   - on the clock: every minute, on foreground, and at the instant the last
 *     projection said it stops being true;
 *   - when the calendar mirror or its freshness changes;
 *   - when a backup fails, because the scene shows that it has —
 * and never stored. First paint does not wait for it: until the first one
 * lands the model says `ready: false` and the scene draws the lake.
 *
 * A rebuild reads IndexedDB and never the network.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { contextRef, explain, lightDetail, presentNow, project } from '../direction';
import { AREAS, AREA_COLORS, DEFAULT_AREA_LABELS } from '../direction/types';
import type { Area, Explanation, LightDetail, NowProjection, ProjectionInput } from '../direction/types';
import { useNowClock } from '../hooks/useNowClock';
import type { CalendarView } from '../hooks/useCalendar';
import { getMeta, getToken } from '../lib/db';
import { subscribeSession } from '../lib/entities';
import { onPushFailure } from '../lib/github';
import { scheduleFlush } from '../lib/sync';
import { completeCommitment, saveContext, setAreaLink, undoLastCommand } from '../services/direction';
import { buildProjectionInput } from '../services/directionInput';
import { liveHabits } from '../services/habits';
import { atLevel } from './levels';
import type { NowModel, NowViewModel } from './viewModel';
import { LIGHT_BANDS, LIGHT_STATE_WORDS } from './viewModel';

export interface UseNowOptions {
  /** The calendar mirror, as the app shell already holds it. */
  calendar: Pick<CalendarView, 'mirror' | 'loaded' | 'configured' | 'error' | 'stale'>;
  goDirection: () => void;
  goRead: () => void;
  goYear: () => void;
  capture: () => void;
}

/** How long after a command lands the next one is not heard. Longer than a double tap, shorter than a change of mind. */
export const SETTLE_MS = 700;

/** One computed moment: what was known, and what was concluded from it. */
export interface NowFrame {
  input: ProjectionInput;
  projection: NowProjection;
  backupFailing: boolean;
}

export interface UseNowResult extends NowModel {
  /** The current frame, for the surfaces that need more than the scene's strings. Null until the first one. */
  frame: NowFrame | null;
  /**
   * Recompute now. For a change the session cannot announce — one that lands
   * in the device-local store rather than the journal — and for a surface that
   * has just finished a write and wants the lake to agree before it closes.
   */
  refresh: () => void;
}

/**
 * What the scene is given before the first projection exists: the painting's
 * controls with no words in them. Five lights, all unknown, so the water is
 * never bare — and no date, because the date is the profile zone's to say.
 */
const WAITING: NowViewModel = {
  ready: false,
  dateLabel: '',
  headline: '',
  caption: null,
  choices: [],
  pill: { time: null, text: 'Today', ariaLabel: 'Today. Expand Field Journal' },
  agenda: [],
  allDay: [],
  calendarNote: null,
  lights: AREAS.map(area => ({
    area,
    label: DEFAULT_AREA_LABELS[area],
    color: AREA_COLORS[area],
    state: 'unknown',
    tall: LIGHT_BANDS.unknown,
    ariaLabel: `${DEFAULT_AREA_LABELS[area]}, ${LIGHT_STATE_WORDS.unknown}`,
  })),
  action: null,
  earlierUndo: null,
  backupFailing: false,
};

/** Whether a backup needs the owner. A device with no token configured has nothing to fail. */
async function readBackupFailing(): Promise<boolean> {
  const [token, pushError, stateError] = await Promise.all([
    getToken(),
    getMeta<string>('lastBackupError'),
    getMeta<string>('lastStateError'),
  ]);
  if (stateError !== undefined) return true;
  return Boolean(token) && pushError !== undefined;
}

export function useNow(options: UseNowOptions): UseNowResult {
  const { calendar, goDirection, goRead, goYear, capture } = options;

  const [frame, setFrame] = useState<NowFrame | null>(null);
  // Bumped whenever something other than the clock says the facts may have moved.
  const [revision, setRevision] = useState(0);

  const nowMs = useNowClock(frame?.projection.reevaluateAtMs ?? null);

  // The session announces every fold; a burst is one rebuild on the next task.
  useEffect(() => {
    let queued = false;
    let live = true;
    const bump = () => {
      queued = false;
      if (live) setRevision(value => value + 1);
    };
    const onChange = () => {
      if (queued) return;
      queued = true;
      window.setTimeout(bump, 0);
    };
    const offSession = subscribeSession(onChange);
    const offPush = onPushFailure(onChange);
    return () => {
      live = false;
      offSession();
      offPush();
    };
  }, []);

  const { mirror, loaded, configured, error, stale } = calendar;

  // The rebuild. Latest wins: a slow read that resolves after a newer one has
  // started is dropped rather than painted over it.
  const generation = useRef(0);
  useEffect(() => {
    const mine = ++generation.current;
    void (async () => {
      try {
        // The clock is read HERE, not taken from the last minute tick. A rebuild
        // is as often caused by a write as by the minute turning, and a note
        // saved at 14:15:30 is later than a tick at 14:15:00: judged against
        // the tick it was something still ahead — "planned for 14:15, not
        // confirmed" — and its light did not move until the next minute.
        // `nowMs` still decides WHEN to rebuild; it never runs ahead of the
        // clock except in a test that moved one and not the other.
        const at = Math.max(nowMs, Date.now());
        const [input, backupFailing] = await Promise.all([
          buildProjectionInput({ nowMs: at, calendar: { mirror, loaded, configured, error, stale } }),
          readBackupFailing(),
        ]);
        if (mine !== generation.current) return;
        setFrame({ input, projection: project(input), backupFailing });
      } catch (failure) {
        // The frame already on screen stays. A store that cannot be read is
        // not a reason to blank the lake; the next tick tries again.
        if (import.meta.env.DEV) console.error('Now could not be recomputed:', failure);
      }
    })();
  }, [nowMs, revision, mirror, loaded, configured, error, stale]);

  // Commands read the frame through a ref, so their identities never change
  // and the scene's handlers are not rebuilt on every minute tick.
  const latest = useRef<NowFrame | null>(null);
  useEffect(() => {
    latest.current = frame;
  }, [frame]);

  // One command at a time: a double tap is one completion, not two.
  const busy = useRef(false);
  /**
   * When the last command landed. The control that completes and the control
   * that undoes are the same spot on the paper, so the second tap of a natural
   * double tap — 80 to 300 ms after the first, by which time the write has
   * landed and the check has become Undo — used to take back what the first
   * had just done, and the owner saw nothing happen. For a short moment after
   * any command lands, another one is simply not heard. Deliberately about
   * time and not about `event.detail`: not every engine counts taps that way.
   */
  const landedAt = useRef(0);

  const act = useCallback(() => {
    const current = latest.current;
    if (current === null || busy.current) return;
    if (Date.now() - landedAt.current < SETTLE_MS) return;
    const { direction, undo } = current.projection;
    const work =
      direction.actionRef !== undefined
        ? completeCommitment(direction.actionRef, Date.now())
        : undo !== null
          ? undoLastCommand()
          : null;
    if (work === null) return;
    busy.current = true;
    void work
      .then(
        () => scheduleFlush(),
        failure => {
          if (import.meta.env.DEV) console.error('The command did not land:', failure);
        }
      )
      .finally(() => {
        busy.current = false;
        landedAt.current = Date.now();
        // Whether or not anything was written, show current truth.
        setRevision(value => value + 1);
      });
  }, []);

  /**
   * Take back the last completion, whatever the check has become since. The
   * same guards as `act`: one command at a time, and none in the moment after
   * one has just landed.
   */
  const undo = useCallback(() => {
    const current = latest.current;
    if (current === null || busy.current || current.projection.undo === null) return;
    if (Date.now() - landedAt.current < SETTLE_MS) return;
    busy.current = true;
    void undoLastCommand()
      .then(
        () => scheduleFlush(),
        failure => {
          if (import.meta.env.DEV) console.error('The undo did not land:', failure);
        }
      )
      .finally(() => {
        busy.current = false;
        landedAt.current = Date.now();
        setRevision(value => value + 1);
      });
  }, []);

  /**
   * Resolving a conflict is the owner saying which of two things comes first.
   * That is a pin on the one they chose and no pin on the other — nothing is
   * cancelled, rescheduled or marked done, and the other is still there
   * afterwards. Only what is on offer can be chosen.
   *
   * A choice is a commitment (its pin lives on its area link) or a fixed
   * context (its pin is its own). The other is unpinned FIRST: if the second
   * write were lost, the two would be left equal and the question would simply
   * be asked again, rather than answered the wrong way round.
   */
  const choose = useCallback((ref: string) => {
    const current = latest.current;
    if (current === null || busy.current) return;
    const choices = current.projection.direction.choices ?? [];
    if (!choices.some(choice => choice.ref === ref)) return;

    const pin = async (target: string, pinned: boolean): Promise<void> => {
      const context = current.input.profile.contexts.find(item => contextRef(item.id) === target);
      if (context === undefined) {
        await setAreaLink(target, { pinned });
      } else if (context.pinned !== pinned) {
        await saveContext({ id: context.id, pinned }, context.scope);
      }
    };

    busy.current = true;
    void (async () => {
      for (const other of choices) {
        if (other.ref !== ref) await pin(other.ref, false);
      }
      await pin(ref, true);
    })()
      .then(
        () => scheduleFlush(),
        failure => {
          if (import.meta.env.DEV) console.error('The choice did not land:', failure);
        }
      )
      .finally(() => {
        busy.current = false;
        setRevision(value => value + 1);
      });
  }, []);

  const detail = useCallback((area: Area): LightDetail | null => {
    const current = latest.current;
    return current === null ? null : lightDetail(current.input, area);
  }, []);

  const why = useCallback((): Explanation | null => {
    const current = latest.current;
    return current === null ? null : explain(current.input, current.projection);
  }, []);

  const refresh = useCallback(() => setRevision(value => value + 1), []);

  const view = useMemo<NowViewModel>(() => {
    if (frame === null) return WAITING;
    const { input, projection, backupFailing } = frame;
    const words = presentNow(input, projection);
    return {
      ready: true,
      ...words,
      lights: words.lights.map(light => atLevel(light, projection.levels?.[light.area])),
      backupFailing,
    };
  }, [frame]);

  return useMemo<UseNowResult>(
    () => ({
      view,
      commands: { act, undo, choose, goDirection, goRead, goYear, capture },
      lightDetail: detail,
      explain: why,
      habits: liveHabits().habits,
      frame,
      refresh,
    }),
    [view, act, undo, choose, goDirection, goRead, goYear, capture, detail, why, frame, refresh]
  );
}
