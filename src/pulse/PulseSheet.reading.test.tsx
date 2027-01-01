/**
 * The second path: a note saved in the sheet, and what it said.
 *
 * The sheet, the capture controller, the journal, the service that decides when
 * a note is read, the client and the HTTP shape are all real. What reads the
 * note is a stand-in that answers as each test says and counts what it is sent.
 * Nothing here is evidence about any real service, and none is ever reached.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

const owner = vi.hoisted(() => ({ profile: null as unknown }));
vi.mock('../services/direction', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/direction')>();
  return { ...actual, getProfile: async () => owner.profile };
});

const outbox = vi.hoisted(() => ({ fail: false }));
vi.mock('../lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/db')>();
  return {
    ...actual,
    enqueue: async (events: Parameters<typeof actual.enqueue>[0]) => {
      if (outbox.fail) throw new Error('the device is full');
      return actual.enqueue(events);
    },
  };
});

import type { Goal } from '../direction/types';
import {
  AT,
  did,
  didNot,
  DID_NEITHER,
  didNeither,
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
} from '../interpret/fixtures';
import { closeDb, listPendingCaptures, putPendingCapture } from '../lib/db';
import { resetSession } from '../lib/entities';
import { createTowerItem, deletePulse, getPulses, getTowerItems } from '../services/data';
import { getAreaReports } from '../services/direction';
import { createNoteReader } from '../services/interpretation';
import type { LiveNoteReader } from '../services/interpretation';
import { memoryHabits, READER_ADDRESS, READER_KEY, READER_URL, standInReader } from '../services/interpretation.fakes';
import type { MemoryHabits, StandInReader } from '../services/interpretation.fakes';
import { chooseInterpreter, none, relay, saveRelay } from '../services/interpretationProviders';
import type { CaptureSuggestion, PulseSheetProps } from './contract';
import { PulseSheet } from './PulseSheet';

let service: StandInReader;
let kept: MemoryHabits;
let reader: LiveNoteReader;
/** Everything that left, wherever it was going. */
let left: string[];
/** How many notes were safely on the device at the moment each request was made. */
let safeWhenSent: number[];

const byHand = (): CaptureSuggestion[] => [
  { id: 'c', kind: 'complete', label: 'Mark Harbour survey done', apply: vi.fn(async () => undefined), undo: vi.fn(async () => undefined) },
  { id: 'h', kind: 'area', label: 'Health', color: '#158555', apply: vi.fn(async () => undefined), undo: vi.fn(async () => undefined) },
];

function show(props: Partial<PulseSheetProps> = {}) {
  const calls = { onClose: vi.fn(), onOpenHistory: vi.fn(), onSaved: vi.fn() };
  const element = (extra: Partial<PulseSheetProps>) => (
    <PulseSheet open suggestions={byHand()} reader={reader} {...calls} {...props} {...extra} />
  );
  const view = render(element({}));
  return { ...calls, again: (next: Partial<PulseSheetProps>) => view.rerender(element(next)), unmount: view.unmount };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const receipt = () => screen.getByRole('region', { name: 'What was understood' });
const noButton = (name: string | RegExp) => expect(screen.queryByRole('button', { name })).toBeNull();

/** Type a note and save it, and wait until it says that it is saved. */
async function save(text: string) {
  fireEvent.change(screen.getByLabelText('The note'), { target: { value: text } });
  fireEvent.click(button('Save'));
  await screen.findByRole('heading', { name: 'Saved' });
}

/** The receipt, one line to an entry, as somebody would read it. */
function lines(): string[] {
  return within(receipt())
    .queryAllByRole('listitem')
    .map((item) => Array.from(item.querySelectorAll('.pc-entry-title, .pc-entry-detail'), (one) => one.textContent).join(': '))
    .filter((line) => line.length > 0);
}

const understands = (said: object) => service.understands(() => said);
const status = (goalId: string, day = TODAY) => kept.on(goalId, day).status;
const quiet = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse(AT));
  vi.stubEnv('VITE_INTERPRETER_ORIGIN', READER_ADDRESS);
  outbox.fail = false;
  resetSession();
  service = standInReader();
  left = [];
  safeWhenSent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      left.push(String(input));
      safeWhenSent.push((await getPulses()).length);
      return service.handle(String(input), init);
    })
  );
  owner.profile = profile(GOALS);
  kept = memoryHabits();
  reader = createNoteReader({ facts: kept.facts, habits: kept.habits });
  await saveRelay({ address: READER_ADDRESS, key: READER_KEY });
  await chooseInterpreter(relay);
});

