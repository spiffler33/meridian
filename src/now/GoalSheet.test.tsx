/** Adding a habit to a light, and changing one, without leaving the lake. */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { openLayer, openLayers, resetLayersForTest } from '../lib/layers';
import { FIXTURES } from './dev/fixtures';
import { createHabitFixture } from './dev/habitFixture';
import { createHabitGateway } from './dev/habitGateway';
import { ORDINARY } from './dev/habitScenarios';
import { NowView } from './NowView';
import type { NowModel } from './viewModel';

const nothing = () => undefined;
const settled = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));

function startAgain() {
  cleanup();
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
}

function show() {
  const habits = createHabitFixture(ORDINARY);
  const gateway = createHabitGateway(habits, ORDINARY);
  const { view, lightDetail } = FIXTURES.habits;
  const commands = { act: nothing, undo: nothing, choose: nothing, goDirection: nothing, goRead: nothing, goYear: nothing, capture: nothing };
  const model: NowModel = { view, commands, lightDetail, explain: () => null, habits };
  render(<NowView model={model} gateway={gateway} />);
  return { habits, gateway };
}

const light = (name: RegExp) => within(screen.getByRole('group', { name: 'The five lights' })).getByRole('button', { name });
const button = (name: string | RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name });

beforeEach(() => {
  startAgain();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => {
  startAgain();
  vi.unstubAllGlobals();
});

it('two taps and a name, and it is a row with a circle', async () => {
  const { gateway } = show();
  fireEvent.click(light(/^Self/));
  await settled();
  fireEvent.click(button('Add a habit to Self'));
  // In the tap itself, or a phone would not bring its keyboard up.
  expect(screen.getByLabelText('Name')).toHaveFocus();
  expect(openLayers()).toEqual(['sheet:light:self', 'sheet:goal:add:self']);
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mend the nets' } });
  fireEvent.click(button('Add'));
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Self' })).toBeInTheDocument());
  expect(screen.getByRole('checkbox', { name: 'Mend the nets, nothing recorded today' })).toBeInTheDocument();
  expect(gateway.fake.writes()).toEqual(['saveGoal']);
});

it('a sentence can be counted, and is still the sentence it was', async () => {
  const { gateway } = show();
  fireEvent.click(light(/^Self/));
  await settled();
  fireEvent.click(button('Count it: An hour a day that belongs to nobody.'));
  expect(screen.getByLabelText('Just count it')).toBeChecked();
  fireEvent.change(screen.getByLabelText('Short name'), { target: { value: 'An hour' } });
  fireEvent.click(button('Save'));
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Self' })).toBeInTheDocument());
  expect((await gateway.load()).profile.goals.find(goal => goal.id === 'slowly')).toMatchObject({
    name: 'An hour',
    text: 'An hour a day that belongs to nobody.',
    sources: { manual: true, pulse: 'ask' },
  });
  expect(screen.getByRole('checkbox', { name: /^An hour, / })).toBeInTheDocument();
});

it('a habit is changed over its own month, and Back leaves it as it was', async () => {
  const { gateway } = show();
  fireEvent.click(light(/^Health/));
  await settled();
  fireEvent.click(button(/^Harbour swim.*Open its month$/));
  fireEvent.click(button('Change this habit'));
  expect(openLayers()).toEqual(['sheet:light:health', 'sheet:habit:swim', 'sheet:goal:edit:swim']);
  // Three papers, and one dialog.
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  act(() => window.history.back());
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Harbour swim' })).toBeInTheDocument());
  expect(gateway.fake.writes()).toEqual([]);
});

it('a write that is refused keeps the name in the field and says so', async () => {
  const { gateway } = show();
  fireEvent.click(light(/^Self/));
  await settled();
  fireEvent.click(button('Add a habit to Self'));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mend the nets' } });
  gateway.fake.failNext('saveGoal');
  fireEvent.click(button('Add'));
  await settled();
  expect(screen.getByRole('alert')).toHaveTextContent('That was not saved.');
  expect(screen.getByLabelText('Name')).toHaveValue('Mend the nets');
});

it('one that is gone is not made up', async () => {
  openLayer('sheet:goal:edit:gone');
  show();
  await settled();
  expect(screen.getByRole('dialog')).toHaveTextContent('It is no longer among what you keep here.');
});
