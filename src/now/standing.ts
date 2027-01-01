/**
 * What a day's status means, for the kind of habit the day belongs to.
 *
 * A status is about the thing itself: it was done, or the owner said it was
 * not. Which of those is the day he hoped for depends on the habit. For
 * something to do, it is the day it was done. For a ceiling — "none of it", "at
 * most two nights a week" — it is the other way about: the day he keeps is the
 * one he has said was clear, and a day on which it happened is recorded and
 * nothing more.
 *
 * Everything that is drawn, counted aloud, lit or answered by the water goes by
 * this and never by the status, so that no surface can light a lamp for the
 * wrong one of the two.
 */

import type { DayStatus, HabitDay, HabitKind } from '../direction/habitTypes';

/**
 *  - `kept`    — the day he hoped for: done, or for a ceiling expressly clear;
 *  - `against` — he has said the other thing: not done, or for a ceiling it happened;
 *  - `off`     — not asked that day;
 *  - `blank`   — nothing is recorded, which is neither;
 *  - `ahead`   — the day has not come.
 */
export type Standing = 'kept' | 'against' | 'off' | 'blank' | 'ahead';

export function standingOf(kind: HabitKind, status: DayStatus): Standing {
  switch (status) {
    case 'confirmed':
      return kind === 'ceiling' ? 'against' : 'kept';
    case 'missed':
      return kind === 'ceiling' ? 'kept' : 'against';
    case 'excused':
      return 'off';
    case 'unknown':
      return 'blank';
    case 'future':
      return 'ahead';
  }
}

/**
 * Whether the owner's own tap on the circle is among what the day rests on, so
 * that a tap can take exactly that back.
 *
 * `checkedByHand` is the whole answer for a day that is checked. A morning they
 * covered part by part is their own doing and not one tap, and each part is
 * taken back by itself. For a day they said was not done, which no circle says,
 * their word is among the sources.
 */
export function byOwnTap(day: HabitDay): boolean {
  return day.checkedByHand || (day.status !== 'confirmed' && day.sources.some(source => source.source === 'manual'));
}