afterEach(async () => {
  cleanup();
  reader.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetSession();
  await closeDb();
  for (const name of ['meridian', 'meridian-capture']) {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
      request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
    });
  }
});

describe('with nothing switched on', () => {
  it('the sheet ends where it always has: a saved note, and the chips', async () => {
    await chooseInterpreter(none);
    show();
    await save('swam');
    await quiet();
    expect(screen.queryByRole('region', { name: 'What was understood' })).toBeNull();
    expect(button('Mark Harbour survey done')).toBeVisible();
    noButton('Choose by hand');
    expect(left).toEqual([]);
  });

  it('and the same where the sheet was given nothing to read with', async () => {
    show({ reader: undefined });
    await save('swam');
    await quiet();
    expect(button('Health')).toBeVisible();
    expect(left).toEqual([]);
  });
});

describe('a saved note', () => {
  it('is safe on the device before anything is asked about it, and says it is saved without waiting', async () => {
    const out = service.hold();
    const { onSaved } = show();
    await save('swam');

    expect(within(receipt()).getByRole('status')).toHaveTextContent('Reading the note.');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(button('Done')).toBeEnabled();
    await waitFor(() => expect(left).toEqual([READER_URL]));
    expect(safeWhenSent).toEqual([1]);

    await act(async () => out.answer({ observations: [did('swim', on(TODAY), 'swam')] }));
    expect(await screen.findByRole('button', { name: 'Undo Swim, today' })).toBeVisible();
    expect(left).toHaveLength(1);
  });

  it('is not read before it is saved, whatever is typed or taken back', async () => {
    show();
    for (const text of ['swam', 'swam to', '', 'swam to the point']) {
      fireEvent.change(screen.getByLabelText('The note'), { target: { value: text } });
      await quiet();
    }
    expect(left).toEqual([]);
    understands({});
    await save('swam to the point');
    await waitFor(() => expect(left).toHaveLength(1));
    expect(service.requests.map((one) => one.text)).toEqual(['swam to the point']);
  });

  it('is not read when it could not be saved', async () => {
    outbox.fail = true;
    show();
    fireEvent.change(screen.getByLabelText('The note'), { target: { value: 'swam' } });
    fireEvent.click(button('Save'));
    expect(await screen.findByText(/^Not saved\./)).toBeInTheDocument();
    await quiet();
    expect(left).toEqual([]);

    outbox.fail = false;
    await save('swam');
    await waitFor(() => expect(left).toHaveLength(1));
    const [row, ...more] = await getPulses();
    expect(more).toEqual([]);
    expect(service.requests[0]).toMatchObject({ noteId: row.id, at: AT });
  });

  it('is read once out of a double tap', async () => {
    understands({ observations: [did('swim', on(TODAY), 'swam')] });
    show();
    fireEvent.change(screen.getByLabelText('The note'), { target: { value: 'swam' } });
    const control = button('Save');
    fireEvent.click(control);
    fireEvent.click(control);
    fireEvent.keyDown(screen.getByLabelText('The note'), { key: 'Enter' });
    await screen.findByRole('button', { name: 'Undo Swim, today' });
    await quiet();
    expect(left).toHaveLength(1);
    expect(kept.writes()).toBe(1);
  });

  it('is read even when it is saved quicker than the sheet can find out whether to', async () => {
    let answer: (on: boolean) => void = () => undefined;
    const slow = { ...reader, isOn: () => new Promise<boolean>((resolve) => (answer = resolve)) };
    understands({ observations: [did('swim', on(TODAY), 'swam')] });
    show({ reader: slow });
    await save('swam');
    await quiet();
    expect(left).toEqual([]);
    await act(async () => answer(true));
    expect(await screen.findByRole('button', { name: 'Undo Swim, today' })).toBeVisible();
    expect(left).toHaveLength(1);
  });

  it('left from last time keeps the moment it was begun', async () => {
    const began = '2027-01-12T20:10:00.000Z';
    await putPendingCapture({ id: 'kept-1', startedAt: began, state: 'waiting', mime: null, bytes: 0, durationMs: 0, text: 'walked today', heardBy: null, saved: false, updatedAt: 1 });
    understands({ observations: [did('walk', on(YESTERDAY), 'walked today')] });
    show();
    await screen.findByText(/Not saved last time/);
    fireEvent.click(button('Save'));
    expect(await screen.findByRole('button', { name: 'Undo Walk, yesterday' })).toBeVisible();
    expect(service.requests[0]).toMatchObject({ noteId: 'kept-1', at: began, day: YESTERDAY });
    await waitFor(async () => expect(await listPendingCaptures()).toEqual([]));
  });
});

