/**
 * The five areas.
 *
 * Three promises are pinned. An area's name is the owner's and its identity is
 * not: a rename moves nothing else, and an empty name is a way back. A goal is
 * a sentence first and a number only if one was asked for — and when it is a
 * limit, nothing on the screen can be read as something to reach. And a report
 * is one tap that can be taken back.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';

import { AREAS } from '../../direction/types';
import { SEEDS } from './dev/seeds';
import { button, fill, openArea, showDirection, tap } from './testing';

vi.mock('../../components/BackupStatus', () => ({ BackupStatus: () => <span>backup line</span> }));

afterEach(cleanup);

function areas() {
  return within(screen.getByRole('region', { name: 'Areas' }));
}

/** The row holding a goal, found by the owner's own sentence. */
function goalRow(text: string): HTMLElement {
  const row = areas().getByText(text).closest('li');
  if (row === null) throw new Error(`no goal reading ${text}`);
  return row;
}

describe('the five rows', () => {
  it('are always five, in the order of the water, each with its light in words', async () => {
    await showDirection(SEEDS.populated);

    const rows = areas()
      .getAllByRole('heading', { level: 3 })
      .map(row => row.textContent);
    expect(rows).toEqual([
      'Health, some evidence this week',
      'Work, enough for now',
      'Family, some evidence this week',
      'Making, needs attention',
      'Self, nothing recorded yet',
    ]);
  });

  it('open in place, say that they did, and fold again', async () => {
    await showDirection(SEEDS.populated);
    const work = areas().getByRole('button', { name: /^Work/ });
    expect(work).toHaveAttribute('aria-expanded', 'false');

    await tap(work);
    expect(work).toHaveAttribute('aria-expanded', 'true');
    const panel = document.getElementById(work.getAttribute('aria-controls') ?? '');
    expect(panel).toHaveTextContent('Answer what is consequential, then stop');

    await tap(work);
    expect(work).toHaveAttribute('aria-expanded', 'false');
    expect(areas().queryByText('Answer what is consequential, then stop')).toBeNull();
  });

  it('ask for nothing when nothing is written', async () => {
    await showDirection(SEEDS.empty);
    await openArea('Self');

    expect(areas().getByText('Nothing written here.')).toBeInTheDocument();
  });
});

describe('the name', () => {
  it('is changed in place, and nothing about the area moves with it', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Build');

    await tap(button('Rename Build'));
    const field = screen.getByLabelText('Name');
    expect(field).toHaveFocus();
    fill(field, 'Workshop');
    await tap(button('Save'));

    expect((await now()).profile.preferences.labels.build).toBe('Workshop');
    // Still the fourth light.
    const order = areas().getAllByRole('heading', { level: 3 });
    expect(order[AREAS.indexOf('build')]).toHaveTextContent('Workshop');
    expect(button('Rename Workshop')).toHaveFocus();
  });

  it('goes back to the default when it is left empty', async () => {
    const { now } = await showDirection(SEEDS.populated);
    await openArea('Making');

    await tap(button('Rename Making'));
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Leave it empty to go back to Build.');
    fill(screen.getByLabelText('Name'), '   ');
    await tap(button('Save'));

    expect((await now()).profile.preferences.labels.build).toBe('Build');
    expect(button('Rename Build')).toBeInTheDocument();
  });

  it('keeps what was typed when the write is refused, and saves it the second time', async () => {
    const { gateway, now } = await showDirection(SEEDS.empty);
    await openArea('Build');
    await tap(button('Rename Build'));
    fill(screen.getByLabelText('Name'), 'Workshop');
    gateway.fake.failNext('rename');

    await tap(button('Save'));

    expect(screen.getByRole('alert')).toHaveTextContent('That was not saved. What you typed is still here; try again.');
    expect(screen.getByLabelText('Name')).toHaveValue('Workshop');
    expect((await now()).profile.preferences.labels.build).toBe('Build');

    await tap(button('Save'));
    expect((await now()).profile.preferences.labels.build).toBe('Workshop');
  });
});

