/**
 * Fictional models for the Now harness and the scene's tests.
 *
 * Every person, project and plan here is invented. `reference` carries the
 * review specimen's own neutral sample text and beam heights, so that a
 * photograph of the scene can be compared with a photograph of the specimen.
 *
 * Development and test only: nothing in the app imports this file.
 */

import { AREAS, AREA_COLORS, DEFAULT_AREA_LABELS } from '../../direction/types';
import type { Area, DayCell, Explanation, LightDetail, LightState } from '../../direction/types';
import type { AgendaRowVM, LightVM, NowViewModel } from '../viewModel';
import { LIGHT_BANDS, LIGHT_STATE_WORDS } from '../viewModel';
import type { HabitFixtureOptions } from './habitFixture';
import { EVERY_STATE, INTENTIONS, ORDINARY, SENTENCES } from './habitScenarios';

/** The specimen's separator: a dot with a hard space either side of it, inside ordinary ones. */
const DOT = ' \u00a0·\u00a0 ';

export interface Fixture {
  view: NowViewModel;
  /** What the view becomes when its action is taken, for scenarios where one is. */
  after?: NowViewModel;
  /** And when the earlier one is taken back. */
  takenBack?: NowViewModel;
  explain: Explanation | null;
  lightDetail: (area: Area) => LightDetail | null;
  /** The five areas' habits, where the scenario has any. Made into a port by whoever draws it, so that no two share one. */
  habits?: HabitFixtureOptions;
}

function light(area: Area, state: LightState, tall: number = LIGHT_BANDS[state], label?: string): LightVM {
  const name = label ?? DEFAULT_AREA_LABELS[area];
  return {
    area,
    label: name,
    color: AREA_COLORS[area],
    state,
    tall,
    ariaLabel: `${name}, ${LIGHT_STATE_WORDS[state]}`,
  };
}

function row(
  ref: string,
  time: string,
  title: string,
  area: Area | null,
  icon: AgendaRowVM['icon'],
  more: Partial<AgendaRowVM> = {}
): AgendaRowVM {
  return { ref, time, title, fullTitle: title, area, icon, isNext: false, ongoing: false, interval: null, ...more };
}

const REFERENCE_LIGHTS: LightVM[] = [
  light('health', 'some', 56),
  light('work', 'enough', 84),
  light('family', 'attention', 69),
  light('build', 'attention', 74),
  light('self', 'unknown', 42),
];

const REFERENCE: NowViewModel = {
  ready: true,
  dateLabel: 'Tuesday, 12 January',
  headline: 'Project sign-off',
  caption: `20 min${DOT}Due by 17:00`,
  choices: [],
  pill: {
    time: '16:00',
    text: 'Gym · in 1h 45m',
    ariaLabel: '16:00 Gym, in 1 hour 45 minutes. Expand Field Journal',
  },
  agenda: [
    row('cal:gym', '16:00', 'Gym', 'health', 'dumbbell', { isNext: true, interval: 'In 1h 45m' }),
    row('cal:call', '17:30', 'Team call', 'work', 'phone'),
    row('cal:home', '19:00', 'Home', 'family', 'house'),
  ],
  allDay: [],
  calendarNote: null,
  lights: REFERENCE_LIGHTS,
  action: { kind: 'complete', ariaLabel: 'Mark Project sign-off done' },
  earlierUndo: null,
  backupFailing: false,
};

const DONE: NowViewModel = {
  ...REFERENCE,
  headline: 'Open until 16:00',
  caption: `Project sorted${DOT}Gym in 1h 45m`,
  action: { kind: 'undo', ariaLabel: 'Undo Project sign-off' },
  earlierUndo: null,
};

/** One thing done, and the next already in its place: the first can still be taken back. */
const SECOND: NowViewModel = {
  ...REFERENCE,
  headline: 'Harbour survey',
  caption: `30 min${DOT}Due by 18:00`,
  action: { kind: 'complete', ariaLabel: 'Mark Harbour survey done' },
  earlierUndo: { label: 'Undo Seed list', ariaLabel: 'Undo Seed list' },
};

