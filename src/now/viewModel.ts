/**
 * Now — what the scene is given to draw.
 *
 * The scene (Lakeside and the Field Journal, which are one view in two
 * positions) is presentational: it receives a `NowModel` and draws it. It never
 * reads the store, the clock or the calendar itself, which is what lets the
 * same component be rendered from a fixture, from a test, and from the real
 * wiring in `useNow` without knowing which.
 *
 * Every string here is already final, display-ready text. Nothing in the scene
 * formats a time, shortens a title or decides what is next.
 */

import type { Area, Explanation, LightDetail, LightState } from '../direction/types';
import type { HabitsPort } from './habitPorts';

/** Which bundled glyph stands beside an agenda row. Chosen from the row's area, never from its words. */
export type AgendaIcon = 'dumbbell' | 'phone' | 'house' | 'hammer' | 'coffee' | 'clock';

export interface LightVM {
  area: Area;
  /** The owner's label for the area. */
  label: string;
  /** The area's fixed colour. */
  color: string;
  state: LightState;
  /** Beam height as a percentage of its water box: its level where there is one (levels.ts), else one stable band per state. */
  tall: number;
  /**
   * How lit it is, 0 … 1, where the projection says. Half is the approved
   * drawing, and absent is exactly that. For drawing only: no surface prints it
   * and no accessible name carries it.
   */
  lit?: number;
  /** The whole accessible name: label and state in words. */
  ariaLabel: string;
}

export interface AgendaRowVM {
  ref: string;
  /** `16:00` */
  time: string;
  /** Shortened for the row. */
  title: string;
  /** The whole title, shown on tap. */
  fullTitle: string;
  area: Area | null;
  icon: AgendaIcon;
  /** The one highlighted row: ongoing, or next to start. */
  isNext: boolean;
  ongoing: boolean;
  /** `In 1h 45m` / `Now` — on the highlighted row only. */
  interval: string | null;
}

export interface PillVM {
  /** `16:00`, or null when no anchor is known — the control then just says Today. */
  time: string | null;
  /** `Gym · in 1h 45m`, `Team call · now`, or `Today`. */
  text: string;
  /** Spoken in full: "16:00 Gym, in 1 hour 45 minutes. Expand Field Journal". */
  ariaLabel: string;
}

export type NowActionVM =
  | { kind: 'complete'; ariaLabel: string }
  | { kind: 'undo'; ariaLabel: string }
  | null;

export interface NowViewModel {
  /**
   * False until the first projection exists. The painting, the mark and the
   * controls are drawn regardless; only the words wait.
   */
  ready: boolean;
  /** `Tuesday, 12 January` */
  dateLabel: string;
  headline: string;
  caption: string | null;
  /** A conflict's single short choice, when the direction is one. */
  choices: { ref: string; title: string }[];
  pill: PillVM;
  /** Later today, chronological. The scene shows three at first glance and lets the rest be reached. */
  agenda: AgendaRowVM[];
  /** All-day context: titles only, never a countdown. */
  allDay: string[];
  /**
   * One honest line about the calendar when it cannot be trusted — "calendar
   * not connected", "calendar last synced 3 hours ago" — or null when it can.
   */
  calendarNote: string | null;
  /** Always five, in the fixed order. */
  lights: LightVM[];
  action: NowActionVM;
  /**
   * The last completion, still able to be taken back, while `action` is taken
   * up by the next thing to finish. Null when `action` is itself that undo, or
   * when there is nothing to take back.
   *
   * PLAN §4: the undo for that exact action stays even if the next priority
   * has already surfaced. It is a quiet second affordance in the journal, and
   * is never drawn on the lake at rest. `commands.undo` performs it.
   */
  earlierUndo: { label: string; ariaLabel: string } | null;
  /** True while a backup has failed and needs the owner. The detail lives in BackupStatus. */
  backupFailing: boolean;
}

export interface NowCommands {
  /** Performs `view.action` — complete, or undo. A second call while one is in flight does nothing. */
  act: () => void;
  /**
   * Takes back the last completion, whatever `view.action` is at the moment.
   * It is what `view.earlierUndo` offers. Does nothing when there is nothing
   * to take back, or while another command is in flight.
   */
  undo: () => void;
  /** Resolves a conflict toward one of `view.choices`. */
  choose: (ref: string) => void;
  goDirection: () => void;
  goRead: () => void;
  goYear: () => void;
  /** Opens the Pulse capture sheet. Must be called from the user's gesture. */
  capture: () => void;
}

/** Everything the scene needs. */
export interface NowModel {
  view: NowViewModel;
  commands: NowCommands;
  /** What tapping a light shows. Computed on demand. */
  lightDetail: (area: Area) => LightDetail | null;
  /** What tapping the heading shows. */
  explain: () => Explanation | null;
  /** The five areas' habits: today's circles, their months, and the four things that can be said about a day. */
  habits: HabitsPort;
}

const nobody = () => undefined;
const nowhere = () => Promise.reject(new Error('There are no habits to write to.'));

/** Habits where there are none: a scene with no store behind it, and the first moments of one that has. */
export const NO_HABITS: HabitsPort = {
  summaries: () => [],
  month: () => null,
  check: nowhere,
  uncheck: nowhere,
  markMissed: nowhere,
  retract: nowhere,
  subscribe: () => nobody,
};

/**
 * Beam heights per state. The reference's heights were illustrative; these are
 * the stable bands that replace them, and the two ends of what a level can
 * draw. No state is drawn as a failure: unknown still has a visible, beautiful
 * light.
 */
export const LIGHT_BANDS: Readonly<Record<LightState, number>> = {
  unknown: 42,
  some: 58,
  attention: 70,
  enough: 84,
};

/** The state in words, for accessible names and sheets. */
export const LIGHT_STATE_WORDS: Readonly<Record<LightState, string>> = {
  unknown: 'nothing recorded yet',
  some: 'some evidence this week',
  enough: 'enough for now',
  attention: 'needs attention',
};