describe('what enough means', () => {
  it('adds something protected, with a floor', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Health');
    await tap(button('Add to Health'));

    fill(screen.getByLabelText('In your own words'), '  Walk somewhere without a reason ');
    await tap(screen.getByLabelText('Protected'));
    await tap(screen.getByLabelText('Put a number on it'));
    fill(screen.getByLabelText('At least, how many times'), '3');
    await tap(button('Save'));

    expect((await now()).profile.goals).toMatchObject([
      {
        area: 'health',
        kind: 'commitment',
        text: 'Walk somewhere without a reason',
        cadence: { count: 3, per: 'week' },
        scope: 'journal',
        active: true,
      },
    ]);
    expect(goalRow('Walk somewhere without a reason')).toHaveTextContent('Protected · at least 3 times a week');
    expect(button('Add to Health')).toHaveFocus();
  });

  it('adds a wish with no number at all, and starts from a wish', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Self');
    await tap(button('Add to Self'));

    expect(screen.getByLabelText('A wish')).toBeChecked();
    fill(screen.getByLabelText('In your own words'), 'An hour with a book');
    await tap(button('Save'));

    const [goal] = (await now()).profile.goals;
    expect(goal).toMatchObject({ kind: 'wish', text: 'An hour with a book' });
    expect(goal.cadence).toBeUndefined();
    expect(goal.limit).toBeUndefined();
    expect(goalRow('An hour with a book')).toHaveTextContent('A wish');
  });

  it('adds a limit as a ceiling and nothing else', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Health');
    await tap(button('Add to Health'));

    fill(screen.getByLabelText('In your own words'), 'Late coffees');
    await tap(screen.getByLabelText('A limit'));
    expect(screen.getByText('A ceiling, never something to reach.')).toBeInTheDocument();
    await tap(screen.getByLabelText('Put a number on it'));
    expect(screen.queryByLabelText('At least, how many times')).toBeNull();
    fill(screen.getByLabelText('At most, how many times'), '1');
    await tap(screen.getByLabelText('A day'));
    await tap(button('Save'));

    const [goal] = (await now()).profile.goals;
    expect(goal.limit).toEqual({ max: 1, per: 'day' });
    expect(goal.cadence).toBeUndefined();
    expect(goalRow('Late coffees')).toHaveTextContent('A limit · at most once a day');
  });

  it('never draws a limit as a target, a count so far or something left', async () => {
    const { container } = await showDirection(SEEDS.populated);
    await openArea('Health');

    const row = goalRow('Coffee, and only before lunch');
    expect(row).toHaveTextContent('A limit · at most twice a day');
    for (const word of ['at least', 'goal', 'target', 'left', 'remaining', 'so far', 'of 2', '%']) {
      expect(row.textContent?.toLowerCase()).not.toContain(word);
    }
    expect(container.querySelector('progress, meter, [role="progressbar"], [role="meter"]')).toBeNull();
  });

  it('accepts a ceiling of none, and words it as a sentence', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Work');
    await tap(button('Add to Work'));
    fill(screen.getByLabelText('In your own words'), 'Calls on a Sunday');
    await tap(screen.getByLabelText('A limit'));
    await tap(screen.getByLabelText('Put a number on it'));
    fill(screen.getByLabelText('At most, how many times'), '0');
    await tap(button('Save'));

    expect((await now()).profile.goals[0].limit).toEqual({ max: 0, per: 'week' });
    expect(goalRow('Calls on a Sunday')).toHaveTextContent('A limit · not in any week');
  });

  it('says what is missing, on the field it is missing from, and writes nothing', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await openArea('Health');
    await tap(button('Add to Health'));
    expect(screen.queryByRole('alert')).toBeNull();

    await tap(button('Save'));
    const words = screen.getByLabelText('In your own words');
    expect(words).toHaveAccessibleDescription('Write a few words first.');
    expect(words).toBeInvalid();
    expect(words).toHaveFocus();

    fill(words, 'Walk');
    await tap(screen.getByLabelText('Put a number on it'));
    fill(screen.getByLabelText('At least, how many times'), 'three');
    await tap(button('Save'));
    expect(screen.getByLabelText('At least, how many times')).toHaveAccessibleDescription('A whole number, 1 to 1000.');
    expect(screen.getByLabelText('At least, how many times')).toHaveFocus();
    // One more than any reader of the record would give back.
    fill(screen.getByLabelText('At least, how many times'), '1001');
    await tap(button('Save'));
    expect(gateway.fake.writes()).toEqual([]);
  });

  it('still shows one a settings file paused', async () => {
    const seed = structuredClone(SEEDS.populated);
    seed.goals[0].active = false;
    await showDirection(seed);
    await openArea('Health');

    expect(goalRow('Move enough to sleep well')).toHaveTextContent('Paused · protected · at least 3 times a week');
  });

  it('edits one in place, and a number changes sides with its kind', async () => {
    const { now } = await showDirection(SEEDS.populated);
    await openArea('Health');

    await tap(button('Edit Move enough to sleep well'));
    expect(screen.getByLabelText('In your own words')).toHaveValue('Move enough to sleep well');
    expect(screen.getByLabelText('At least, how many times')).toHaveValue('3');
    await tap(screen.getByLabelText('A limit'));
    await tap(button('Save'));

    const goal = (await now()).profile.goals.find(entry => entry.id === 'g-move');
    expect(goal).toMatchObject({ kind: 'limit', limit: { max: 3, per: 'week' } });
    expect(goal?.cadence).toBeUndefined();
    expect(button('Edit Move enough to sleep well')).toHaveFocus();
  });

  it('leaves everything as it was on Cancel, and on Escape', async () => {
    const { gateway } = await showDirection(SEEDS.populated);
    await openArea('Health');

    await tap(button('Edit Move enough to sleep well'));
    fill(screen.getByLabelText('In your own words'), 'Something else');
    await tap(button('Cancel'));
    expect(goalRow('Move enough to sleep well')).toBeInTheDocument();

    await tap(button('Edit Move enough to sleep well'));
    fireEvent.keyDown(screen.getByLabelText('In your own words'), { key: 'Escape' });
    expect(goalRow('Move enough to sleep well')).toBeInTheDocument();
    expect(gateway.fake.writes()).toEqual([]);
  });

  it('removes in two taps, and a double tap on the first keeps it', async () => {
    const { now } = await showDirection(SEEDS.populated);
    await openArea('Health');
    const row = () => within(goalRow('Move enough to sleep well'));

    await tap(row().getByRole('button', { name: 'Remove Move enough to sleep well' }));
    // What sits where the first tap landed is the way out, not the way through.
    const asked = row().getByRole('group', { name: 'Remove Move enough to sleep well?' });
    expect(within(asked).getAllByRole('button')[0]).toHaveTextContent('Keep it');
    await tap(within(asked).getByRole('button', { name: 'Keep it' }));
    expect((await now()).profile.goals).toHaveLength(5);

    await tap(row().getByRole('button', { name: 'Remove Move enough to sleep well' }));
    await tap(row().getByRole('button', { name: 'Remove for good' }));
    expect((await now()).profile.goals.map(goal => goal.id)).not.toContain('g-move');
    expect(areas().queryByText('Move enough to sleep well')).toBeNull();
    // The control that was pressed is gone; the focus is not at the top of the page.
    expect(screen.getByRole('heading', { level: 2, name: 'Areas' })).toHaveFocus();
  });

  it('marks this year’s intention, and never clears another year’s', async () => {
    const seed = structuredClone(SEEDS.populated);
    seed.goals[2].intentionYear = 2026;
    const { now } = await showDirection(seed);
    await openArea('Work');

    await tap(button('Edit Answer what is consequential, then stop'));
    expect(screen.getByLabelText('My intention for 2027')).not.toBeChecked();
    await tap(button('Save'));
    expect((await now()).profile.goals.find(goal => goal.id === 'g-replies')?.intentionYear).toBe(2026);

    await tap(button('Edit Answer what is consequential, then stop'));
    await tap(screen.getByLabelText('My intention for 2027'));
    await tap(button('Save'));
    expect((await now()).profile.goals.find(goal => goal.id === 'g-replies')?.intentionYear).toBe(2027);
  });
});

