/**
 * Invented habits, for the harness and the tests.
 *
 * Nobody's routine: a harbour town, a lantern workshop and a family that reads
 * at breakfast. Two sets. `ordinary` is an afternoon as it would be lived with;
 * `everyState` is one light holding every status and every shape of run at
 * once, which no real one should.
 */

import { UNIT_DAYS, UNIT_TIMES } from '../../direction/habitTypes';
import type { Area, WorkMorning } from '../../direction/types';
import { WORK_MORNING_ID } from '../../direction';
import { byHand, byNote, byOldChecklist, clearByHand, daysFrom, happenedByHand } from './habitFixture';
import type { FixtureGoal, HabitFixtureOptions, Said } from './habitFixture';

/** The day the other fixtures are set on: Tuesday 12 January 2027. */
export const TUESDAY = '2027-01-12';

const WEEKDAYS = [1, 2, 3, 4, 5];

const GOALS: FixtureGoal[] = [
  // ── Health: a daily one, a weekly one, one with days off, one that stopped ──
  {
    id: 'walk',
    area: 'health',
    title: 'Walk after supper',
    importance: 'essential',
    cadenceWords: 'Every day',
    per: 'day',
    unit: UNIT_DAYS,
    of: 1,
  },
  {
    id: 'swim',
    area: 'health',
    title: 'Harbour swim',
    cadenceWords: '3 a week',
    per: 'week',
    unit: UNIT_TIMES,
    of: 3,
  },
  {
    id: 'stretch',
    area: 'health',
    title: 'Stretch',
    importance: 'nice',
    cadenceWords: 'Every weekday',
    per: 'day',
    unit: UNIT_DAYS,
    of: 1,
    asked: WEEKDAYS,
  },
  {
    id: 'lights-out',
    area: 'health',
    title: 'Lights out by eleven',
    cadenceWords: 'Every day',
    per: 'day',
    unit: UNIT_DAYS,
    of: 1,
  },
  // ── Work ────────────────────────────────────────────────────────────────
  {
    id: 'replies',
    area: 'work',
    title: 'Answer the lantern orders',
    cadenceWords: 'Every weekday',
    per: 'day',
    unit: UNIT_DAYS,
    of: 1,
    asked: WEEKDAYS,
  },
  {
    id: 'late',
    area: 'work',
    title: 'Late nights at the bench',
    kind: 'ceiling',
    cadenceWords: 'At most 2 days a week',
    per: 'week',
    unit: UNIT_DAYS,
    of: 2,
  },
  // ── Family: one a note has already said, and one that is not today's ─────
  {
    id: 'breakfast',
    area: 'family',
    title: 'Breakfast together',
    importance: 'essential',
    cadenceWords: '5 days a week',
    per: 'week',
    unit: UNIT_DAYS,
    of: 5,
  },
  {
    id: 'long-table',
    area: 'family',
    title: 'Supper at the long table',
    cadenceWords: 'Every Sunday',
    per: 'week',
    unit: UNIT_DAYS,
    of: 1,
    asked: [7],
  },
  // ── Build: an outcome, something counted by the month, and the commonest
  //    habit there is: one with no number at all, ticked when it happens ─────
  { id: 'drawings', area: 'build', title: 'Send the kite drawings', kind: 'outcome' },
  {
    id: 'workshop',
    area: 'build',
    title: 'An evening in the workshop',
    importance: 'nice',
    cadenceWords: '6 a month',
    per: 'month',
    unit: UNIT_TIMES,
    of: 6,
  },
  { id: 'kite', area: 'build', title: 'Out with the kite', kind: 'qualitative' },
];

/**
 * The sentences that are not habits, which the engine hands over beside them.
 * Self has two and no habit at all.
 */
export const SENTENCES: Partial<Record<Area, { goalId: string; text: string }[]>> = {
  health: [{ goalId: 'gently', text: 'Move most days, gently.' }],
  self: [
    { goalId: 'slowly', text: 'An hour a day that belongs to nobody.' },
    { goalId: 'curious', text: 'Follow one thing further than it is useful.' },
  ],
};

/** What the year is for, in each of the five. Self has this and no habit, which is a whole sheet. */
export const INTENTIONS: Record<Area, string> = {
  health: 'Strong enough to row across the bay in August',
  work: 'Fewer lanterns, and better ones',
  family: 'Be at the table, not just near it',
  build: 'One kite that flies in any wind',
  self: 'Keep a corner of each week for wandering',
};

