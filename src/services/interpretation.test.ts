/**
 * When a saved note is read, and what is done with the answer.
 *
 * The pulses, the outbox, the fold, the reports and the commitments are real
 * and run on fake-indexeddb. The service that reads notes is a stand-in behind
 * the real client and the real HTTP shape, and it counts: a request is what is
 * paid for, so most of what is claimed here is how many there were. No test
 * here, or anywhere, speaks to a real one.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

const owner = vi.hoisted(() => ({ profile: null as unknown }));
vi.mock('./direction', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./direction')>();
  return { ...actual, getProfile: async () => owner.profile };
});

import type { Area, Goal } from '../direction/types';
import {
  AT,
  did,
  didNot,
  DID_NEITHER,
  didNeither,
  each,
  FIVE_FACTS,
  fiveFacts,
  GOALS,
  MONDAY,
  on,
  profile,
  SWAM_WALKED_MIGHT,
  swamWalkedMight,
  TODAY,
  TOMORROW,
  YESTERDAY,
  ZONE,
} from '../interpret/fixtures';
import type { Effects, HabitEffect, Proposal } from '../interpret/effects';
import { askAbout } from '../interpret/request';
import { revisionOf } from '../interpret/revision';
import { queuedWork } from '../lib/async';
import { closeDb } from '../lib/db';
import { newId, resetSession } from '../lib/entities';
import type { CapturedNote, NoteRead, Unread } from '../pulse/contract';
import { correctPulse, createPulse, createTowerItem, deletePulse, getPulses, getTowerItems } from './data';
import { addAreaReport, getAreaLink, getAreaReports, setAreaLink } from './direction';
import { createNoteReader } from './interpretation';
import type { LiveNoteReader } from './interpretation';
import { memoryHabits, READER_ADDRESS, READER_KEY, READER_URL, standInReader } from './interpretation.fakes';
import type { MemoryHabits, StandInReader } from './interpretation.fakes';
import { chooseInterpreter, clearRelay, none, relay, saveRelay } from './interpretationProviders';

const TUESDAY = '2027-01-12';

let service: StandInReader;
let kept: MemoryHabits;
let reader: LiveNoteReader;
let ripples: string[];
/** Everything that left, wherever it was going. */
let left: string[];

function begin(habits = memoryHabits()): LiveNoteReader {
  kept = habits;
  ripples = [];
  return createNoteReader({
    facts: kept.facts,
    habits: kept.habits,
    ripple: { start: (area: Area, what: string) => ripples.push(`${area} ${what}`), still: (area: Area, what: string) => ripples.push(`no ${area} ${what}`) },
  });
}

const owns = (goals: readonly Goal[]) => {
  owner.profile = profile(goals);
};

/** A note the owner has just saved here. */
async function saved(text: string): Promise<CapturedNote> {
  const { id, at, text: stored } = await createPulse(text, { id: newId(), at: AT });
  return { id, at, text: stored };
}

function came(answer: NoteRead): Extract<NoteRead, { read: true }> {
  if (!answer.read) throw new Error(`the note was not read: ${answer.why}`);
  return answer;
}

async function readAs(text: string, understood: object): Promise<{ note: CapturedNote; effects: Effects }> {
  service.understands(() => understood);
  const note = await saved(text);
  return { note, effects: came(await reader.read(note)).effects };
}

const status = (goalId: string, day = TODAY) => kept.on(goalId, day).status;
/** Long enough for anything already on its way to have arrived. */
const quiet = () => new Promise((resolve) => setTimeout(resolve, 30));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse(AT) + 30_000);
  vi.stubEnv('VITE_INTERPRETER_ORIGIN', READER_ADDRESS);
  resetSession();
  service = standInReader();
  left = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      left.push(String(input));
      return service.handle(String(input), init);
    })
  );
  owns(GOALS);
  reader = begin();
  await saveRelay({ address: READER_ADDRESS, key: READER_KEY });
  await chooseInterpreter(relay);
});