describe('where a goal lives', () => {
  it('says when it is only here, and keeps it everywhere on request', async () => {
    const { now } = await showDirection(SEEDS.populated);
    await openArea('Health');
    const row = () => within(goalRow('Coffee, and only before lunch'));
    expect(row().getByText('Only on this device.')).toBeInTheDocument();
    // The ordinary case is not worth a line.
    expect(goalRow('Move enough to sleep well')).not.toHaveTextContent('journal');

    await tap(row().getByRole('button', { name: 'Keep on all my devices: Coffee, and only before lunch' }));

    expect((await now()).profile.goals.find(goal => goal.id === 'g-coffee')?.scope).toBe('journal');
    expect(row().queryByText('Only on this device.')).toBeNull();
  });

  it('goes the other way from inside the editor', async () => {
    const { now } = await showDirection(SEEDS.populated);
    await openArea('Health');
    await tap(button('Edit Move enough to sleep well'));

    expect(screen.getByText('In your journal, on all your devices.')).toBeInTheDocument();
    await tap(button('Keep on this device only: Move enough to sleep well'));
    await tap(button('Save'));

    expect((await now()).profile.goals.find(goal => goal.id === 'g-move')?.scope).toBe('device');
    expect(goalRow('Move enough to sleep well')).toHaveTextContent('Only on this device.');
  });

  it('can start a new one on this device only', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Self');
    await tap(button('Add to Self'));
    fill(screen.getByLabelText('In your own words'), 'Nothing in particular');
    await tap(screen.getByLabelText('Keep on this device only'));
    await tap(button('Save'));

    expect((await now()).profile.goals[0].scope).toBe('device');
  });
});

