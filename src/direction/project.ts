/**
 * `project` — the one projection both positions of Now are drawn from.
 *
 * Pure and ephemeral: the same input gives the same answer, nothing is stored,
 * and nothing in the input is changed. It is recomputed when a source changes
 * and at `reevaluateAtMs`, whichever comes first.
 */

import { openContextLastDay } from './contexts';
import { levelsOf } from './levels';
import { lightsOf } from './lights';
import { readMoment } from './moment';
import type { Moment } from './moment';
import { chooseDirection } from './select';
import { MINUTE_MS, addDays, instantAtMinute, localDay, startOfDayMs } from './time';
import type { DayWindow, LastCommand, NowProjection, ProjectionInput } from './types';

export function project(input: ProjectionInput): NowProjection {
  const moment = readMoment(input);
  const undo = undoable(moment, input.lastCommand);
  const { anchor, ongoing, later, allDay } = moment.horizon;
  return {
    localDay: moment.today,
    direction: chooseDirection(moment, undo !== null),
    anchor,
    anchorOngoing: ongoing,
    later,
    allDay,
    calendar: input.calendar.status,
    lights: lightsOf(moment),
    levels: levelsOf(moment),
    influences: moment.contexts.map(active => active.context.id),
    undo,
    reevaluateAtMs: nextChange(moment, input),
  };
}

/**
 * The last command, while taking it back is still safe.
 *
 * Only on the day it was done, and only while its source is exactly as that
 * command left it. If anything has touched it since — another device, another
 * tab — the current truth stands and no undo is offered over it.
 */
function undoable(moment: Moment, command: LastCommand | null): LastCommand | null {
  if (command === null || !Number.isFinite(command.atMs) || localDay(command.atMs, moment.zone) !== moment.today) return null;
  const source = moment.commitments.find(item => item.ref === command.ref);
  return source !== undefined && source.rev === command.revAfter ? command : null;
}

/**
 * The instant this projection stops being true at the latest.
 *
 * The next whole minute, because the interval on the pill moves then, or
 * anything that changes sooner. Every edge is listed even though most fall on
 * a whole minute themselves: which of them do is not this function's to assume.
 */
function nextChange(moment: Moment, input: ProjectionInput): number {
  const { nowMs, today, zone, profile, preferences } = moment;
  const edges: number[] = [(Math.floor(nowMs / MINUTE_MS) + 1) * MINUTE_MS, moment.dayEndMs];

  for (const event of input.calendar.events) edges.push(event.startMs, event.endMs);
  for (const item of moment.commitments) if (item.dueMs !== undefined) edges.push(item.dueMs);

  const windows: DayWindow[] = [];
  for (const context of profile.contexts) {
    if (context.endedAtMs !== undefined) continue;
    edges.push(context.startMs);
    if (context.endMs !== undefined) edges.push(context.endMs);
    const last = openContextLastDay(context, preferences, zone);
    if (last !== null) edges.push(startOfDayMs(addDays(last, 1), zone));
    if (context.window !== undefined) windows.push(context.window);
  }
  for (const goal of profile.goals) if (goal.active && goal.window !== undefined) windows.push(goal.window);
  if (preferences.workMorning?.enabled) windows.push(preferences.workMorning.window);
  for (const window of windows) {
    edges.push(instantAtMinute(today, window.startMin, zone), instantAtMinute(today, window.endMin, zone));
  }

  return Math.min(...edges.filter(edge => Number.isFinite(edge) && edge > nowMs));
}
