/**
 * A made-up owner, and the notes a made-up reader has read. Tests only; nothing
 * in the app imports this file.
 *
 * Nobody here exists. The owner keeps a boatyard on an island that is not on a
 * map, and every habit, name and day is invented.
 *
 * The readings are written out by hand, the way a provider would be expected to
 * answer. They show what this app does with such an answer. They are not
 * evidence that any real service would give it.
 */

import { DEFAULT_AREA_LABELS } from '../direction/types';
import type { Goal, Profile } from '../direction/types';
import type { HabitDay } from '../direction/habitTypes';
import { WHOLE_MORNING } from './contract';
import type { InterpretationReply, InterpretationRequest } from './contract';
import { askAbout } from './request';
import type { Asked, SavedNote } from './request';

export const ZONE = 'Pacific/Auckland';
/** A Thursday. 09:40 on the 14th in Auckland, and still the 13th in UTC. */
export const AT = '2027-01-13T20:40:00.000Z';
export const TODAY = '2027-01-14';
export const YESTERDAY = '2027-01-13';
export const TOMORROW = '2027-01-15';
export const MONDAY = '2027-01-11';

const from = { source: 'import' as const, atMs: Date.parse('2026-12-28T00:00:00.000Z') };

export function goal(over: Partial<Goal> & Pick<Goal, 'id'>): Goal {
  return {
    area: 'health',
    kind: 'wish',
    text: over.id,
    active: true,
    scope: 'device',
    provenance: from,
    ...over,
  };
}

const direct = { manual: true, pulse: 'direct' as const };
const ask = { manual: true, pulse: 'ask' as const };

export const GOALS: readonly Goal[] = [
  goal({ id: 'swim', name: 'Swim', text: 'In the harbour most weeks', aliases: ['the harbour'], cadence: { count: 3, per: 'week', unit: 'days' }, sources: direct }),
  goal({ id: 'walk', name: 'Walk', text: 'Round the point', cadence: { count: 1, per: 'day', unit: 'days' }, sources: direct }),
  goal({ id: 'row', name: 'Rowing', text: 'Out on the water', cadence: { count: 2, per: 'week', unit: 'times' }, sources: direct }),
  goal({ id: 'sleep', name: 'Sleep', text: 'A whole night', measure: { unit: 'hours', atLeast: 7 }, sources: direct }),
  goal({ id: 'breakfast', name: 'Breakfast', text: 'Something hot before work', cadence: { count: 5, per: 'week', unit: 'days' }, sources: direct }),
  goal({ id: 'sweets', name: 'Sweets', kind: 'limit', text: 'Not out of the jar', limit: { max: 1, per: 'week', unit: 'days' }, sources: direct }),
  goal({ id: 'supper', area: 'family', name: 'Supper together', text: 'The long table', cadence: { count: 4, per: 'week', unit: 'days' }, sources: ask }),
  goal({ id: 'knots', area: 'self', name: 'Knots', text: 'One new one', cadence: { count: 1, per: 'week', unit: 'times' }, sources: ask }),
  goal({ id: 'ledger', area: 'work', name: 'Ledger', text: 'Kept up', cadence: { count: 1, per: 'week', unit: 'days' }, sources: { manual: true, pulse: 'off' } }),
  // A habit with nothing to count toward, and a sentence that is not a habit.
  goal({ id: 'sketch', area: 'self', name: 'Sketch', text: 'In the blue book', sources: direct }),
  goal({ id: 'kindness', area: 'family', text: 'Be easier to live with' }),
];

export const MORNING_PARTS = [
  { id: 'orders', label: 'Answer the orders' },
  { id: 'yard', label: 'Open the yard' },
  { id: 'plank', label: 'One good plank' },
];

export function profile(goals: readonly Goal[] = GOALS): Profile {
  return {
    preferences: {
      timeZone: ZONE,
      labels: { ...DEFAULT_AREA_LABELS, work: 'Boatyard' },
      mappings: { domains: {}, activities: {}, calendars: {}, habits: {} },
      workMorning: { enabled: true, window: { startMin: 480, endMin: 750, days: [1, 2, 3, 4, 5] }, parts: MORNING_PARTS },
      openContextFadeDays: 7,
    },
    goals: [...goals],
    contexts: [],
  };
}

