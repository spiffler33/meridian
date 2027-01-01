/**
 * What a note says, all the way onto the record: the real goals, read by the
 * real `getProfile`, and the live ports over the real journal. The one thing
 * standing in is the service that reads the note, and it is never a real one.
 *
 * `interpretation.test.ts` holds the rules against a small in-memory port. This
 * is where the two sides have to mean the same by them.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import { dayAfter } from '../interpret/days';
import type { Effects } from '../interpret/effects';
import {
  AT, did, didNot, DID_NEITHER, didNeither, each, FIVE_FACTS, fiveFacts, GOALS, MONDAY, on, profile,
  SWAM_WALKED_MIGHT, swamWalkedMight, TODAY, TOMORROW, unstated, YESTERDAY,
} from '../interpret/fixtures';
import { closeDb, outboxSize } from '../lib/db';
import { newId, resetSession } from '../lib/entities';
import type { CapturedNote } from '../pulse/contract';
import { PulseSheet } from '../pulse/PulseSheet';
import { answersTo, questionWords } from '../pulse/receiptCopy';
import { correctPulse, createPulse, deletePulse } from './data';
import { saveGoal, savePreferences } from './direction';
import { createHabitPorts } from './habits';
import type { LiveHabits } from './habits';
import { createNoteReader } from './interpretation';
import type { LiveNoteReader } from './interpretation';
import { READER_ADDRESS, READER_KEY, standInReader } from './interpretation.fakes';
import type { StandInReader } from './interpretation.fakes';
import { chooseInterpreter, relay, saveRelay } from './interpretationProviders';

const AFTER = Date.parse(AT) + 60_000;

let service: StandInReader;
let ports: LiveHabits;
let reader: LiveNoteReader;

const begin = () => {
  ports = createHabitPorts();
  reader = createNoteReader({ facts: ports.facts, habits: ports.habits, ready: ports.ready });
};
const end = () => {
  reader.dispose();
  ports.dispose();
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: AFTER });
  vi.stubEnv('VITE_INTERPRETER_ORIGIN', READER_ADDRESS);
  service = standInReader();
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => service.handle(String(url), init)));
  const { timeZone, labels, workMorning } = profile().preferences;
  await savePreferences({ timeZone, labels, workMorning }, 'journal');
  for (const { id, area, kind, text, name, cadence, limit, measure, sources } of GOALS) {
    await saveGoal({ id, area, kind, text, name, cadence, limit, measure, sources }, 'journal');
  }
  await saveRelay({ address: READER_ADDRESS, key: READER_KEY });
  await chooseInterpreter(relay);
  begin();
});

afterEach(async () => {
  cleanup();
  end();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await closeDb();
  for (const name of ['meridian', 'meridian-capture']) {
    await new Promise<void>((resolve, reject) => {
      const gone = indexedDB.deleteDatabase(name);
      gone.onsuccess = () => resolve();
      gone.onerror = () => reject(gone.error);
    });
  }
  resetSession();
});

const status = (goalId: string, day = TODAY) => ports.day(goalId, day)?.status;

async function readAs(text: string, understood: object, at = AT): Promise<{ note: CapturedNote; effects: Effects; marks: unknown }> {
  service.understands(() => understood);
  const { id, text: stored } = await createPulse(text, { id: newId(), at });
  const note = { id, at, text: stored };
  const came = await reader.read(note);
  if (!came.read) throw new Error(`not read: ${came.why}`);
  expect(came.stored).toBe(true);
  return { note, effects: came.effects, marks: Object.fromEntries(came.effects.recorded.map((one) => [one.goalId, came.marks[one.id]])) };
}

describe('the notes the brief is about', () => {
  it('yesterday and today are done, and tomorrow is not', async () => {
    const { marks } = await readAs(SWAM_WALKED_MIGHT, swamWalkedMight);
    expect([status('swim', YESTERDAY), status('swim'), status('swim', TOMORROW), status('walk')]).toEqual(['confirmed', 'unknown', 'future', 'confirmed']);
    expect(marks).toEqual({ swim: 'check', walk: 'check' });
  });

  it('neither is two things not done', async () => {
    const { marks } = await readAs(DID_NEITHER, didNeither);
    expect([status('swim'), status('walk')]).toEqual(['missed', 'missed']);
    expect(marks).toEqual({ swim: 'miss', walk: 'miss' });
  });

  it('five facts in one breath each find their own record', async () => {
    const { marks, effects } = await readAs(FIVE_FACTS, fiveFacts);
    expect(marks).toEqual({ sleep: 'check', row: 'check', breakfast: 'check', sweets: 'check' });
    expect(ports.day('sleep', TODAY)).toMatchObject({ status: 'confirmed', amount: { value: 7.5, unit: 'hours' } });
    expect([status('sweets', MONDAY), status('sweets')]).toEqual(['missed', 'missed']);
    expect(effects.proposals.map((one) => one.kind)).toEqual(['morning']);
  });

  it('part of a night is on record and does not make the day', async () => {
    const amount = { value: 5, unit: 'hours', quality: 'stated', total: false };
    const { marks } = await readAs('five hours so far', { observations: [did('sleep', on(TODAY), 'five hours so far', { amount })] });
    expect(marks).toEqual({ sleep: 'noted' });
    expect(ports.day('sleep', TODAY)).toMatchObject({ status: 'unknown', partial: { have: 5, of: 7 } });
  });
});

describe('what the words make of a day, and of a run', () => {
  let minute = 0;
  /** Each a minute after the last, as things said one after another are. */
  const night = (value: number, quality: string, text: string) => {
    minute += 1;
    const at = new Date(Date.parse(AT) + minute * 60_000).toISOString();
    return readAs(text, { observations: [did('sleep', on(TODAY), text, { amount: { value, unit: 'hours', quality, total: true } })] }, at);
  };

  it('a guess is shown and settles nothing, a stated figure settles it, and a corrected one settles it again', async () => {
    await night(9, 'estimated', 'a long night');
    expect(ports.day('sleep', TODAY)).toMatchObject({ status: 'unknown', amount: { value: 9, quality: 'estimated' } });
    await night(5, 'stated', 'five hours');
    expect(ports.day('sleep', TODAY)).toMatchObject({ status: 'missed', amount: { value: 5, quality: 'stated' } });
    await night(8, 'corrected', 'eight, not five');
    expect(ports.day('sleep', TODAY)).toMatchObject({ status: 'confirmed', amount: { value: 8, quality: 'corrected' } });
  });

  it('a figure put right without saying of what is asked about, and one yes puts it right', async () => {
    await night(9, 'stated', 'slept nine hours');
    expect(status('sleep')).toBe('confirmed');
    minute += 1;
    const at = new Date(Date.parse(AT) + minute * 60_000).toISOString();
    const amount = { value: 6, unit: 'hours', quality: 'corrected', total: true };
    const text = 'I said nine hours last night but it was six';
    const { note, effects } = await readAs(text, { observations: [did('sleep', on(TODAY), text, { basis: 'implied', amount })] }, at);
    expect(effects.recorded).toEqual([]);
    expect(ports.day('sleep', TODAY)?.amount?.value).toBe(9);
    if (effects.question?.kind !== 'which') throw new Error('nothing was asked');
    expect([questionWords(effects.question, TODAY), answersTo(effects.question, TODAY).map((one) => one.label)]).toEqual(['Was that Sleep?', ['Yes, 6 hours · today']]);
    await reader.keep(note, effects.question.choices[0]);
    // Seven is what is asked of a night here.
    expect(ports.day('sleep', TODAY)).toMatchObject({ status: 'missed', amount: { value: 6, quality: 'corrected' } });
    await reader.drop(note, effects.question.choices[0]);
    expect(ports.day('sleep', TODAY)).toMatchObject({ status: 'confirmed', amount: { value: 9 } });
  });

  it('days said to have been done every one join the run they touch, and "lately" joins nothing', async () => {
    for (let back = 25; back >= 3; back -= 1) await ports.habits.check('walk', dayAfter(TODAY, -back));
    const run = () => ports.habits.summaries('health').find((one) => one.goalId === 'walk')!.streak;
    expect(run()).toMatchObject({ current: 0, last: { length: 23, endedBy: 'unknown' } });
    await readAs('walking a lot lately', { observations: [did('walk', unstated, 'walking a lot lately')] });
    expect(run()).toMatchObject({ current: 0, last: { length: 23 } });
    await readAs('walked every day since Tuesday', { observations: [did('walk', each(dayAfter(TODAY, -2), TODAY), 'walked every day since Tuesday')] });
    expect(run().current).toBe(26);
  });
});

