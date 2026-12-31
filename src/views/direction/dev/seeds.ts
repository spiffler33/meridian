/**
 * Four fictional people-shaped states to look at the screen in.
 *
 * Invented from end to end: no name, employer, routine or date in here belongs
 * to anyone. Shared by the dev harness and the tests, and imported by nothing
 * the app ships.
 */

import type { Commitment, WorkMorning } from '../../../direction/types';
import type { FakeSeed } from '../fakeGateway';
import { seedContext, seedGoal } from '../fakeGateway';

const ZONE = 'Asia/Singapore';

const at = (local: string) => Date.parse(`${local}+08:00`);

export const LANTERN_MORNING: WorkMorning = {
  enabled: true,
  window: { startMin: 9 * 60, endMin: 12 * 60 + 30, days: [1, 2, 3, 4, 5] },
  parts: [
    { id: 'replies', label: 'Replies that matter' },
    { id: 'team', label: 'Direction for the team' },
    { id: 'piece', label: 'One real piece of work' },
  ],
};

const GOALS: FakeSeed['goals'] = [
  seedGoal({
    id: 'g-move',
    area: 'health',
    text: 'Move enough to sleep well',
    cadence: { count: 3, per: 'week' },
  }),
  seedGoal({
    id: 'g-coffee',
    area: 'health',
    kind: 'limit',
    text: 'Coffee, and only before lunch',
    limit: { max: 2, per: 'day' },
    scope: 'device',
    provenance: { source: 'import', atMs: at('2027-01-04T09:00:00') },
  }),
  seedGoal({ id: 'g-replies', area: 'work', text: 'Answer what is consequential, then stop' }),
  seedGoal({
    id: 'g-table',
    area: 'family',
    kind: 'wish',
    text: 'Dinner at the table, phones in the drawer',
    cadence: { count: 4, per: 'week' },
    intentionYear: 2027,
  }),
  seedGoal({
    id: 'g-lantern',
    area: 'build',
    kind: 'wish',
    text: 'Finish the paper lantern and hang it somewhere',
    intentionYear: 2027,
  }),
];

/** Due at five, twenty minutes of it, both written down. */
export const SIGN_OFF: Commitment = {
  ref: 'tower:fictional',
  title: 'Project sign-off',
  areas: ['work'],
  status: 'open',
  dueMs: at('2027-01-12T17:00:00'),
  estimateMin: 20,
  pinned: false,
  isEvent: false,
  rev: 'r1',
};

const BREAK = seedContext({
  id: 'c-break',
  label: 'Break with guests',
  heading: 'Time together',
  startDay: '2026-12-31',
  endDay: '2027-01-04',
  zone: ZONE,
  areas: ['family', 'self'],
  effect: 'protect',
  pinned: true,
});

const RELEASE = seedContext({
  id: 'c-release',
  label: 'Lantern release',
  startDay: '2026-12-28',
  endDay: '2027-01-08',
  zone: ZONE,
  areas: ['build'],
  effect: 'emphasise',
  provenance: { source: 'pulse', ref: 'pulse:fictional', atMs: at('2026-12-28T10:00:00') },
});

const STUDY = seedContext({
  id: 'c-study',
  label: 'Evening study',
  startDay: '2026-12-20',
  zone: ZONE,
  areas: ['self'],
  effect: 'emphasise',
  window: { startMin: 19 * 60, endMin: 21 * 60, days: [1, 2, 3, 4, 5] },
  scope: 'device',
  affirmedAtMs: at('2026-12-30T20:00:00'),
});

export const SEEDS = {
  /** A profile nobody has touched. */
  empty: {
    nowMs: at('2027-01-12T14:15:00'),
    timeZone: ZONE,
  },

  /** An ordinary Tuesday afternoon, with things written down. */
  populated: {
    nowMs: at('2027-01-12T14:15:00'),
    timeZone: ZONE,
    labels: { build: 'Making' },
    workMorning: LANTERN_MORNING,
    goals: GOALS,
    commitments: [SIGN_OFF],
    lights: { health: 'some', work: 'enough', family: 'some', build: 'attention' },
    contexts: [
      seedContext({
        id: 'c-quiet',
        label: 'A quieter January',
        startDay: '2027-01-05',
        zone: ZONE,
        areas: ['work'],
        effect: 'ease',
        affirmedAtMs: at('2027-01-09T08:00:00'),
      }),
      { ...STUDY, affirmedAtMs: at('2027-01-08T20:00:00') },
      RELEASE,
    ],
  },

  /** A break running through Monday, with a release inside it and evenings of their own. */
  break: {
    nowMs: at('2027-01-01T08:15:00'),
    timeZone: ZONE,
    goals: GOALS,
    lights: { family: 'some' },
    contexts: [
      BREAK,
      RELEASE,
      STUDY,
      seedContext({
        id: 'c-training',
        label: 'Back to training',
        startDay: '2027-01-05',
        zone: ZONE,
        areas: ['health'],
        effect: 'emphasise',
        affirmedAtMs: at('2026-12-30T08:00:00'),
      }),
      seedContext({
        id: 'c-moving',
        label: 'Moving the workshop',
        startDay: '2026-12-10',
        endDay: '2026-12-29',
        zone: ZONE,
        areas: ['build', 'work'],
        effect: 'ease',
        endedAtMs: at('2026-12-27T18:00:00'),
      }),
    ],
  },

  /** Inside the work-morning window, with nothing said about it yet. */
  morning: {
    nowMs: at('2027-01-12T10:20:00'),
    timeZone: ZONE,
    workMorning: LANTERN_MORNING,
    goals: GOALS,
    lights: { work: 'some' },
  },
} satisfies Record<string, FakeSeed>;

export type SeedName = keyof typeof SEEDS;
