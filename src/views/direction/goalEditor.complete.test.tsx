/**
 * The editor over a complete settings file, in the real store.
 *
 * `settings-complete.example.json` is made up, and has every field a file can
 * carry. What is proved here is that the editor is a safe place to take it: a
 * habit that is opened and saved is the habit it was, a change is that change
 * and no other, and everything the file said can be seen and can be set.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import { habitSummaries, readHabits } from '../../direction';
import type { Goal } from '../../direction/types';
import { closeDb, peekOutbox } from '../../lib/db';
import type { OutboxRecord } from '../../lib/db';
import { ENTITY, resetSession } from '../../lib/entities';
import type { JournalEvent } from '../../lib/journal';
import { openLayer } from '../../lib/layers';
import { editGoalLayer } from '../../now/goalLayer';
import { GoalSheet } from '../../now/GoalSheet';
import { getProfile, saveGoal, savePreferences } from '../../services/direction';
import type { GoalInput } from '../../services/direction';
import { createLiveGateway } from '../../services/directionGateway';
import { fill, forgetLayers, sheetGone } from './testing';

const FILE = JSON.parse(readFileSync(resolve('docs/meridian-2027/examples/settings-complete.example.json'), 'utf8')) as {
  timeZone: string;
  weights: Record<string, number>;
  goals: (GoalInput & { id: string })[];
};
const HABITS = FILE.goals.filter(goal => goal.intentionYear === undefined);
const NOW = Date.parse('2027-01-11T22:00:00.000Z');

beforeEach(async () => {
  forgetLayers();
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  resetSession();
  await savePreferences({ timeZone: FILE.timeZone }, 'journal');
  for (const goal of FILE.goals) await saveGoal(goal, 'journal');
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  forgetLayers();
  resetSession();
  await new Promise(done => setTimeout(done, 20));
  await closeDb();
  await new Promise<void>((done, reject) => {
    const gone = indexedDB.deleteDatabase('meridian');
    gone.onsuccess = () => done();
    gone.onerror = () => reject(gone.error ?? new Error('deleteDatabase failed'));
  });
});

const goalOf = async (id: string): Promise<Goal> => {
  const goal = (await getProfile()).goals.find(one => one.id === id);
  if (goal === undefined) throw new Error(`${id} is gone`);
  return goal;
};
/** Everything about a goal but when it was last written. */
const sayOf = (goal: Goal) => ({ ...goal, provenance: null });
const writes = async () =>
  (await peekOutbox<JournalEvent & OutboxRecord>()).filter(event => event.entity === ENTITY.goal).map(event => event.type === 'upsert' ? event.fields : null);

async function open(id: string): Promise<void> {
  render(<GoalSheet gateway={createLiveGateway({}).gateway} lights={[]} />);
  act(() => openLayer(editGoalLayer(id)));
  await waitFor(() => expect(line('Enough is')).toBeInTheDocument());
}
const sheet = () => within(screen.getByRole('dialog'));
const line = (label: string) => sheet().getByRole('button', { name: new RegExp(`^${label}: `) });
const says = (label: string) => line(label).getAttribute('aria-label')?.slice(label.length + 2);
const save = async () => {
  fireEvent.click(sheet().getByRole('button', { name: 'Save' }));
  await sheetGone();
};

it('there are twelve of them, and five intentions', () => {
  expect(HABITS).toHaveLength(12);
  expect(FILE.goals).toHaveLength(17);
});

describe.each(HABITS.map(goal => [goal.name ?? goal.id, goal.id] as const))('%s', (_, id) => {
  it('opened and saved, is the goal it was, and nothing was written', async () => {
    const before = await goalOf(id);
    const written = (await writes()).length;
    await open(id);
    await save();
    expect(await goalOf(id)).toEqual(before);
    expect(await writes()).toHaveLength(written);
  });

  it('given another name, has another name and nothing else', async () => {
    const before = await goalOf(id);
    await open(id);
    fill(sheet().getByLabelText('Short name'), 'Something else');
    await save();
    expect(sayOf(await goalOf(id))).toEqual({ ...sayOf(before), name: 'Something else' });
    const fields = (await writes()).at(-1) ?? {};
    expect(Object.keys(fields).filter(key => !['name', 'provenance', 'source', 'at', 'atMs', 'updatedAt'].includes(key))).toEqual([]);
  });
});