describe('one day, whoever says so', () => {
  const swam = { observations: [did('swim', on(TODAY), 'swam')] };

  it('a tap and a report are one day, and the tap outlives the note', async () => {
    await ports.habits.check('swim', TODAY);
    const { note } = await readAs('swam', swam);
    expect(ports.day('swim', TODAY)).toMatchObject({ status: 'confirmed', times: 1, checkedByHand: true });
    expect(ports.day('swim', TODAY)?.sources).toHaveLength(2);
    await deletePulse(note.id);
    await vi.waitFor(() => expect(ports.day('swim', TODAY)?.sources.map((one) => one.source)).toEqual(['manual']));
  });

  it('the same note read again after a restart writes nothing more', async () => {
    const { note } = await readAs('swam', swam);
    const size = await outboxSize();
    end();
    resetSession();
    begin();
    await reader.read(note);
    expect(await outboxSize()).toBe(size);
    expect(ports.day('swim', TODAY)).toMatchObject({ status: 'confirmed', times: 1 });
  });

  it('a corrected note gives up what it said, and its new words are read', async () => {
    const { note } = await readAs('swam', swam);
    const corrected = await correctPulse(note.id, 'walked');
    await vi.waitFor(() => expect(status('swim')).toBe('unknown'));
    service.understands(() => ({ observations: [did('walk', on(TODAY), 'walked')] }));
    await reader.read(corrected);
    expect([status('swim'), status('walk')]).toEqual(['unknown', 'confirmed']);
  });

  it('an undo takes back one line, and the same line can be kept again', async () => {
    const { note, effects } = await readAs(SWAM_WALKED_MIGHT, swamWalkedMight);
    await reader.drop(note, effects.recorded[0]);
    expect([status('swim', YESTERDAY), status('walk')]).toEqual(['unknown', 'confirmed']);
    expect(await reader.keep(note, effects.recorded[0])).toBe('check');
    expect(status('swim', YESTERDAY)).toBe('confirmed');
  });

  it('says so when the owner has since kept notes out of a habit, and nothing was recorded', async () => {
    const { note, effects } = await readAs('supper', { observations: [did('supper', on(TODAY), 'supper')] });
    const { id, area, kind, text, cadence } = GOALS.find((one) => one.id === 'supper')!;
    await saveGoal({ id, area, kind, text, cadence, sources: { manual: true, pulse: 'off' } }, 'journal');
    await expect(reader.keep(note, effects.offered[0])).rejects.toThrow('not recorded');
    expect(status('supper')).toBe('unknown');
  });
});

