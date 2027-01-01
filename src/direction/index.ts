/**
 * Direction — the public face of the logic behind Now.
 *
 * Pure functions over `ProjectionInput`: no DOM, no storage, no network, no
 * clock of their own and no reading of what anybody wrote. Everything a surface
 * needs is here; the modules beside this one are its insides.
 */

export { project } from './project';
export { explain } from './explain';
export { lightDetail } from './detail';
export { presentNow } from './present';

export { activeContexts, contextRef, openContextLastDay } from './contexts';
export type { ActiveContext } from './contexts';
export { goalRef } from './goals';
export { askedOn, habitKind, habitTitle, habitUnit, hearsNotes, isHabit, readHabits, sourcesOf } from './habits';
export type { HabitBook } from './habits';
export { habitMonth, habitSummaries } from './habitView';
export { WHOLE_MORNING, WORK_MORNING_ID, isMorningOn } from './morning';
export { usableWeekStart } from './periods';
export type { DatedCalendar } from './horizon';

export {
  addDays,
  clockLabel,
  endOfThroughDay,
  instantAtMinute,
  isoWeekday,
  localDay,
  minuteOfDay,
  nextMidnightMs,
  startOfDayMs,
} from './time';
export { dayLabel } from './text';