const SEED_LIST: NowViewModel = {
  ...REFERENCE,
  headline: 'Seed list',
  caption: `15 min${DOT}Due by 17:00`,
  action: { kind: 'complete', ariaLabel: 'Mark Seed list done' },
};

const NEUTRAL: NowViewModel = {
  ready: true,
  dateLabel: 'Tuesday, 12 January',
  headline: 'Today',
  caption: null,
  choices: [],
  pill: { time: null, text: 'Today', ariaLabel: 'Today. Expand Field Journal' },
  agenda: [],
  allDay: [],
  calendarNote: 'calendar not connected',
  lights: AREAS.map(area => light(area, 'unknown')),
  action: null,
  earlierUndo: null,
  backupFailing: false,
};

const LONG: NowViewModel = {
  ...REFERENCE,
  headline: 'Agree the orchard survey wording with Priyanka',
  caption: `45 min${DOT}Due by 17:00${DOT}Before the printers close`,
  pill: {
    time: '15:20',
    text: 'Harbour society planning · in 1h 5m',
    ariaLabel: '15:20 Harbour society planning, in 1 hour 5 minutes. Expand Field Journal',
  },
  agenda: [
    row('cal:1', '15:20', 'Harbour society planning…', 'work', 'phone', {
      fullTitle: 'Harbour society planning, spring lanterns and the ferry timetable',
      isNext: true,
      interval: 'In 1h 5m',
    }),
    row('cal:2', '16:00', 'Gym', 'health', 'dumbbell'),
    row('cal:3', '16:45', 'Collect the kite from the repair shop by the pier', 'family', 'clock'),
    row('cal:4', '17:30', 'Team call', 'work', 'phone'),
    row('cal:5', '18:15', 'Glue the second lantern', 'build', 'hammer'),
    row('cal:6', '19:00', 'Home', 'family', 'house'),
    row('cal:7', '20:30', 'Coffee with the neighbours', 'self', 'coffee'),
    row('cal:8', '21:15', 'Read the last chapter of the lighthouse book…', null, 'clock', {
      fullTitle: 'Read the last chapter of the lighthouse book before it goes back to the library',
    }),
  ],
  allDay: ['Visitors staying', 'Library books due'],
  calendarNote: 'calendar last synced 3 hours ago',
};

const CONFLICT: NowViewModel = {
  ...REFERENCE,
  headline: 'Two things at 17:00',
  caption: 'Only one of them fits',
  choices: [
    { ref: 'tower:signoff', title: 'Project sign-off' },
    { ref: 'tower:kite', title: 'Collect the kite before the shop shuts' },
  ],
  action: null,
  earlierUndo: null,
};

const BACKUP_FAILING: NowViewModel = { ...REFERENCE, backupFailing: true };

const WAITING: NowViewModel = {
  ...NEUTRAL,
  ready: false,
  dateLabel: '',
  headline: '',
  calendarNote: null,
};

// ── What is one tap deeper ──────────────────────────────────────────────────

const EXPLAIN: Explanation = {
  reason: 'Project sign-off is due by 17:00 and fits before Gym at 16:00.',
  confidence: 'verified',
  refs: [
    { ref: 'tower:signoff', label: 'Project sign-off, due 17:00', day: '2027-01-12', kind: 'commitment' },
    { ref: 'cal:gym', label: 'Gym at 16:00', day: '2027-01-12', kind: 'anchor' },
    { ref: 'pulse:brief', label: 'Draft ready, team briefed', day: '2027-01-11', kind: 'reported' },
  ],
  influences: [
    { contextId: 'ctx:study', label: 'Evening study', through: '2027-01-29', source: 'direction' },
    { contextId: 'ctx:guests', label: 'Visitors staying', source: 'pulse' },
  ],
};

/** `count` local days ending on Tuesday 12 January 2027, oldest first. */
function daysBack(count: number, states: DayCell['state'][]): DayCell[] {
  return Array.from({ length: count }, (_, index) => {
    const at = new Date(Date.UTC(2027, 0, 12) - (count - 1 - index) * 86_400_000);
    const day = at.toISOString().slice(0, 10);
    const state = states[index % states.length];
    return { day, state, refs: state === 'none' ? [] : [`demo:${day}`] };
  });
}

