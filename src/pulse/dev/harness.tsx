/**
 * The Pulse harness: the capture sheet on its own, reading notes by way of a
 * stand-in.
 *
 *   /dev/pulse-harness.html?note=five&scale=1.3
 *   /dev/pulse-harness.html?note=off&offers=once
 *
 * `note=off` is the sheet with nothing switched on. `offers=once` is a caller
 * that has nothing more to offer once one thing has been accepted.
 *
 * Type the note it suggests, or any other: whatever is saved is understood as
 * the scenario says, because nothing here reads anything. The goals, the notes
 * and the answers are the made-up ones from `interpret/fixtures.ts`, and the
 * checks and the planning between them are the real ones.
 *
 * Development only. The app never imports it.
 */

import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';

import '../../index.css';
import '../../styles/lakeside.css';
import { AREAS, AREA_COLORS, DEFAULT_AREA_LABELS } from '../../direction/types';
import { planEffects } from '../../interpret/effects';
import type { EffectsInput } from '../../interpret/effects';
import {
  asked,
  checkedByHand,
  did,
  didNot,
  DID_NEITHER,
  didNeither,
  FIVE_FACTS,
  fiveFacts,
  on,
  reply,
  SWAM_WALKED_MIGHT,
  swamWalkedMight,
  TODAY,
  unstated,
  YESTERDAY,
  ZONE,
} from '../../interpret/fixtures';
import type { ReadingOnWire } from '../../interpret/fixtures';
import { validateReply } from '../../interpret/validate';
import type { CaptureSuggestion, Mark, NoteRead, NoteReader, Unread } from '../contract';
import { PulseSheet } from '../PulseSheet';

type Scenario = { text: string; said?: Partial<ReadingOnWire>; around?: Partial<EffectsInput>; why?: Unread; stored?: boolean };

const SCENARIOS: Readonly<Record<string, Scenario>> = {
  five: { text: FIVE_FACTS, said: fiveFacts },
  pair: { text: SWAM_WALKED_MIGHT, said: swamWalkedMight },
  neither: { text: DID_NEITHER, said: didNeither },
  nothing: { text: 'The kettle is on', said: {} },
  ask: {
    text: 'Supper at the long table, and learned the sheet bend',
    said: { observations: [did('supper', on(TODAY), 'supper at the long table'), did('knots', on(TODAY), 'learned the sheet bend', { times: 1 })] },
  },
  which: {
    text: 'Got out on the water, and been swimming a lot lately',
    said: {
      observations: [
        did('row', on(TODAY), 'got out on the water', { alsoPossible: ['swim'] }),
        did('swim', unstated, 'swimming a lot lately'),
        did('sleep', on(TODAY), 'feel rested', { basis: 'implied' }),
      ],
    },
  },
  contradiction: {
    text: DID_NEITHER,
    said: didNeither,
    around: { standing: [checkedByHand('swim', TODAY), checkedByHand('walk', TODAY)] },
  },
  proposals: {
    text: 'Visitors until Monday, signed off the survey, orders and the yard are done, and the oar goes back by five on Monday',
    said: {
      morning: [{ partIds: ['orders', 'yard'], day: TODAY, wording: 'orders and the yard are done' }],
      contexts: [{ label: 'Visitors', from: TODAY, to: '2027-01-18', areas: ['family'], effect: 'protect', wording: 'visitors until Monday' }],
      commitments: [
        { change: 'finished', title: 'the survey', dueDay: null, dueTime: null, wording: 'signed off the survey' },
        { change: 'new', title: 'Return the borrowed oar', dueDay: '2027-01-18', dueTime: '17:00', wording: 'the oar goes back by five on Monday' },
      ],
    },
    around: {
      commitments: [
        { ref: 'tower:survey', title: 'Harbour survey', movable: true },
        { ref: 'tower:paint', title: 'Order the spring paint', movable: true },
      ],
    },
  },
  already: {
    text: 'Swam, slept five hours and had a sweet',
    said: {
      observations: [
        did('swim', on(TODAY), 'swam'),
        did('sleep', on(TODAY), 'slept five hours', { amount: { value: 5, unit: 'hours', quality: 'stated', total: true } }),
        did('sweets', on(YESTERDAY), 'had a sweet'),
        didNot('walk', on(TODAY), 'no walk'),
        did('breakfast', on('2027-01-20'), 'x'),
      ],
    },
    around: { standing: [checkedByHand('swim', TODAY)] },
  },
  offline: { text: 'Swam to the point', why: 'offline' },
  key: { text: 'Swam to the point', why: 'key' },
  full: { text: FIVE_FACTS, said: fiveFacts, stored: false },
  off: { text: 'Swam to the point', why: 'off' },
};