describe('saying how it is', () => {
  it.each([
    ['Enough for now', 'enough', 'enough for now'],
    ['Needs attention', 'attention', 'needs attention'],
    ['Going easy', 'ease', 'going easy for now'],
  ])('takes “%s” in one tap and gives it back in another', async (label, stance, words) => {
    const { gateway, now } = await showDirection(SEEDS.empty);
    const report = vi.spyOn(gateway, 'report');
    await openArea('Self');

    await tap(button(label));
    expect(report).toHaveBeenCalledWith({ areas: ['self'], stance });
    expect((await now()).lights.self.words).toBe(words);
    expect(areas().getByRole('status')).toHaveTextContent(`Noted: ${label.toLowerCase()}.`);

    await tap(button(`Undo ${label.toLowerCase()}`));
    expect((await now()).lights.self).toEqual({ state: 'unknown', words: 'nothing recorded yet' });
    expect(areas().getByRole('status')).toBeEmptyDOMElement();
  });

  it('carries a note, and only when one was written', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    const report = vi.spyOn(gateway, 'report');
    await openArea('Work');

    await tap(button('With a note'));
    expect(screen.getByLabelText('A note')).toHaveFocus();
    fill(screen.getByLabelText('A note'), ' two long days ');
    await tap(button('Going easy'));

    expect(report).toHaveBeenCalledWith({ areas: ['work'], stance: 'ease', note: 'two long days' });
    expect(screen.queryByLabelText('A note')).toBeNull();
  });

  it('keeps the note, and records nothing, when it is refused', async () => {
    const { gateway, now } = await showDirection(SEEDS.empty);
    await openArea('Work');
    await tap(button('With a note'));
    fill(screen.getByLabelText('A note'), 'two long days');
    gateway.fake.failNext('report');

    await tap(button('Needs attention'));

    expect(screen.getByRole('alert')).toHaveTextContent('That did not go through. Nothing was recorded; try again.');
    expect(screen.getByLabelText('A note')).toHaveValue('two long days');
    expect((await now()).lights.work.state).toBe('unknown');
  });

  it('still offers the undo after the row has been folded and opened again', async () => {
    await showDirection(SEEDS.empty);
    await openArea('Self');
    await tap(button('Enough for now'));
    await openArea('Self');
    await openArea('Self');

    expect(button('Undo enough for now')).toBeInTheDocument();
  });

  it('does not record the same thing twice, so that its undo really undoes it', async () => {
    const { gateway, now } = await showDirection(SEEDS.empty);
    await openArea('Self');
    await tap(button('Enough for now'));
    await tap(button('Enough for now'));
    expect(gateway.fake.writes()).toEqual(['report']);

    await tap(button('Undo enough for now'));
    expect((await now()).lights.self.state).toBe('unknown');
  });

  it('takes back only the last thing said', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Self');
    await tap(button('Enough for now'));
    await tap(button('Needs attention'));
    expect((await now()).lights.self.state).toBe('attention');

    await tap(button('Undo needs attention'));
    expect((await now()).lights.self.state).toBe('enough');
  });
});