afterEach(async () => {
  reader.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

describe('asking', () => {
  it('does nothing at all until the owner has switched something on', async () => {
    await chooseInterpreter(none);
    expect(await reader.isOn()).toBe(false);
    expect(await reader.read(await saved('swam'))).toEqual({ read: false, why: 'off' });
    expect(left).toEqual([]);
  });

  it.each([
    ['no address', { address: '', key: READER_KEY }],
    ['no key', { address: READER_ADDRESS, key: '' }],
    ['an address this build may not talk to', { address: 'https://elsewhere.example.invalid', key: READER_KEY }],
    ['an address that is more than one', { address: `${READER_ADDRESS}/v1`, key: READER_KEY }],
  ])('and nothing with %s, even switched on', async (_, set) => {
    await saveRelay(set);
    expect(await reader.isOn()).toBe(false);
    expect(await reader.read(await saved('swam'))).toEqual({ read: false, why: 'off' });
    await clearRelay();
    expect(await reader.read(await saved('swam'))).toEqual({ read: false, why: 'off' });
    expect(left).toEqual([]);
  });

  it('sends the note and what the owner calls things, once, to the one address', async () => {
    service.understands(() => swamWalkedMight);
    const note = await saved(SWAM_WALKED_MIGHT);
    expect(await reader.isOn()).toBe(true);
    expect(came(await reader.read(note))).toMatchObject({ by: relay.label, zone: ZONE, stored: true });
    expect(left).toEqual([READER_URL]);
    expect(service.requests).toEqual([askAbout(note, profile())?.request]);
  });

  it('is one request for one wording, however often it is asked for', async () => {
    const out = service.hold();
    const note = await saved('swam');
    const twice = [reader.read(note), reader.read(note)];
    await vi.waitFor(() => expect(left).toHaveLength(1));
    out.answer({ observations: [did('swim', on(TODAY), 'swam')] });
    const [first, second] = await Promise.all(twice);
    expect(second).toBe(first);
    // And once it has answered, the answer is what there is.
    expect(await reader.read(note)).toBe(first);
    await quiet();
    expect(left).toHaveLength(1);
    expect(kept.writes()).toBe(1);
  });

  it('sends nothing for a note that is already gone or already says something else', async () => {
    const gone = await saved('swam');
    await deletePulse(gone.id);
    expect(await reader.read(gone)).toEqual({ read: false, why: 'changed' });
    const old = await saved('swam');
    await correctPulse(old.id, 'walked');
    expect(await reader.read(old)).toEqual({ read: false, why: 'changed' });
    expect(left).toEqual([]);
  });

  it('sends nothing for a note longer than one is ever sent', async () => {
    expect(await reader.read(await saved('a word '.repeat(1_200)))).toEqual({ read: false, why: 'too-long' });
    expect(left).toEqual([]);
  });

  it('counts as work in hand while it is out, so that a new build does not reload over it', async () => {
    const note = await saved('swam');
    const out = service.hold();
    const answer = reader.read(note);
    await vi.waitFor(() => expect(left).toHaveLength(1));
    expect(queuedWork()).toBe(1);
    out.answer({});
    await answer;
    await vi.waitFor(() => expect(queuedWork()).toBe(0));
  });
});

describe('nobody asking', () => {
  /*
   * What an app does by itself: it opens, it is reloaded, a pull lands notes
   * from another device, the clock turns. Each is done here to a device full of
   * notes that were never read, with a provider on and working.
   */
  it('costs nothing: not for history, a reload, a sync, or the passing of a day', async () => {
    for (const text of ['swam', 'walked', 'rowed']) await saved(text);
    for (let time = 0; time < 3; time += 1) {
      resetSession();
      reader.dispose();
      reader = begin();
      await reader.isOn();
      await getPulses();
      vi.setSystemTime(Date.now() + 26 * 3_600_000);
      await quiet();
    }
    expect(left).toEqual([]);
  });

  it('is never followed by a second attempt, whatever went wrong', async () => {
    service.understands(() => 'unavailable');
    const note = await saved('swam');
    expect(await reader.read(note)).toEqual({ read: false, why: 'busy' });
    vi.setSystemTime(Date.now() + 3_600_000);
    await quiet();
    expect(left).toHaveLength(1);
    // The owner's own tap is the only thing that asks again.
    service.understands(() => ({ observations: [did('swim', on(TODAY), 'swam')] }));
    expect((await reader.read(note)).read).toBe(true);
    expect(left).toHaveLength(2);
    expect(status('swim')).toBe('confirmed');
  });
});

describe('an answer that did not come', () => {
  const failing = async (): Promise<Response> => {
    throw new TypeError('Failed to fetch');
  };
  it.each<[string, () => unknown, Unread]>([
    ['the key refused', () => 'unauthorized', 'key'],
    ['the origin refused', () => 'forbidden', 'key'],
    ['no credit', () => 'no_credit', 'credit'],
    ['too many requests', () => 'rate_limited', 'busy'],
    ['a service that is switched off', () => 'disabled', 'busy'],
    ['whatever reads the notes not answering', () => 'no_reading', 'failed'],
    ['a dead connection', failing, 'offline'],
    ['something that is not JSON', async () => new Response('<html>', { status: 200 }), 'failed'],
    ['a server of some other kind', async () => new Response('no', { status: 500 }), 'failed'],
    ['words instead of a reading', async () => Response.json('You had a lovely swim!'), 'unusable'],
    ['an answer about another note', async () => Response.json({ noteId: 'other', revision: 'r1-0', reading: {} }), 'unusable'],
  ])('says which kind it was for %s, and changes nothing', async (_, answer, why) => {
    service.understands(answer as () => object);
    const note = await saved('swam');
    expect(await reader.read(note)).toEqual({ read: false, why });
    expect(left).toHaveLength(1);
    expect(kept.writes()).toBe(0);
    expect(await getPulses()).toEqual([{ id: note.id, text: 'swam', at: AT }]);
  });

  it('is not even sent when the device knows that it is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await reader.read(await saved('swam'))).toEqual({ read: false, why: 'offline' });
    expect(left).toEqual([]);
    vi.restoreAllMocks();
  });
});

describe('two notes from one starting screen', () => {
  it('leave different records behind, and no swim tomorrow', async () => {
    await readAs(SWAM_WALKED_MIGHT, swamWalkedMight);
    expect([status('swim', YESTERDAY), status('swim'), status('swim', TOMORROW), status('walk')]).toEqual([
      'confirmed',
      'unknown',
      'unknown',
      'confirmed',
    ]);

    reader.dispose();
    reader = begin();
    await readAs(DID_NEITHER, didNeither);
    expect([status('swim', YESTERDAY), status('swim'), status('swim', TOMORROW), status('walk')]).toEqual([
      'unknown',
      'missed',
      'unknown',
      'missed',
    ]);
    expect(kept.ids().every((id) => id.startsWith('p:'))).toBe(true);
  });
});

describe('five facts in one breath', () => {
  it('update several records at once, and offer the one that is not a habit', async () => {
    const { note, effects } = await readAs(FIVE_FACTS, fiveFacts);
    expect(left).toHaveLength(1);
    expect(effects.recorded).toHaveLength(4);
    expect([status('sleep'), status('row'), status('breakfast'), status('sweets'), status('sweets', MONDAY)]).toEqual([
      'confirmed',
      'confirmed',
      'confirmed',
      'missed',
      'missed',
    ]);
    expect(kept.facts.recordedFrom(note.id).find((one) => one.goalId === 'sleep')?.amount).toEqual({
      value: 7.5,
      unit: 'hours',
      quality: 'stated',
      total: true,
    });
    // One change for all of it, and nothing said about the morning until the owner does.
    expect(kept.writes()).toBe(1);
    expect(await getAreaReports()).toEqual([]);

    const [morning] = effects.proposals;
    const undo = await reader.carryOut(note, morning, null);
    expect(await getAreaReports()).toMatchObject([{ id: `${note.id}:morning:all`, morningPart: 'all', day: TODAY, sourceRef: `pulse:${note.id}` }]);
    await reader.carryOut(note, morning, null);
    expect(await getAreaReports()).toHaveLength(1);
    await undo();
    expect(await getAreaReports()).toEqual([]);
  });
});

describe('a tap and a report of the same thing', () => {
  const swam = { observations: [did('swim', on(TODAY), 'swam')] };

  it('are one counted day, and the tap is still there when the note is corrected or deleted', async () => {
    await kept.habits.check('swim', TODAY);
    const { note, effects } = await readAs('swam', swam);
    expect(effects.recorded).toMatchObject([{ goalId: 'swim', already: true }]);
    expect(kept.on('swim', TODAY)).toMatchObject({ status: 'confirmed', times: 1, checkedByHand: true });
    expect(kept.on('swim', TODAY).sources).toHaveLength(2);

    const corrected = await correctPulse(note.id, 'walked');
    await vi.waitFor(() => expect(kept.facts.recordedFrom(note.id)).toEqual([]));
    expect(kept.on('swim', TODAY)).toMatchObject({ status: 'confirmed', times: 1 });

    service.understands(() => ({ observations: [did('walk', on(TODAY), 'walked')] }));
    await reader.read(corrected);
    expect(kept.ids()).toEqual([`m:swim:${TODAY}`, `p:${corrected.id}:walk:${TODAY}`]);

    await deletePulse(corrected.id);
    await vi.waitFor(() => expect(kept.ids()).toEqual([`m:swim:${TODAY}`]));
    expect(status('swim')).toBe('confirmed');
    expect(status('walk')).toBe('unknown');
  });

  it('leave the day checked off by the note when the tap is taken back', async () => {
    await kept.habits.check('swim', TODAY);
    await readAs('swam', swam);
    await kept.habits.uncheck('swim', TODAY);
    expect(kept.on('swim', TODAY)).toMatchObject({ status: 'confirmed', checkedByHand: false });
  });

  it('and two notes about it are one day too, each answering only for itself', async () => {
    const first = await readAs('swam', swam);
    const second = await readAs('swam this morning', swam);
    expect(kept.on('swim', TODAY)).toMatchObject({ status: 'confirmed', times: 1 });
    await deletePulse(first.note.id);
    await vi.waitFor(() => expect(kept.facts.recordedFrom(first.note.id)).toEqual([]));
    expect(status('swim')).toBe('confirmed');
    await deletePulse(second.note.id);
    await vi.waitFor(() => expect(status('swim')).toBe('unknown'));
  });
});

describe('an answer that comes late', () => {
  it('about words that have since been corrected changes nothing, and the new words keep theirs', async () => {
    const late = service.hold();
    const old = await saved('swam');
    const answer = reader.read(old);
    await vi.waitFor(() => expect(left).toHaveLength(1));

    const corrected = await correctPulse(old.id, 'walked');
    service.understands(() => ({ observations: [did('walk', on(TODAY), 'walked')] }));
    expect((await reader.read(corrected)).read).toBe(true);

    late.answer({ observations: [did('swim', on(TODAY), 'swam')] });
    expect(await answer).toEqual({ read: false, why: 'changed' });
    await quiet();
    expect(kept.ids()).toEqual([`p:${corrected.id}:walk:${TODAY}`]);
  });

  it('about a note that has been deleted changes nothing, even when it was already on its way in', async () => {
    const late = service.hold();
    const note = await saved('swam');
    const answer = reader.read(note);
    await vi.waitFor(() => expect(left).toHaveLength(1));
    // Both in one breath: the answer is being taken in while the line goes.
    late.answer({ observations: [did('swim', on(TODAY), 'swam')] });
    await Promise.all([answer, deletePulse(note.id)]);
    await quiet();
    expect(kept.ids()).toEqual([]);
  });

  it('is given up on once the note has gone', async () => {
    service.hold();
    const note = await saved('swam');
    const answer = reader.read(note);
    await vi.waitFor(() => expect(left).toHaveLength(1));
    await deletePulse(note.id);
    expect(await answer).toEqual({ read: false, why: 'changed' });
  });

  it('may come after the answer to a later note, and each lands on its own', async () => {
    const late = service.hold();
    const first = await saved('swam');
    const slow = reader.read(first);
    await vi.waitFor(() => expect(left).toHaveLength(1));
    const { note: second } = await readAs('no swim today', { observations: [didNot('walk', on(TODAY), 'no walk')] });
    late.answer({ observations: [did('swim', on(YESTERDAY), 'swam')] });
    expect((await slow).read).toBe(true);
    expect(kept.ids()).toEqual([`p:${first.id}:swim:${YESTERDAY}`, `p:${second.id}:walk:${TODAY}`].sort());
  });
});

describe('a note that was read and held nothing for a habit', () => {
  it('is handed on as just that, so nothing older goes on speaking for it', async () => {
    const applied = vi.spyOn(kept.facts, 'applyFromNote');
    const { note } = await readAs('the kettle is on', {});
    expect(applied.mock.calls).toEqual([[{ pulseId: note.id, revision: revisionOf('the kettle is on'), atMs: Date.parse(AT) }, []]]);
    expect(kept.ids()).toEqual([]);
  });

  it('is no failure the owner has to hear about when it cannot be stored', async () => {
    kept.fail(true);
    expect(came(await reader.read(await saved('the kettle is on'))).stored).toBe(true);
  });
});

describe('a line of the receipt', () => {
  it('can be taken back without touching the others, and put back again', async () => {
    const { note, effects } = await readAs(FIVE_FACTS, fiveFacts);
    const sweets = effects.recorded.find((one) => one.goalId === 'sweets') as HabitEffect;
    await reader.drop(note, sweets);
    expect([status('sweets', MONDAY), status('sweets'), status('sleep'), status('row')]).toEqual(['unknown', 'unknown', 'confirmed', 'confirmed']);
    await reader.keep(note, sweets);
    await reader.keep(note, sweets);
    expect(kept.facts.recordedFrom(note.id)).toHaveLength(7);
    expect(status('sweets', MONDAY)).toBe('missed');
  });

  it('that was taken back on the habit’s own sheet stays taken back when another line changes', async () => {
    const { note, effects } = await readAs(SWAM_WALKED_MIGHT, swamWalkedMight);
    await kept.habits.retract(`p:${note.id}:swim:${YESTERDAY}`);
    await reader.drop(note, effects.recorded[1]);
    expect(kept.ids()).toEqual([]);
  });

  it('is recorded for the habits that are asked about only when the owner says so', async () => {
    const { note, effects } = await readAs('supper at the long table', { observations: [did('supper', on(TODAY), 'supper')] });
    expect(kept.writes()).toBe(0);
    await reader.keep(note, effects.offered[0]);
    expect(status('supper')).toBe('confirmed');
  });

  it('is not recorded for a note that has gone, and taking one back then is already done', async () => {
    const { note, effects } = await readAs('supper, and swam', {
      observations: [did('supper', on(TODAY), 'supper'), did('swim', on(TODAY), 'swam')],
    });
    await deletePulse(note.id);
    await vi.waitFor(() => expect(kept.ids()).toEqual([]));
    await expect(reader.keep(note, effects.offered[0])).rejects.toThrow('the note has changed');
    await reader.drop(note, effects.recorded[0]);
    expect(kept.ids()).toEqual([]);
  });

  it('can be tried again when this device would not store it', async () => {
    kept.fail(true);
    service.understands(() => swamWalkedMight);
    const note = await saved(SWAM_WALKED_MIGHT);
    const answer = came(await reader.read(note));
    expect(answer.stored).toBe(false);
    expect(kept.ids()).toEqual([]);
    expect(ripples).toEqual([]);
    await expect(reader.keep(note, answer.effects.recorded[0])).rejects.toThrow();

    kept.fail(false);
    await reader.keep(note, answer.effects.recorded[0]);
    expect(kept.ids()).toEqual([`p:${note.id}:swim:${YESTERDAY}`]);
    // All without asking anybody to read it a second time.
    expect(left).toHaveLength(1);
  });
});

describe('"did not", over a day already checked off', () => {
  const noSwim = { observations: [didNot('swim', on(TODAY), 'no swim')] };

  async function disputed() {
    const { note, effects } = await readAs('no swim', noSwim);
    if (effects.question?.kind !== 'contradiction') throw new Error('nothing was asked');
    return { note, question: effects.question };
  }

  it('changes nothing until the owner says which', async () => {
    await kept.habits.check('swim', TODAY);
    const before = kept.writes();
    await disputed();
    expect(kept.writes()).toBe(before);
    expect(status('swim')).toBe('confirmed');
  });

  it('records the miss in place of the tap when the owner says so, and can put the tap back', async () => {
    await kept.habits.check('swim', TODAY);
    const { note, question } = await disputed();
    const undo = await reader.overrule(note, question);
    expect(status('swim')).toBe('missed');
    expect(kept.ids()).toEqual([`p:${note.id}:swim:${TODAY}`]);
    await undo?.();
    expect(kept.ids()).toEqual([`m:swim:${TODAY}`]);
    expect(status('swim')).toBe('confirmed');
  });

  it('offers no way back over what another note had said, because that is not this one’s to say again', async () => {
    await readAs('swam', { observations: [did('swim', on(TODAY), 'swam')] });
    const { note, question } = await disputed();
    expect(await reader.overrule(note, question)).toBeNull();
    expect(kept.ids()).toEqual([`p:${note.id}:swim:${TODAY}`]);
  });
});

describe('what was proposed', () => {
  const proposalOf = async (understood: object): Promise<{ note: CapturedNote; proposal: Proposal }> => {
    const { note, effects } = await readAs('a note', understood);
    return { note, proposal: effects.proposals[0] };
  };
  const contexts = async () => (await vi.importActual<typeof import('./direction')>('./direction')).getProfile().then((found) => found.contexts);

  it('a part of the morning reported by hand and by the note is one report', async () => {
    const { note, proposal } = await proposalOf({ morning: [{ partIds: ['orders', 'yard'], day: TODAY, wording: 'orders and yard' }] });
    // As the chip in the same sheet records it.
    await addAreaReport({ id: `${note.id}:morning:orders`, areas: ['work'], morningPart: 'orders', day: TODAY, atMs: Date.now() });
    await reader.carryOut(note, proposal, null);
    expect((await getAreaReports()).map((one) => one.morningPart).sort()).toEqual(['orders', 'yard']);
  });

  it('a stretch of days becomes a context once, in the owner’s journal, and can be taken back', async () => {
    const { note, proposal } = await proposalOf({
      contexts: [{ label: 'Visitors', from: TODAY, to: '2027-01-18', areas: ['family'], effect: 'protect', wording: 'visitors until Monday' }],
    });
    expect(await contexts()).toEqual([]);
    const undo = await reader.carryOut(note, proposal, null);
    await reader.carryOut(note, proposal, null);
    expect(await contexts()).toMatchObject([
      { label: 'Visitors', startDay: TODAY, endDay: '2027-01-18', areas: ['family'], effect: 'protect', strength: 'soft', scope: 'journal', provenance: { source: 'pulse', ref: `pulse:${note.id}` } },
    ]);
    await undo();
    expect(await contexts()).toEqual([]);
    await reader.carryOut(note, proposal, null);
    expect(await contexts()).toHaveLength(1);
  });

  it('something new to do is added once, with the time that was said', async () => {
    const { note, proposal } = await proposalOf({
      commitments: [{ change: 'new', title: 'Return the borrowed oar', dueDay: '2027-01-18', dueTime: '17:00', wording: 'oar back by five on Monday' }],
    });
    const undo = await reader.carryOut(note, proposal, null);
    await reader.carryOut(note, proposal, null);
    const [item, ...more] = await getTowerItems();
    expect(more).toEqual([]);
    expect(item).toMatchObject({ text: 'Return the borrowed oar', expectsBy: '2027-01-18', status: 'active' });
    // Five in the afternoon where the owner is.
    expect((await getAreaLink(`tower:${item.id}`))?.dueAt).toBe('2027-01-18T04:00:00.000Z');
    await undo();
    expect(await getTowerItems()).toEqual([]);
    expect(await getAreaLink(`tower:${item.id}`)).toBeNull();
  });

  it('something finished is the one the owner picks, and undone only while it is still the last thing done', async () => {
    const survey = await createTowerItem({ text: 'Harbour survey' });
    const paint = await createTowerItem({ text: 'Order paint' });
    const { note, proposal } = await proposalOf({
      commitments: [{ change: 'finished', title: 'the survey', dueDay: null, dueTime: null, wording: 'signed it off' }],
    });
    if (proposal.kind !== 'commitment') throw new Error('not a commitment');
    expect(proposal.choices.map((choice) => choice.title).sort()).toEqual(['Harbour survey', 'Order paint']);
    await expect(reader.carryOut(note, proposal, 'tower:somebody-else')).rejects.toThrow();
    await expect(reader.carryOut(note, proposal, null)).rejects.toThrow();

    const undo = await reader.carryOut(note, proposal, `tower:${survey.id}`);
    expect((await getTowerItems()).map((one) => one.text)).toEqual(['Order paint']);
    // Already finished is not finished twice, or by this.
    await expect(reader.carryOut(note, proposal, `tower:${survey.id}`)).resolves.toBeDefined();
    await undo();
    expect(await getTowerItems()).toHaveLength(2);

    const again = await reader.carryOut(note, proposal, `tower:${survey.id}`);
    await reader.carryOut(note, proposal, `tower:${paint.id}`);
    await expect(again()).rejects.toThrow();
    expect(await getTowerItems()).toEqual([]);
  });

  it('something moved goes to the day that was said, and back to where it was', async () => {
    const survey = await createTowerItem({ text: 'Harbour survey', expectsBy: TODAY });
    const ref = `tower:${survey.id}`;
    await setAreaLink(ref, { dueAtMs: Date.parse('2027-01-14T04:00:00.000Z'), estimateMin: 20 });
    const { note, proposal } = await proposalOf({
      commitments: [{ change: 'moved', title: 'the survey', dueDay: '2027-01-18', dueTime: null, wording: 'the survey is Monday now' }],
    });
    const undo = await reader.carryOut(note, proposal, ref);
    expect((await getTowerItems())[0].expectsBy).toBe('2027-01-18');
    // No time was said for the new day, so it has none. Its length is as it was.
    expect(await getAreaLink(ref)).toMatchObject({ dueAt: null, estimateMin: 20 });
    await undo();
    expect((await getTowerItems())[0].expectsBy).toBe(TODAY);
    expect(await getAreaLink(ref)).toMatchObject({ dueAt: '2027-01-14T04:00:00.000Z', estimateMin: 20 });
  });
});

describe('how a recorded line stands', () => {
  const marks = async (text: string, understood: object) => {
    service.understands(() => understood);
    const { effects, marks: found } = came(await reader.read(await saved(text)));
    return effects.recorded.map((one) => [one.goalId, found[one.id]]);
  };

  it('is as the habit’s own sheet has the day, and not as the words sounded', async () => {
    expect(await marks(FIVE_FACTS, fiveFacts)).toEqual([['sleep', 'check'], ['row', 'check'], ['breakfast', 'check'], ['sweets', 'check']]);
    expect(await marks(DID_NEITHER, didNeither)).toEqual([['swim', 'miss'], ['walk', 'miss']]);
    expect(await marks('had a sweet', { observations: [did('sweets', on(YESTERDAY), 'had a sweet')] })).toEqual([['sweets', 'noted']]);
  });

  it('is only noted when an amount does not make the day, and the light does not answer for it', async () => {
    reader.dispose();
    const habits = memoryHabits();
    // Five hours of a night that is asked to be seven, as the habit has it.
    const month = habits.habits.month;
    habits.habits.month = (goalId, of) => {
      const found = month(goalId, of);
      if (found === null || goalId !== 'sleep') return found;
      return { ...found, days: found.days.map((day) => (day.status === 'confirmed' ? { ...day, status: 'unknown' as const } : day)) };
    };
    reader = begin(habits);
    const five = { value: 5, unit: 'hours', quality: 'stated', total: false };
    expect(await marks('slept five hours', { observations: [did('sleep', on(TODAY), 'slept five hours', { amount: five })] })).toEqual([['sleep', 'noted']]);
    expect(ripples).toEqual([]);
  });
});

describe('the light on the water', () => {
  it('is told once of each thing newly done, by name, and told again when one is taken back', async () => {
    const { note, effects } = await readAs(FIVE_FACTS, fiveFacts);
    const sleep = `health habit:sleep:${TODAY}`;
    expect(ripples).toEqual([sleep, `health habit:row:${TODAY}`, `health habit:breakfast:${TODAY}`, `health habit:sweets:${MONDAY}`]);
    ripples = [];
    await reader.drop(note, effects.recorded[0]);
    await reader.keep(note, effects.recorded[0]);
    expect(ripples).toEqual([`no ${sleep}`, sleep]);
  });

  it('does not answer for a miss, for an allowance used up, or for a day that was already done', async () => {
    await readAs(DID_NEITHER, didNeither);
    await readAs('had a sweet', { observations: [did('sweets', on(TODAY), 'had a sweet')] });
    await kept.habits.check('row', TODAY);
    await readAs('rowed', { observations: [did('row', on(TODAY), 'rowed')] });
    expect(ripples).toEqual([]);
  });

  it('answers once for a ceiling’s clear days', async () => {
    await readAs('no sweets since Monday', { observations: [didNot('sweets', each(MONDAY, TUESDAY), 'no sweets')] });
    expect(ripples).toEqual([`health habit:sweets:${MONDAY}`]);
  });

  it('is told only after the write, and not while it is still being made', async () => {
    const landing = kept.hold();
    service.understands(() => swamWalkedMight);
    const note = await saved(SWAM_WALKED_MIGHT);
    let back: NoteRead | null = null;
    const reading_ = reader.read(note).then((answer) => (back = answer));
    await vi.waitFor(() => expect(landing.waiting()).toBe(1));
    await quiet();
    expect([back, ripples]).toEqual([null, []]);
    landing.land();
    await reading_;
    expect(back).toMatchObject({ read: true, stored: true });
    expect(ripples).toEqual([`health habit:swim:${YESTERDAY}`, `health habit:walk:${TODAY}`]);
  });
});

describe('what stays where it is', () => {
  it('keeps one identity and the moment it was begun, through a failure and a second try', async () => {
    service.understands(() => 'unavailable');
    const note = await saved('swam');
    await reader.read(note);
    vi.setSystemTime(Date.now() + 3 * 86_400_000);
    service.understands(() => ({ observations: [did('swim', on(TODAY), 'swam')] }));
    await reader.read(note);
    expect(service.requests.map((one) => [one.noteId, one.revision, one.at, one.day])).toEqual([
      [note.id, revisionOf('swam'), AT, TODAY],
      [note.id, revisionOf('swam'), AT, TODAY],
    ]);
    const [fact] = kept.facts.recordedFrom(note.id);
    expect(fact).toMatchObject({ id: `p:${note.id}:swim:${TODAY}`, day: TODAY, revision: revisionOf('swam'), assertedAtMs: Date.parse(AT) });
    expect(await getPulses()).toEqual([{ id: note.id, text: 'swam', at: AT }]);
  });
});
