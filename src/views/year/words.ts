/** What a day and a month are called, out of counts and never out of anybody's words. */

import type { Area } from '../../direction/types';
import type { HabitKind } from '../../direction/habitTypes';
import type { DayRecord } from '../../services/dayBook';
import type { DayHistory, OldTick } from '../../services/habitHistory';
import { areaLabel } from '../direction/words';

export function countOf(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? '' : 's'}`;
}

/**
 * One habit's month. Of a ceiling only what was said: the days it was clear, and
 * apart from them that it happened, never beside its limit.
 */
export function habitLine({ kind, days, times, missed }: { kind: HabitKind; days: number; times: number; missed: number }): string {
  if (kind === 'ceiling')
    return [missed > 0 ? countOf(missed, 'clear day') : '', days > 0 ? `it happened on ${countOf(days, 'day')}` : '']
      .filter(Boolean)
      .join(', ');
  if (days === 0) return `said not done on ${countOf(missed, 'day')}`;
  return times > days ? `${countOf(days, 'day')}, ${countOf(times, 'time')}` : countOf(days, 'day');
}

/** What a date has on it, in the order the day's own sheet has it. Empty when nothing was recorded. */
export function recordWords(
  labels: Readonly<Record<Area, string>>,
  areas: readonly Area[],
  habits: DayHistory['habits'],
  checklist: readonly OldTick[],
  record: DayRecord
): string[] {
  const other = habits.some(({ area }) => !areas.includes(area));
  return [
    ...areas.map(area => areaLabel(labels, area)),
    ...(other ? ['something said about a habit'] : []),
    ...(checklist.some(tick => tick.areas.length === 0) ? ['the old checklist'] : []),
    ...(record.finished.length > 0 ? [`${countOf(record.finished.length, 'thing')} finished`] : []),
    ...(record.pulses.length > 0 ? [countOf(record.pulses.length, 'pulse')] : []),
    ...(record.note.trim() !== '' || record.focus.trim() !== '' ? ['a note'] : []),
    ...(record.tasks.length > 0 ? ['old tasks'] : []),
    ...(record.sessions.length > 0 ? ['a session'] : []),
    ...(record.read > 0 ? ['something read'] : []),
    ...(record.restDay ? ['a rest day'] : []),
  ];
}

/** `24 November 2026, 21:04`, where the owner lives. */
export function whenWords(atMs: number, zone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    .format(atMs)
    .replace(' at ', ', ');
}