const SWIMS = [
  '2026-12-07', '2026-12-09', '2026-12-12',
  '2026-12-14', '2026-12-16', '2026-12-19',
  '2026-12-21', '2026-12-23', '2026-12-27',
  '2026-12-28', '2026-12-30', '2027-01-02',
  '2027-01-04', '2027-01-09',
];

const SAID: Said[] = [
  ...daysFrom('2026-12-03', '2026-12-20').map(day => byHand('walk', day)),
  ...daysFrom('2027-01-01', '2027-01-11').map(day => byHand('walk', day)),
  ...SWIMS.map(day => byHand('swim', day)),
  byNote('swim', '2027-01-06', '07:50', 'swam before work and again at lunch', { times: 2 }),
  byNote('swim', '2027-01-11', '07:35', 'twenty lengths, cold and very good'),
  ...['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-08', '2027-01-11'].map(
    day => byHand('stretch', day)
  ),
  byHand('stretch', '2027-01-07', 'missed'),
  ...daysFrom('2026-12-18', '2027-01-09').map(day => byHand('lights-out', day)),
  ...['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07'].map(day => byOldChecklist('replies', day)),
  ...['2027-01-08', '2027-01-11'].map(day => byHand('replies', day)),
  ...daysFrom('2027-01-02', '2027-01-07').map(day => clearByHand('late', day)),
  happenedByHand('late', '2027-01-08'),
  ...['2027-01-09', '2027-01-10', '2027-01-11'].map(day => clearByHand('late', day)),
  ...['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-08', '2027-01-10', '2027-01-11'].map(day => byHand('breakfast', day)),
  byNote('breakfast', '2027-01-12', '08:14', 'pancakes, all of us, and the last chapter'),
  ...['2026-12-20', '2026-12-27', '2027-01-03', '2027-01-10'].map(day => byHand('long-table', day)),
  ...['2026-12-02', '2026-12-05', '2026-12-09', '2026-12-15', '2026-12-22', '2026-12-29', '2027-01-05', '2027-01-08'].map(day =>
    byHand('workshop', day)
  ),
  ...['2026-12-31', '2027-01-03', '2027-01-10', '2027-01-11'].map(day => byHand('kite', day)),
];

export const ORDINARY: HabitFixtureOptions = { today: TUESDAY, goals: GOALS, said: SAID };

/** The work morning's lens, and the row it makes: three parts, working days, until two. */
export const LENS: WorkMorning = {
  enabled: true,
  window: { startMin: 540, endMin: 840, days: WEEKDAYS },
  parts: [
    { id: 'orders', label: 'Orders that cannot wait' },
    { id: 'crew', label: 'A word with the crew' },
    { id: 'lantern', label: 'One lantern, finished' },
  ],
};

const MORNING: FixtureGoal = {
  id: WORK_MORNING_ID,
  area: 'work',
  title: 'The work morning',
  kind: 'outcome',
  cadenceWords: 'By 14:00 on weekdays',
  asked: WEEKDAYS,
};

/** The ordinary set, for somebody who keeps a work morning. */
export const WITH_MORNING: HabitFixtureOptions = {
  ...ORDINARY,
  goals: [MORNING, ...GOALS],
  said: [
    ...SAID,
    ...['2026-12-21', '2026-12-22', '2026-12-23', '2027-01-04', '2027-01-05', '2027-01-07', '2027-01-08', '2027-01-11'].map(day =>
      byHand(WORK_MORNING_ID, day, 'done', 'You said it was covered')
    ),
  ],
};

// ============================================================================
// Every state at once
// ============================================================================

const daily = (id: string, title: string, more: Partial<FixtureGoal> = {}): FixtureGoal => ({
  id,
  area: 'health',
  title,
  cadenceWords: 'Every day',
  per: 'day',
  unit: UNIT_DAYS,
  of: 1,
  ...more,
});

