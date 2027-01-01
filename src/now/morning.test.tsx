/** The work morning in the Work light, against a stand-in port and Direction's own in-memory gateway. */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { resetLayersForTest } from '../lib/layers';
import { FIXTURES } from './dev/fixtures';
import { createHabitFixture } from './dev/habitFixture';
import { createHabitGateway } from './dev/habitGateway';
import { WITH_MORNING } from './dev/habitScenarios';
import { WORK_MORNING_ID } from '../direction';
import { NowView } from './NowView';
import { DOUBLE_TAP_MS } from './useHabits';
import type { NowModel } from './viewModel';

const TITLE = 'The work morning';
const nothing = () => undefined;
const goDirection = vi.fn();
const settled = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));
const aMoment = () => act(() => vi.advanceTimersByTime(DOUBLE_TAP_MS + 1));

function startAgain() {
  cleanup();
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
}

async function show(options = WITH_MORNING, at?: string) {
  const habits = createHabitFixture(options);
  const gateway = createHabitGateway(habits, options, at);
  const { view, lightDetail } = FIXTURES.habits;
  const commands = { act: nothing, undo: nothing, choose: nothing, goDirection, goRead: nothing, goYear: nothing, capture: nothing };
  const model: NowModel = { view, commands, lightDetail, explain: () => null, habits };
  render(<NowView model={model} gateway={gateway} />);
  fireEvent.click(light(/^Work/));
  await settled();
  return { habits, gateway };
}

const light = (name: RegExp) => within(screen.getByRole('group', { name: 'The five lights' })).getByRole('button', { name });
const sheet = () => screen.getByRole('dialog');
const circle = () => within(sheet()).getByRole('checkbox', { name: new RegExp(`^${TITLE}, `) });
const part = (name: string) => within(sheet()).getByRole('checkbox', { name });
const row = () => circle().closest('li')!;
const close = () => fireEvent.keyDown(sheet(), { key: 'Escape' });
const ripples = () => light(/^Work/).querySelectorAll('.now-ripple').length;

beforeEach(() => {
  startAgain();
  goDirection.mockClear();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  startAgain();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('comes first, with its month, its run in working days and what it is for', async () => {
  await show();
  expect(within(sheet()).getAllByRole('checkbox')[0]).toBe(circle());
  expect(row()).toHaveTextContent('By 14:00 on weekdays5 days in January · 3 days in a row');
  const parts = within(within(sheet()).getByRole('list', { name: 'What it is for' })).getAllByRole('checkbox');
  expect(parts.map(one => one.textContent)).toEqual(['Orders that cannot wait', 'A word with the crew', 'One lantern, finished']);
});

it('covered whole, says that it is and nothing else about it, with one ring', async () => {
  const { habits } = await show();
  fireEvent.click(circle());
  await settled();
  expect(habits.calls).toEqual([`check ${WORK_MORNING_ID} 2027-01-12`]);
  expect(circle()).toBeChecked();
  expect(sheet()).toHaveTextContent('The morning is covered.');
  expect(within(sheet()).queryByRole('list', { name: 'What it is for' })).toBeNull();
  expect(sheet().textContent).not.toMatch(/hour|more|extra|well done|!/i);
  close();
  expect(ripples()).toBe(1);
});

it('a part is a report and not the morning, can be taken back, and answers nothing on the water', async () => {
  const { habits, gateway } = await show();
  const report = vi.spyOn(gateway, 'report');
  fireEvent.click(part('A word with the crew'));
  await settled();
  expect(report).toHaveBeenCalledWith({ areas: ['work'], morningPart: 'crew' });
  expect(part('A word with the crew')).toBeChecked();
  expect(circle()).not.toBeChecked();
  expect(row()).toHaveTextContent('1 of 3 parts recorded');

  aMoment();
  fireEvent.click(part('A word with the crew'));
  await settled();
  expect(part('A word with the crew')).not.toBeChecked();
  expect(gateway.fake.writes()).toEqual(['report', 'retractReport']);
  expect(habits.calls).toEqual([]);
  close();
  expect(ripples()).toBe(0);
});

it('the last part covers it, and that is one ring', async () => {
  await show();
  for (const name of ['Orders that cannot wait', 'A word with the crew', 'One lantern, finished']) {
    fireEvent.click(part(name));
    await settled();
  }
  expect(circle()).toBeChecked();
  expect(within(sheet()).queryByRole('list', { name: 'What it is for' })).toBeNull();
  close();
  expect(ripples()).toBe(1);
});

it('a part that is not kept says so, and is not covered', async () => {
  const { gateway } = await show();
  gateway.fake.failNext('report');
  fireEvent.click(part('A word with the crew'));
  await settled();
  expect(part('A word with the crew')).not.toBeChecked();
  expect(within(row()).getByText(/^That was not saved/)).toBeInTheDocument();
});

it('past its cutoff it asks nothing and says nothing, and can still be ticked', async () => {
  const { habits } = await show(WITH_MORNING, '15:30');
  expect(within(sheet()).queryByRole('list', { name: 'What it is for' })).toBeNull();
  expect(row().textContent).not.toMatch(/not|miss|late|past/i);
  fireEvent.click(circle());
  await settled();
  expect(habits.calls).toHaveLength(1);
  expect(circle()).toBeChecked();
});

it('a weekend is a day off, and the run goes on over it', async () => {
  await show({ ...WITH_MORNING, today: '2027-01-16' });
  expect(within(sheet()).getByRole('img', { name: `${TITLE}, day off today` })).toBeInTheDocument();
  expect(within(sheet()).queryByRole('list', { name: 'What it is for' })).toBeNull();
});

it('has no way to say that it was not done, and is set up in Direction', async () => {
  await show();
  fireEvent.click(within(row()).getByRole('button', { name: /Open its month$/ }));
  await waitFor(() => expect(sheet()).toHaveAccessibleName(TITLE));
  expect(within(sheet()).queryByRole('button', { name: /^Not done/ })).toBeNull();
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Change the work morning in Direction' }));
  expect(goDirection).toHaveBeenCalledTimes(1);
});
