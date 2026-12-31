/**
 * `presentNow` — the projection as the words the scene draws.
 *
 * Formatting only. What the direction is, what is next and what each light
 * says were all decided by `project`; this chooses how they are written, how
 * much of a long title fits, and what a screen reader hears.
 */

import { LIGHT_BANDS, LIGHT_STATE_WORDS } from '../now/viewModel';
import type { AgendaIcon, AgendaRowVM, NowActionVM, NowViewModel, PillVM } from '../now/viewModel';
import { calendarNote } from './horizon';
import { labelOf } from './moment';
import { capitalise, dayLabel, intervalLabel, intervalSpoken, joinFacts, shorten, titleOf } from './text';
import { clockLabel, usableZone } from './time';
import { AREAS, AREA_COLORS } from './types';
import type { Anchor, Area, NowProjection, ProjectionInput } from './types';

/**
 * How much of a title each place holds, in visible characters.
 *
 * Measured against the locked faces at the reference width: the headline is
 * two lines of Fraunces, an agenda row is one line of DM Sans beside its time
 * and glyph, and the highlighted row gives some of that up to its interval. The
 * pill is budgeted whole, because there the interval must never be what is cut.
 */
const HEADLINE_MAX = 44;
const CHOICE_MAX = 34;
const ROW_MAX = 30;
const NEXT_ROW_MAX = 21;
const PILL_MAX = 27;
const DONE_TITLE_MAX = 26;
const NEXT_IN_CAPTION_MAX = 20;

/** The glyph beside an agenda row, by area. Never by what the title says. */
const ICONS: Readonly<Record<Area, AgendaIcon>> = {
  health: 'dumbbell',
  work: 'phone',
  family: 'house',
  build: 'hammer',
  self: 'coffee',
};

const EXPAND = 'Expand Field Journal';

export function presentNow(
  input: ProjectionInput,
  projection: NowProjection
): Omit<NowViewModel, 'ready' | 'backupFailing'> {
  const { nowMs, calendar, profile } = input;
  const zone = usableZone(profile.preferences.timeZone);
  const { direction } = projection;
  // Belt and braces for a caller whose clock has moved on since the projection
  // was made: an event that has ended is never counted down to.
  const anchor = projection.anchor !== undefined && isAhead(projection.anchor, nowMs) ? projection.anchor : undefined;
  const action = actionOf(projection);

  return {
    dateLabel: dayLabel(projection.localDay),
    headline: shorten(direction.title, HEADLINE_MAX),
    caption: captionOf(projection, action, anchor, nowMs) ?? null,
    choices: (direction.choices ?? []).map(choice => ({ ref: choice.ref, title: shorten(choice.title, CHOICE_MAX) })),
    pill: pillOf(anchor, nowMs, zone),
    agenda: projection.later.filter(item => isAhead(item, nowMs)).map(item => rowOf(item, item.ref === anchor?.ref, nowMs, zone)),
    allDay: projection.allDay.map(titleOf),
    calendarNote: calendarNote(calendar, nowMs, projection.localDay, zone),
    lights: AREAS.map(area => {
      const { state } = projection.lights[area];
      const label = labelOf(profile.preferences, area);
      return {
        area,
        label,
        color: AREA_COLORS[area],
        state,
        tall: LIGHT_BANDS[state],
        ariaLabel: `${label}, ${LIGHT_STATE_WORDS[state]}`,
      };
    }),
    action,
    earlierUndo: earlierUndoOf(projection),
  };
}

/**
 * The undo that stays once the next priority has taken the check's place.
 * Offered only then: while the check itself is the undo, there is one way to
 * take the thing back and it is beside the headline.
 */
function earlierUndoOf({ direction, undo }: NowProjection): NowViewModel['earlierUndo'] {
  if (direction.actionRef === undefined || undo === null) return null;
  const title = titleOf(undo);
  return { label: `Undo ${shorten(title, DONE_TITLE_MAX)}`, ariaLabel: `Undo ${title}` };
}

function isAhead(anchor: Anchor, nowMs: number): boolean {
  return anchor.startMs > nowMs || (anchor.endMs ?? anchor.startMs) > nowMs;
}

/**
 * The one action beside the headline: finish what the sky names, else take
 * back what was just finished. A direction with nothing to complete — an open
 * stretch, a context, a calendar entry — offers no check at all.
 */
function actionOf({ direction, undo }: NowProjection): NowActionVM {
  if (direction.actionRef !== undefined) return { kind: 'complete', ariaLabel: `Mark ${direction.title} done` };
  return undo === null ? null : { kind: 'undo', ariaLabel: `Undo ${titleOf(undo)}` };
}

/**
 * One supporting line. While undo is on offer it opens with what was done, so
 * the undo beside it is never a mystery.
 */
function captionOf(
  { direction, undo }: NowProjection,
  action: NowActionVM,
  anchor: Anchor | undefined,
  nowMs: number
): string | undefined {
  if (action?.kind !== 'undo' || undo === null) return direction.detail;
  const done = `${shorten(titleOf(undo), DONE_TITLE_MAX)} done`;
  if (direction.kind !== 'open' || anchor === undefined) return joinFacts([done, direction.detail]);
  return joinFacts([done, `${shorten(titleOf(anchor), NEXT_IN_CAPTION_MAX)} ${intervalLabel(nowMs, anchor.startMs)}`]);
}

/** The control on the water. With no anchor known it still opens the day, and just says Today. */
function pillOf(anchor: Anchor | undefined, nowMs: number, zone: string): PillVM {
  if (anchor === undefined) return { time: null, text: 'Today', ariaLabel: `Today. ${EXPAND}` };
  const time = clockLabel(anchor.startMs, zone);
  const interval = ` · ${intervalLabel(nowMs, anchor.startMs)}`;
  return {
    time,
    text: `${shorten(titleOf(anchor), PILL_MAX - interval.length)}${interval}`,
    ariaLabel: `${time} ${titleOf(anchor)}, ${intervalSpoken(nowMs, anchor.startMs)}. ${EXPAND}`,
  };
}

function rowOf(item: Anchor, isNext: boolean, nowMs: number, zone: string): AgendaRowVM {
  const [area = null] = item.areas;
  const fullTitle = titleOf(item);
  return {
    ref: item.ref,
    time: clockLabel(item.startMs, zone),
    title: shorten(fullTitle, isNext ? NEXT_ROW_MAX : ROW_MAX),
    fullTitle,
    area,
    icon: area === null ? 'clock' : ICONS[area],
    isNext,
    ongoing: item.startMs <= nowMs,
    interval: isNext ? capitalise(intervalLabel(nowMs, item.startMs)) : null,
  };
}