export const note = (text: string, over: Partial<SavedNote> = {}): SavedNote => ({ id: 'note-1', text, at: AT, ...over });

export function asked(text: string, goals: readonly Goal[] = GOALS, over: Partial<SavedNote> = {}): Asked {
  const found = askAbout(note(text, over), profile(goals));
  if (found === null) throw new Error('that note cannot be asked about');
  return found;
}

// ============================================================================
// What a reader answers, in the shape it has to answer in
// ============================================================================

type Extent = { extent: 'day' | 'every-day' | 'unstated'; from: string | null; to: string | null };

export const on = (day: string): Extent => ({ extent: 'day', from: day, to: null });
export const each = (first: string, last: string): Extent => ({ extent: 'every-day', from: first, to: last });
export const unstated: Extent = { extent: 'unstated', from: null, to: null };

export type ObservationOnWire = {
  goalId: string;
  alsoPossible: string[];
  state: string;
  basis: string;
  when: unknown;
  times: number | null;
  amount: unknown;
  wording: string;
};

export function did(goalId: string, when: Extent, wording: string, over: Partial<ObservationOnWire> = {}): ObservationOnWire {
  return { goalId, alsoPossible: [], state: 'done', basis: 'stated', when, times: null, amount: null, wording, ...over };
}

export function didNot(goalId: string, when: Extent, wording: string, over: Partial<ObservationOnWire> = {}): ObservationOnWire {
  return did(goalId, when, wording, { state: 'not-done', ...over });
}

export type ReadingOnWire = {
  observations: unknown[];
  intentions: unknown[];
  morning: unknown[];
  contexts: unknown[];
  commitments: unknown[];
};

export function reading(over: Partial<ReadingOnWire> = {}): ReadingOnWire {
  return { observations: [], intentions: [], morning: [], contexts: [], commitments: [], ...over };
}

export function reply(
  request: Pick<InterpretationRequest, 'noteId' | 'revision'>,
  over: Partial<ReadingOnWire> = {}
): InterpretationReply {
  return { noteId: request.noteId, revision: request.revision, reading: reading(over) };
}

// ── The notes the tests are about ───────────────────────────────────────────

/** Two things done on two days, and one that has not happened. */
export const SWAM_WALKED_MIGHT = 'I swam yesterday, walked today and might swim tomorrow';
export const swamWalkedMight = {
  observations: [did('swim', on(YESTERDAY), 'swam yesterday'), did('walk', on(TODAY), 'walked today')],
  intentions: [{ goalId: 'swim', when: on(TOMORROW), wording: 'might swim tomorrow' }],
};

/** The same two things, and neither done. */
export const DID_NEITHER = 'I did neither today';
export const didNeither = {
  observations: [didNot('swim', on(TODAY), 'did neither today'), didNot('walk', on(TODAY), 'did neither today')],
};

/** Five different facts in one breath: an amount, a session, a morning, a meal and a clear week so far. */
export const FIVE_FACTS =
  'Seven and a half hours asleep, out rowing after that, the whole boatyard morning cleared by lunch, two eggs and porridge somewhere in between, and no sweets at all this week';
export const fiveFacts = {
  observations: [
    did('sleep', on(TODAY), 'Seven and a half hours asleep', { amount: { value: 7.5, unit: 'hours', quality: 'stated', total: true } }),
    did('row', on(TODAY), 'out rowing after that'),
    did('breakfast', on(TODAY), 'two eggs and porridge somewhere in between'),
    didNot('sweets', each(MONDAY, TODAY), 'no sweets at all this week'),
  ],
  morning: [{ partIds: [WHOLE_MORNING], day: TODAY, wording: 'the whole boatyard morning cleared by lunch' }],
};

// ============================================================================
// What already stands
// ============================================================================

/** A day the owner checked by hand. */
export function checkedByHand(goalId: string, day: string): { goalId: string; day: HabitDay } {
  return {
    goalId,
    day: {
      day,
      status: 'confirmed',
      times: 1,
      checkedByHand: true,
      sources: [{ source: 'manual', observationId: `m:${goalId}:${day}`, label: 'You checked it', atMs: Date.parse(AT) - 60_000 }],
    },
  };
}