export const EVERY_STATE: HabitFixtureOptions = {
  today: TUESDAY,
  goals: [
    daily('blank', 'Nothing recorded yet'),
    daily('hand', 'Checked by hand'),
    daily('note', 'Only a note says so'),
    daily('both', 'A tap and a note'),
    daily('two-notes', 'Two notes say so'),
    daily('not-done', 'Said not done'),
    daily('day-off', 'Not asked on a Tuesday', { asked: [1, 3, 5], cadenceWords: 'Mondays, Wednesdays and Fridays' }),
    daily('said-off', 'Excused by a note'),
    daily('connected', 'Counted somewhere else', { manual: false }),
    daily('measured', 'Two hours at the loom', { unit: 'hours', of: 2, cadenceWords: 'At least 2 hours a day' }),
    daily('partly', 'Half an hour at the tiller', { unit: 'minutes', of: 30, cadenceWords: 'At least 30 minutes a day' }),
    daily('long', 'Write to one of the cousins, or call, and ask how the boat and the new kitchen are coming along'),
    daily('ceiling-blank', 'Two coffees at most', { kind: 'ceiling', cadenceWords: 'At most 2 a day', of: 2 }),
    daily('ceiling-clear', 'No buns from the harbour stall', { kind: 'ceiling', cadenceWords: 'Not on any day', of: 0 }),
    daily('ceiling-clear-note', 'No letters after ten', { kind: 'ceiling', cadenceWords: 'Not on any day', of: 0 }),
    daily('ceiling-once', 'Late nights at the bench', {
      kind: 'ceiling',
      per: 'week',
      of: 2,
      cadenceWords: 'At most 2 days a week',
    }),
    daily('ceiling-once-note', 'Quarrels about the ferry', { kind: 'ceiling', cadenceWords: 'Not on any day', of: 0 }),
    daily('outcome', 'Book the ferry', { kind: 'outcome', cadenceWords: null }),
    daily('plain', 'Ticked when it happens', { kind: 'qualitative', cadenceWords: null }),
    daily('broken', 'A run that was broken'),
    daily('stopped', 'A run that stopped at a gap'),
    daily('started', 'Begun again after a gap'),
    daily('weeks', 'Six weeks in a row', { per: 'week', unit: UNIT_DAYS, of: 2, cadenceWords: '2 days a week' }),
    daily('months', 'Three months in a row', { per: 'month', unit: UNIT_DAYS, of: 2, cadenceWords: '2 days a month' }),
  ],
  partly: {
    [`partly ${TUESDAY}`]: { have: 20, of: 30, unit: 'minutes' },
    'partly 2027-01-08': { have: 10, of: 30, unit: 'minutes' },
  },
  said: [
    byHand('hand', TUESDAY),
    byNote('note', TUESDAY, '08:14', 'swam at the harbour pool before work'),
    byHand('both', TUESDAY),
    byNote('both', TUESDAY, '08:14', 'swam at the harbour pool before work'),
    byNote('two-notes', TUESDAY, '08:14', 'swam at the harbour pool before work'),
    byNote('two-notes', TUESDAY, '12:30', 'that swim was the best part of the day', { id: 'p:note-second:two-notes:2027-01-12' }),
    byHand('not-done', TUESDAY, 'missed'),
    byNote('said-off', TUESDAY, '09:02', 'resting the knee today', { state: 'excused' }),
    byNote('connected', TUESDAY, '06:58', '', { source: 'connected', label: 'From the step counter', wording: undefined }),
    byNote('measured', TUESDAY, '07:10', 'about an hour and a half at the loom', {
      amount: { value: 1.5, unit: 'hours', quality: 'estimated' },
    }),
    ...daysFrom('2027-01-04', TUESDAY).map(day => clearByHand('ceiling-clear', day)),
    byNote('ceiling-clear-note', TUESDAY, '08:14', 'put the pen down at ten and slept', { state: 'missed' }),
    happenedByHand('ceiling-once', TUESDAY),
    happenedByHand('ceiling-once', '2027-01-08'),
    ...['2027-01-09', '2027-01-10', '2027-01-11'].map(day => clearByHand('ceiling-once', day)),
    byNote('ceiling-once-note', TUESDAY, '08:14', 'we argued about the ferry again'),
    ...['2027-01-10', '2027-01-11', TUESDAY].map(day => byHand('plain', day)),
    byHand('outcome', TUESDAY),
    ...daysFrom('2026-12-20', '2027-01-07').map(day => byHand('broken', day)),
    byHand('broken', '2027-01-08', 'missed'),
    ...daysFrom('2027-01-09', '2027-01-11').map(day => byHand('broken', day)),
    ...daysFrom('2026-12-18', '2027-01-09').map(day => byHand('stopped', day)),
    ...daysFrom('2026-12-18', '2027-01-09').map(day => byHand('started', day)),
    byHand('started', TUESDAY),
    ...['2026-12-01', '2026-12-04', '2026-12-08', '2026-12-10', '2026-12-15', '2026-12-18', '2026-12-22', '2026-12-26', '2026-12-29', '2027-01-02', '2027-01-04', '2027-01-07'].map(
      day => byHand('weeks', day)
    ),
    ...['2026-10-04', '2026-10-20', '2026-11-08', '2026-11-22', '2026-12-06', '2026-12-13', '2027-01-03'].map(day => byHand('months', day)),
  ],
};