const query = new URLSearchParams(window.location.search);
const scenario = SCENARIOS[query.get('note') ?? 'five'] ?? SCENARIOS.five;
const scale = query.get('scale');
if (scale) document.documentElement.style.setProperty('--lk-scale', scale);

const soon = <T,>(answer: T, ms = 120): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(answer), ms));

/** Answers for the one scenario, through the real checks and the real plan. */
function standIn(): NoteReader | undefined {
  const { text, said = {}, around, why, stored = true } = scenario;
  if (why === 'off') return undefined;
  const { request, goals } = asked(text);
  const answer = validateReply(reply(request, said), request, request.revision);
  const markFor = (goalId: string, state: string, ceiling: boolean): Mark => {
    if (ceiling) return state === 'missed' ? 'check' : 'noted';
    if (goalId === 'sleep' && query.get('note') === 'already') return 'noted';
    return state === 'done' ? 'check' : 'miss';
  };
  const came = (): NoteRead => {
    if (why !== undefined || !answer.ok) return { read: false, why: why ?? 'unusable' };
    const effects = planEffects({
      interpretation: answer.interpretation,
      refused: answer.refused,
      goals,
      standing: [],
      parts: request.morning,
      covered: [],
      commitments: [],
      ...around,
    });
    const marks = Object.fromEntries(effects.recorded.map((one) => [one.id, markFor(one.goalId, one.state, one.counted === 'ceiling')]));
    return { read: true, by: 'a stand-in', zone: ZONE, labels: { ...DEFAULT_AREA_LABELS, work: 'Boatyard' }, effects, stored, marks };
  };
  return {
    isOn: async () => true,
    read: () => soon(came(), Number(query.get('wait') ?? 400)),
    keep: (_, effect) => soon(markFor(effect.goalId, effect.state, effect.counted === 'ceiling')),
    drop: () => soon(undefined),
    overrule: () => soon(() => soon(undefined)),
    carryOut: () => soon(() => soon(undefined)),
  };
}

/** The chips, and word of each one that is accepted. */
const chips = (accepted: () => void): CaptureSuggestion[] => {
  const apply = () => soon(undefined).then(accepted);
  const undo = () => soon(undefined);
  return [
    { id: 'complete', kind: 'complete', label: 'Mark Harbour survey done', apply, undo },
    ...AREAS.map((area): CaptureSuggestion => ({ id: area, kind: 'area', label: DEFAULT_AREA_LABELS[area], color: AREA_COLORS[area], apply, undo })),
  ];
};

function Harness() {
  const [reader] = useState(standIn);
  const [open, setOpen] = useState(true);
  const [spent, setSpent] = useState(false);
  const suggestions = spent ? [] : chips(() => setSpent(query.get('offers') === 'once'));
  return (
    <>
      <p className="lk lk-text">{scenario.text}</p>
      <button type="button" onClick={() => setOpen(true)}>
        Pulse
      </button>
      <PulseSheet open={open} onClose={() => setOpen(false)} suggestions={suggestions} onOpenHistory={() => undefined} reader={reader} />
    </>
  );
}

const root = document.getElementById('root');
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <Harness />
    </StrictMode>
  );
}