describe('a "did not" against something on record', () => {
  const didNotSwim = { observations: [didNot('swim', on(TODAY), 'did not swim')] };

  async function asked(at = AT) {
    const { note, effects } = await readAs('did not swim', didNotSwim, at);
    expect(status('swim')).toBe('confirmed');
    if (effects.question?.kind !== 'contradiction') throw new Error('nothing was asked');
    return { note, question: effects.question };
  }

  it('sends nothing until what is on record can be read, and nothing at all when it cannot be', async () => {
    await ports.habits.check('swim', TODAY);
    service.understands(() => didNotSwim);
    const { id, text } = await createPulse('did not swim', { id: newId(), at: AT });
    const readyWhen = (ready: () => Promise<void>) => {
      reader.dispose();
      reader = createNoteReader({ facts: ports.facts, habits: ports.habits, ready });
      return reader.read({ id, at: AT, text });
    };

    expect(await readyWhen(() => Promise.reject(new Error('the store is shut')))).toEqual({ read: false, why: 'failed' });
    expect(service.requests).toHaveLength(0);

    let open = () => {};
    const came = readyWhen(() => new Promise((resolve) => (open = resolve)));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(service.requests).toHaveLength(0);
    open();
    expect(await came).toMatchObject({ read: true, effects: { question: { kind: 'contradiction' } } });
    expect(service.requests).toHaveLength(1);
  });

  it('once answered is not done, and undone is as it was, whether it was a tap before or after', async () => {
    await ports.habits.check('swim', TODAY);
    for (const at of [AT, new Date(AFTER + 60_000).toISOString()]) {
      const { note, question } = await asked(at);
      const undo = await reader.overrule(note, question);
      expect(status('swim')).toBe('missed');
      await undo?.();
      expect(ports.day('swim', TODAY)).toMatchObject({ status: 'confirmed', checkedByHand: true });
    }
  });

  it('leaves what an earlier note said underneath, so that it too can be undone', async () => {
    await readAs('swam', { observations: [did('swim', on(TODAY), 'swam')] }, new Date(Date.parse(AT) - 60_000).toISOString());
    const { note, question } = await asked();
    const undo = await reader.overrule(note, question);
    expect(status('swim')).toBe('missed');
    expect(undo).not.toBeNull();
    await undo?.();
    expect(status('swim')).toBe('confirmed');
  });
});

it('a habit with nothing to count toward goes from the sheet to the record and back', async () => {
  service.understands(() => ({ observations: [did('sketch', on(TODAY), 'drew the slipway')] }));
  render(<PulseSheet open suggestions={[]} onClose={() => undefined} onOpenHistory={() => undefined} reader={reader} />);
  fireEvent.change(screen.getByLabelText('The note'), { target: { value: 'Drew the slipway in the blue book' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const undo = await screen.findByRole('button', { name: 'Undo Sketch, today' });
  expect(service.requests[0].goals.find((one) => one.id === 'sketch')?.counted).toBe('plain');
  expect(ports.day('sketch', TODAY)).toMatchObject({ status: 'confirmed', times: 1 });
  fireEvent.click(undo);
  await screen.findByRole('button', { name: 'Check off Sketch, today' });
  expect(status('sketch')).toBe('unknown');
});