function detailFor(area: Area): LightDetail {
  const shown = REFERENCE_LIGHTS.find(entry => entry.area === area) ?? REFERENCE_LIGHTS[0];
  if (area === 'self') {
    return {
      area,
      label: shown.label,
      state: 'unknown',
      account: 'Nothing recorded for Self this week.',
      week: daysBack(7, ['none']),
      month: daysBack(28, ['none']),
      comparison: null,
      sources: [],
    };
  }
  return {
    area,
    label: shown.label,
    state: shown.state,
    account: 'Two sessions this week, and one more on the calendar for 16:00.',
    reason: { ref: 'pulse:swim', label: 'Swam at the harbour pool', day: '2027-01-10', kind: 'reported' },
    direction: { text: 'Move most days, gently.', goalId: 'goal:move' },
    week: daysBack(7, ['some', 'none', 'none', 'some', 'none', 'none', 'planned']),
    month: daysBack(28, ['some', 'none', 'none', 'some', 'none', 'some', 'none']),
    comparison: 'Two days this week, three in each of the two weeks before.',
    intention: { text: 'Walk the whole coast path by autumn.', year: 2027, goalId: 'goal:coast' },
    sources: [
      { ref: 'cal:gym', label: 'Gym at 16:00', day: '2027-01-12', kind: 'planned' },
      { ref: 'pulse:swim', label: 'Swam at the harbour pool', day: '2027-01-10', kind: 'reported' },
      { ref: 'habit:stretch', label: 'Stretching', day: '2027-01-07', kind: 'confirmed' },
    ],
  };
}

const nothing = () => null;

/** The same detail, with the owner's own sentences beside it where the fixture has some. */
function detailWithSentences(area: Area): LightDetail {
  const sentences = SENTENCES[area];
  return sentences === undefined ? detailFor(area) : Object.assign(detailFor(area), { sentences });
}

/** The same afternoon, lived in: habits in four of the five lights, and nothing owed in any of them. */
const LIVED_IN: NowViewModel = {
  ...REFERENCE,
  lights: [
    light('health', 'some'),
    light('work', 'some'),
    light('family', 'enough'),
    light('build', 'attention'),
    light('self', 'unknown'),
  ],
};

/** And with what the year is for. */
function detailWithIntention(area: Area): LightDetail {
  return { ...detailWithSentences(area), sentences: area === 'self' ? [] : SENTENCES[area], intention: { text: INTENTIONS[area], year: 2027, goalId: `year-${area}` } };
}

export const FIXTURES = {
  reference: { view: REFERENCE, after: DONE, explain: EXPLAIN, lightDetail: detailFor },
  done: { view: DONE, after: REFERENCE, explain: EXPLAIN, lightDetail: detailFor },
  second: { view: SECOND, takenBack: SEED_LIST, explain: EXPLAIN, lightDetail: detailFor },
  neutral: { view: NEUTRAL, explain: null, lightDetail: nothing },
  waiting: { view: WAITING, explain: null, lightDetail: nothing },
  long: { view: LONG, after: DONE, explain: EXPLAIN, lightDetail: detailFor },
  conflict: { view: CONFLICT, explain: EXPLAIN, lightDetail: detailFor },
  'backup-failing': { view: BACKUP_FAILING, after: DONE, explain: EXPLAIN, lightDetail: detailFor },
  habits: { view: LIVED_IN, after: DONE, explain: EXPLAIN, lightDetail: detailWithSentences, habits: ORDINARY },
  intentions: { view: LIVED_IN, after: DONE, explain: EXPLAIN, lightDetail: detailWithIntention, habits: ORDINARY },
  'habit-states': { view: LIVED_IN, after: DONE, explain: EXPLAIN, lightDetail: detailWithSentences, habits: EVERY_STATE },
} as const satisfies Record<string, Fixture>;

export type Scenario = keyof typeof FIXTURES;

export function isScenario(value: string | null): value is Scenario {
  return value !== null && Object.hasOwn(FIXTURES, value);
}