describe('two notes from the same starting screen', () => {
  it('"I swam yesterday, walked today and might swim tomorrow"', async () => {
    understands(swamWalkedMight);
    show();
    await save(SWAM_WALKED_MIGHT);
    await screen.findByRole('button', { name: 'Undo Swim, yesterday' });
    expect(lines()).toEqual(['Swim: yesterday', 'Walk: today']);
    expect(receipt()).toHaveTextContent('Swim tomorrow is a plan, so it is not checked off.');
    expect([status('swim', YESTERDAY), status('swim'), status('walk'), status('swim', TOMORROW)]).toEqual(['confirmed', 'unknown', 'confirmed', 'unknown']);
  });

  it('"I did neither today"', async () => {
    understands(didNeither);
    show();
    await save(DID_NEITHER);
    await screen.findByRole('button', { name: 'Undo Swim, not done · today' });
    expect(lines()).toEqual(['Swim: not done · today', 'Walk: not done · today']);
    expect([status('swim'), status('walk'), status('swim', TOMORROW)]).toEqual(['missed', 'missed', 'unknown']);
  });

  it('and neither is met with a row of things to agree to', async () => {
    understands(didNeither);
    show();
    await save(DID_NEITHER);
    await screen.findByRole('button', { name: 'Undo Swim, not done · today' });
    noButton(/^Mark /);
    noButton('Health');
    noButton(/^Check off/);
    // They are still one tap away.
    fireEvent.click(button('Choose by hand'));
    expect(button('Mark Harbour survey done')).toBeVisible();
    expect(button('Choose by hand')).toHaveAttribute('aria-expanded', 'true');
  });

  /*
   * No number, no limit and no amount, and the plainest habit there is. What
   * it is counted by must never be what decides whether it can be spoken about.
   */
  it('a habit with nothing to count toward is sent, understood, recorded and shown like any other', async () => {
    understands({ observations: [did('sketch', on(TODAY), 'drew the slipway')] });
    const landing = kept.hold();
    show();
    await save('Drew the slipway in the blue book');
    await waitFor(() => expect(landing.waiting()).toBe(1));
    const sent = service.requests[0].goals;
    expect(sent.find((one) => one.id === 'sketch')).toEqual({ id: 'sketch', area: 'self', title: 'Sketch', aliases: [], counted: 'plain', unit: null });
    // A sentence that is not a habit stays at home.
    expect(sent.some((one) => one.id === 'kindness')).toBe(false);

    // Understood, and still on its way to the device: nothing says it is recorded.
    await quiet();
    expect(lines()).toEqual([]);
    noButton(/^Undo/);

    await act(async () => landing.land());
    await screen.findByRole('button', { name: 'Undo Sketch, today' });
    expect(lines()).toEqual(['Sketch: today']);
    expect(kept.on('sketch', TODAY)).toMatchObject({ status: 'confirmed', times: 1 });
  });

  it('and one about neither says so, and leaves nothing behind', async () => {
    understands({});
    show();
    await save('the kettle is on');
    expect(await screen.findByText(/Nothing in it to check off\.$/)).toBeVisible();
    expect(lines()).toEqual([]);
    expect(kept.writes()).toBe(0);
  });
});

