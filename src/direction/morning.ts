/**
 * The work morning as a habit of the Work light.
 *
 * It is not a goal and nothing is stored for it. While the owner has the lens
 * on (`Preferences.workMorning`), it is read as one: an outcome asked on the
 * lens's days, whose days are the very reports the lens itself reads. So a tick
 * here and a "cover" in Direction are one record, and whatever that record does
 * for the day (`morningCoverage`, `select.ts`) it does whichever way it was made.
 *
 * Every part covered is the morning covered, and the whole said at once is every
 * part. Some of the parts are some of them. Nothing said is nothing known, and
 * there is no way here to say that a morning was not covered.
 */

import { joinWords } from './text';
import { minuteLabel } from './time';
import type { Goal, WorkMorning } from './types';

/** The name its row goes by. No stored goal and no settings file may have it. */
export const WORK_MORNING_ID = 'work-morning';

/** What a report holds for the whole morning at once. */
export const WHOLE_MORNING = 'all';

/** What a part of it is counted in. */
export const PARTS = 'parts';

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

export function isMorningOn(lens: WorkMorning | null): lens is WorkMorning {
  return lens !== null && lens.enabled;
}

/** The lens as a goal the engine can read. In no profile, and edited where the lens is. */
export function morningGoal({ window }: WorkMorning): Goal {
  return {
    id: WORK_MORNING_ID,
    area: 'work',
    kind: 'commitment',
    text: 'Morning',
    name: 'Morning',
    outcome: true,
    window,
    days: window.days === undefined || window.days.length === 0 ? EVERY_DAY : window.days,
    // A note says it is covered through the report it leads to, and not as a habit's.
    sources: { manual: true, pulse: 'off' },
    active: true,
    scope: 'device',
    provenance: { source: 'direction', atMs: 0 },
  };
}

/** `By 14:00 on weekdays`, from the cut-off and the days. */
export function morningWords({ window }: WorkMorning, weekdays: string | null): string {
  return `By ${minuteLabel(window.endMin)} ${weekdays === null ? 'every day' : `on ${weekdays}`}`;
}

/** How much of a morning some marks cover. Marks for parts it no longer has cover nothing. */
export function partsCovered({ parts }: WorkMorning, marks: readonly (string | undefined)[]): { have: number; of: number; isWhole: boolean } {
  const have = parts.filter(part => marks.includes(part.id)).length;
  return { have, of: parts.length, isWhole: marks.includes(WHOLE_MORNING) || (parts.length > 0 && have === parts.length) };
}

/** What a report says it covered, in the owner's words for it. */
export function coveredWords({ parts }: WorkMorning, mark: string | undefined): string {
  const named = parts.filter(part => part.id === mark).map(part => part.label.trim());
  return named.length === 0 ? 'You said it was covered' : `You covered ${joinWords(named)}`;
}