it('a boundary in days is still one in days when its number is changed', async () => {
  await open('complete-suppers');
  fireEvent.click(line('Enough is'));
  fill(sheet().getByLabelText('At most'), '3');
  await save();
  expect((await goalOf('complete-suppers')).limit).toEqual({ max: 3, per: 'week', unit: 'days', cap: 0.7 });
});

it('everything the file said can be seen', async () => {
  const seen: Record<string, Record<string, string | undefined>> = {};
  for (const { id } of HABITS) {
    await open(id);
    seen[id.slice('complete-'.length)] = {
      enough: says('Enough is'),
      is: says('It is'),
      on: says('Asked on'),
      by: says('Recorded by'),
      also: says('Also called'),
      starts: says('Starts')?.split('\u00a0').join(' '),
    };
    cleanup();
    forgetLayers();
  }
  const plain = { is: 'Important', on: 'Every day', by: 'My taps, notes ask first', also: 'Nothing else', starts: 'No particular day' };
  const direct = 'My taps, notes write it down';
  expect(seen).toEqual({
    stretch: { ...plain, enough: 'Every day', is: 'Essential', by: direct, starts: '1 January' },
    swim: { ...plain, enough: '3 days a week', by: direct, also: 'the lido and lengths' },
    walk: { ...plain, enough: 'At least 4 km a day', is: 'Nice to have', on: 'Saturday and Sunday', also: 'the harbour' },
    suppers: { ...plain, enough: 'At most 2 days a week', by: direct },
    plan: { ...plain, enough: 'Doing it', is: 'Essential', on: 'Monday, Tuesday, Wednesday, Thursday and Friday', by: direct },
    bench: { ...plain, enough: '10 hours a week', on: 'Monday, Tuesday, Wednesday, Thursday and Friday' },
    desk: { ...plain, enough: 'When it happens', by: 'My taps, not from notes' },
    'supper-together': { ...plain, enough: '4 days a week', is: 'Essential' },
    'read-aloud': { ...plain, enough: 'At least 10 pages a day', by: direct, also: 'the bedtime chapter' },
    orchard: { ...plain, enough: 'Twice a month', is: 'Nice to have' },
    catalogue: { ...plain, enough: '3 a week', is: 'Essential', by: direct, starts: '4 January' },
    midnight: { ...plain, enough: 'Not at all', is: 'Nice to have' },
  });
});

it('a boundary that dims its light says so, can be told not to, and can be told to again', async () => {
  await open('complete-suppers');
  fireEvent.click(line('Enough is'));
  const dims = () => sheet().getByLabelText('Gone over, it dims its light');
  expect(dims()).toBeChecked();
  fireEvent.click(dims());
  await save();
  expect((await goalOf('complete-suppers')).limit).toEqual({ max: 2, per: 'week', unit: 'days' });
  cleanup();

  await open('complete-midnight');
  fireEvent.click(line('Enough is'));
  expect(dims()).not.toBeChecked();
  fireEvent.click(dims());
  await save();
  expect((await goalOf('complete-midnight')).limit).toEqual({ max: 0, per: 'day', cap: 0.7 });
});

it('one with no number stays one, and can be ticked by hand', async () => {
  await open('complete-desk');
  fill(sheet().getByLabelText('Short name'), 'Out before dark');
  await save();
  const goal = await goalOf('complete-desk');
  for (const part of ['cadence', 'limit', 'measure', 'outcome', 'days']) expect(goal).not.toHaveProperty(part);
  const book = readHabits({ nowMs: NOW, profile: await getProfile(), observations: [] });
  expect(habitSummaries(book, 'work').find(row => row.goalId === 'complete-desk')).toMatchObject({ kind: 'qualitative', checkable: true, cadenceWords: null });
});

it('what an importance weighs is never a number on the page, and no area is set beside another', async () => {
  await savePreferences({ weights: FILE.weights }, 'journal');
  await open('complete-stretch');
  fireEvent.click(line('It is'));
  for (const choice of ['Essential', 'Important', 'Nice to have']) {
    fireEvent.click(sheet().getByLabelText(choice));
    expect(screen.getByRole('dialog').textContent).not.toMatch(/\b6\b|\bweigh|%|Kite loft|Boatshed|Family|than any/i);
  }
});