describe('five facts in one breath', () => {
  beforeEach(async () => {
    understands(fiveFacts);
    show();
    await save(FIVE_FACTS);
    await screen.findByRole('button', { name: /^Undo Sleep/ });
  });

  it('are five lines, four done and one waiting for a yes', async () => {
    expect(lines()).toEqual([
      'Sleep: 7.5 hours · today',
      'Rowing: today',
      'Breakfast: today',
      'Sweets: none · Monday to today',
      'Boatyard morning: all of it · today',
    ]);
    expect(within(receipt()).getAllByRole('button', { name: /^Undo/ })).toHaveLength(4);
    expect([status('sleep'), status('row'), status('breakfast'), status('sweets', MONDAY)]).toEqual(['confirmed', 'confirmed', 'confirmed', 'missed']);
    expect(await getAreaReports()).toEqual([]);

    fireEvent.click(button(/^Mark covered Boatyard morning/));
    await waitFor(async () => expect(await getAreaReports()).toMatchObject([{ morningPart: 'all', day: TODAY }]));
    fireEvent.click(await screen.findByRole('button', { name: /^Undo Boatyard morning/ }));
    await waitFor(async () => expect(await getAreaReports()).toEqual([]));
    expect(left).toHaveLength(1);
  });

  it('can each be taken back alone, and the key that did it is still on the line', async () => {
    const undo = button('Undo Rowing, today');
    undo.focus();
    fireEvent.click(undo);
    fireEvent.click(undo);
    const check = await screen.findByRole('button', { name: 'Check off Rowing, today' });
    expect(check).toHaveFocus();
    expect([status('row'), status('sleep'), status('breakfast')]).toEqual(['unknown', 'confirmed', 'confirmed']);
    // The second tap of the two found the first one's work under way, and did nothing.
    await quiet();
    expect(status('row')).toBe('unknown');

    fireEvent.click(check);
    await screen.findByRole('button', { name: 'Undo Rowing, today' });
    expect(status('row')).toBe('confirmed');
    expect(left).toHaveLength(1);
  });

  it('say so, and stay as they were, when one cannot be taken back', async () => {
    kept.fail(true);
    fireEvent.click(button('Undo Rowing, today'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not done, and nothing was changed. Try again.');
    expect(status('row')).toBe('confirmed');
    kept.fail(false);
    fireEvent.click(button('Undo Rowing, today'));
    await screen.findByRole('button', { name: 'Check off Rowing, today' });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the one question', () => {
  it('is answered with a tap, and the answer is a line like any other', async () => {
    understands({ observations: [did('row', on(TODAY), 'out on the water', { alsoPossible: ['swim'] })] });
    show();
    await save('got out on the water');
    const group = await screen.findByRole('group', { name: 'Which was it?' });
    expect(within(group).getAllByRole('button').map((one) => one.textContent)).toEqual(['Rowing', 'Swim', 'None of these']);
    expect(kept.writes()).toBe(0);

    fireEvent.click(within(group).getByRole('button', { name: 'Swim' }));
    const undo = await screen.findByRole('button', { name: 'Undo Swim, today' });
    expect([status('swim'), status('row')]).toEqual(['confirmed', 'unknown']);
    expect(receipt()).toHaveTextContent('Undo what is not right.');
    fireEvent.click(undo);
    await screen.findByRole('group', { name: 'Which was it?' });
    expect(status('swim')).toBe('unknown');
  });

  it('goes away when the answer is none of them, and is not asked again', async () => {
    understands({ observations: [did('row', on(TODAY), 'arms like rope', { basis: 'implied' })] });
    show();
    await save('arms like rope');
    await screen.findByRole('group', { name: 'Was that Rowing?' });
    const no = button('No');
    no.focus();
    fireEvent.click(no);
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Was that Rowing?' })).toBeNull());
    expect(kept.writes()).toBe(0);
    // Focus is not dropped on the page behind.
    await waitFor(() => expect(button('Done')).toHaveFocus());
  });

  it('puts a "did not" beside a tap that says otherwise, and changes nothing by itself', async () => {
    await kept.habits.check('swim', TODAY);
    understands({ observations: [didNot('swim', on(TODAY), 'no swim')] });
    show();
    await save('no swim');
    await screen.findByText('Swim is already checked off for today. The note says it did not happen.');
    expect(status('swim')).toBe('confirmed');

    fireEvent.click(button('It did not happen'));
    const undo = await screen.findByRole('button', { name: 'Undo Swim, not done · today' });
    expect(status('swim')).toBe('missed');
    fireEvent.click(undo);
    await screen.findByText(/already checked off for today/);
    expect(kept.on('swim', TODAY)).toMatchObject({ status: 'confirmed', checkedByHand: true });

    fireEvent.click(button('Leave it'));
    await waitFor(() => expect(screen.queryByText(/already checked off for today/)).toBeNull());
    expect(status('swim')).toBe('confirmed');
  });
});

describe('something that is not a habit', () => {
  it('is done to the commitment the owner picks, once, and can be undone', async () => {
    await createTowerItem({ text: 'Harbour survey' });
    await createTowerItem({ text: 'Order paint' });
    understands({ commitments: [{ change: 'finished', title: 'the survey', dueDay: null, dueTime: null, wording: 'signed it off' }] });
    show({ suggestions: [] });
    await save('signed it off');
    const group = await screen.findByRole('group', { name: 'Something finished?' });
    expect((await getTowerItems()).map((item) => item.text).sort()).toEqual(['Harbour survey', 'Order paint']);

    const survey = within(group).getByRole('button', { name: 'Harbour survey' });
    fireEvent.click(survey);
    fireEvent.click(survey);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo Harbour survey, done' }));
    await screen.findByRole('group', { name: 'Something finished?' });
    expect(await getTowerItems()).toHaveLength(2);
  });
});

describe('a note that was not read', () => {
  it('says why, keeps the chips to hand, and asks again only when told to', async () => {
    service.understands(() => 'unavailable');
    show();
    await save('swam');
    await screen.findByText('The service is turning requests away for the moment. The note is saved.');
    expect(button('Mark Harbour survey done')).toBeVisible();
    await quiet();
    expect(left).toHaveLength(1);

    understands({ observations: [did('swim', on(TODAY), 'swam')] });
    fireEvent.click(button('Try again'));
    expect(await screen.findByRole('button', { name: 'Undo Swim, today' })).toBeVisible();
    noButton('Try again');
    expect(left).toHaveLength(2);
    expect(service.requests.map((one) => one.noteId)).toEqual([service.requests[0].noteId, service.requests[0].noteId]);
    expect(await getPulses()).toHaveLength(1);
  });

  it('keeps what was chosen by hand while it was out', async () => {
    const out = service.hold();
    const chips = byHand();
    show({ suggestions: chips });
    await save('swam');
    fireEvent.click(button('Choose by hand'));
    fireEvent.click(button('Health'));
    await screen.findByRole('button', { name: 'Undo Health' });
    await act(async () => out.answer({ observations: [did('swim', on(TODAY), 'swam')] }));
    await screen.findByRole('button', { name: 'Undo Swim, today' });
    expect(button('Undo Health')).toBeVisible();
    expect(chips[1].apply).toHaveBeenCalledTimes(1);
  });

  /*
   * What is offered comes from the app's state, and accepting something changes
   * that state: the caller may have nothing left to offer a moment later. The
   * undo has to outlast that, put away or not, or there is no way back.
   */
  it('and there is still a way to its undo when nothing more is offered', async () => {
    understands(swamWalkedMight);
    const chips = byHand();
    const view = show({ suggestions: chips });
    await save(SWAM_WALKED_MIGHT);
    await screen.findByRole('button', { name: 'Undo Swim, yesterday' });
    fireEvent.click(button('Choose by hand'));
    fireEvent.click(button('Mark Harbour survey done'));
    await screen.findByRole('button', { name: 'Undo Mark Harbour survey done' });

    view.again({ suggestions: [] });
    expect(button('Undo Mark Harbour survey done')).toBeVisible();

    fireEvent.click(button('Choose by hand'));
    noButton('Undo Mark Harbour survey done');
    fireEvent.click(button('Choose by hand'));
    fireEvent.click(button('Undo Mark Harbour survey done'));
    await waitFor(() => expect(chips[0].undo).toHaveBeenCalledTimes(1));
    // Taken back, and no longer offered: nothing is behind the control, so it goes.
    await waitFor(() => noButton('Choose by hand'));
  });
});

describe('a sheet that has moved on', () => {
  it('closed before the answer came, records what was clear and opens clean', async () => {
    const out = service.hold();
    const view = show();
    await save('swam');
    await waitFor(() => expect(left).toHaveLength(1));
    view.again({ open: false });
    await act(async () => out.answer({ observations: [did('swim', on(TODAY), 'swam')] }));
    await waitFor(() => expect(status('swim')).toBe('confirmed'));

    view.again({ open: true });
    await screen.findByRole('heading', { name: 'A quick note' });
    await quiet();
    expect(screen.queryByRole('region', { name: 'What was understood' })).toBeNull();
    expect(left).toHaveLength(1);
  });

  it('opened again on another note, shows that note’s answer and not the late one', async () => {
    const late = service.hold();
    const view = show();
    await save('swam');
    await waitFor(() => expect(left).toHaveLength(1));
    view.again({ open: false });
    view.again({ open: true });
    understands({ observations: [did('walk', on(TODAY), 'walked')] });
    await screen.findByLabelText('The note');
    await save('walked');
    await screen.findByRole('button', { name: 'Undo Walk, today' });
    await act(async () => late.answer({ observations: [did('swim', on(YESTERDAY), 'swam')] }));
    await waitFor(() => expect(status('swim', YESTERDAY)).toBe('confirmed'));
    expect(lines()).toEqual(['Walk: today']);
    expect(left).toHaveLength(2);
  });

  it('costs nothing to open, look at, or reload', async () => {
    understands({ observations: [did('swim', on(TODAY), 'swam')] });
    const first = show();
    await save('swam');
    await screen.findByRole('button', { name: 'Undo Swim, today' });
    first.unmount();
    for (let time = 0; time < 3; time += 1) {
      resetSession();
      const view = show();
      await screen.findByRole('heading', { name: 'A quick note' });
      await quiet();
      view.unmount();
    }
    expect(left).toHaveLength(1);
    expect(status('swim')).toBe('confirmed');
  });
});

describe('a line whose note has gone', () => {
  it('is taken back with it, and cannot be put back', async () => {
    const asks: Goal[] = GOALS.map((one) => (one.id === 'walk' ? { ...one, sources: { manual: true, pulse: 'ask' } } : one));
    owner.profile = profile(asks);
    understands(swamWalkedMight);
    show();
    await save(SWAM_WALKED_MIGHT);
    await screen.findByRole('button', { name: 'Check off Walk, today' });
    // From the history, on another screen or in another tab.
    const [row] = await getPulses();
    await act(() => deletePulse(row.id));
    await waitFor(() => expect(kept.ids()).toEqual([]));
    fireEvent.click(button('Check off Walk, today'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not done, and nothing was changed.');
    expect(kept.ids()).toEqual([]);
  });
});
