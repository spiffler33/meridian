/**
 * The five areas.
 *
 * Three promises are pinned. An area's name is the owner's and its identity is
 * not: a rename moves nothing else, and an empty name is a way back. A goal is
 * a name first and a number only if one was asked for — and when it is a limit,
 * nothing on the screen can be read as something to reach. And a report is one
 * tap that can be taken back.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';

import { AREAS } from '../../direction/types';
import { SEEDS } from './dev/seeds';
import { button, fill, openArea, showDirection, tap, wordsOf } from './testing';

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
  /** A line of the editor, by what it is called. */
  const line = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}: `) });

  it('adds one with a name and a tap: counted when it happens, and a habit from then on', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Self');
    await tap(button('Add to Self'));

    expect(screen.getByLabelText('Name')).toHaveFocus();
    fill(screen.getByLabelText('Name'), '  An hour with a book ');
    await tap(button('Add'));

    const [goal] = (await now()).profile.goals;
    expect(goal).toMatchObject({
      area: 'self',
      kind: 'wish',
      name: 'An hour with a book',
      text: 'An hour with a book',
      sources: { manual: true, pulse: 'ask' },
      scope: 'journal',
      active: true,
    });
    expect(goalRow('An hour with a book')).toHaveTextContent('Counted when it happens');
    expect(button('Add to Self')).toHaveFocus();
  });

  it('has an answer on every line already, and opens one only when it is asked to', async () => {
    await showDirection({ ...SEEDS.empty, oldHabits: [{ id: 'oars', label: 'Oars out' }] });
    await openArea('Health');
    await tap(button('Add to Health'));
    await tap(button('More about it'));
    const form = within(screen.getByRole('form', { name: 'Add to Health' }));
    expect(form.getAllByRole('button').map(one => one.getAttribute('aria-label') ?? one.textContent)).toEqual([
      'Enough is: When it happens',
      'It is: Important',
      'Asked on: Every day',
      'Recorded by: My taps, notes ask first',
      'Also called: Nothing else',
      'Starts: No particular day',
      'Old checklist: Not counted here',
      'In your own words: The name says it',
      'Kept: On all my devices',
      'Add',
      'Cancel',
    ]);
    expect(form.queryByRole('radio')).toBeNull();
    expect(line('Enough is')).toHaveFocus();
  });

  it('says what each line has become as it is chosen, and writes all of it at once', async () => {
    const { gateway, now } = await showDirection({ ...SEEDS.empty, oldHabits: [{ id: 'oars', label: 'Oars out' }] });
    await openArea('Health');
    await tap(button('Add to Health'));
    await tap(button('More about it'));
    fill(screen.getByLabelText('Name'), 'Row');

    await tap(line('Enough is'));
    await tap(screen.getByLabelText('So often'));
    fill(screen.getByLabelText('At least'), '3');
    await tap(screen.getByLabelText('Days'));
    expect(line('Enough is')).toHaveTextContent('3 days a week');
    await tap(line('It is'));
    await tap(screen.getByLabelText('Essential'));
    await tap(line('Asked on'));
    await tap(screen.getByLabelText('Monday'));
    await tap(screen.getByLabelText('Thursday'));
    expect(line('Asked on')).toHaveTextContent('Monday and Thursday');
    await tap(line('Recorded by'));
    await tap(screen.getByLabelText('Write it down'));
    expect(line('Recorded by')).toHaveTextContent('My taps, notes write it down');
    await tap(line('Also called'));
    fill(screen.getByLabelText('Other names'), 'the boat\nout on the water');
    await tap(line('Starts'));
    fill(screen.getByLabelText('The first day it is asked'), '2027-01-04');
    await tap(line('Old checklist'));
    await tap(screen.getByLabelText('Oars out'));
    expect(gateway.fake.writes()).toEqual([]);
    await tap(button('Add'));

    expect(gateway.fake.writes()).toEqual(['saveGoal']);
    expect((await now()).profile.goals).toMatchObject([
      {
        kind: 'commitment',
        name: 'Row',
        cadence: { count: 3, per: 'week', unit: 'days' },
        importance: 'essential',
        days: [1, 4],
        sources: { manual: true, pulse: 'direct' },
        aliases: ['the boat', 'out on the water'],
        startDay: '2027-01-04',
        counts: { habits: ['oars'] },
      },
    ]);
    expect(goalRow('Row')).toHaveTextContent('Essential · 3 days a week');
  });

  it('adds a boundary as a ceiling and nothing else, and a ceiling of none as a sentence', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Work');
    await tap(button('Add to Work'));
    await tap(button('More about it'));
    fill(screen.getByLabelText('Name'), 'Calls on a Sunday');
    await tap(line('Enough is'));
    await tap(screen.getByLabelText('No more than'));
    expect(screen.getByText('A boundary. Its circle says a day was clear.')).toBeInTheDocument();
    expect(screen.queryByLabelText('At least')).toBeNull();
    fill(screen.getByLabelText('At most'), '0');
    await tap(button('Add'));

    const [goal] = (await now()).profile.goals;
    expect(goal).toMatchObject({ kind: 'limit', limit: { max: 0, per: 'week' } });
    expect(goal.cadence).toBeUndefined();
    expect(goalRow('Calls on a Sunday')).toHaveTextContent('Not at all');
  });

  it('keeps a sentence as one, and offers nothing a sentence has no use for', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openArea('Self');
    await tap(button('Add to Self'));
    await tap(button('More about it'));
    fill(screen.getByLabelText('Name'), 'Leave room');
    await tap(line('Enough is'));
    await tap(screen.getByLabelText('Only words'));
    expect(screen.queryByRole('button', { name: /^Recorded by/ })).toBeNull();
    await tap(button('Add'));
    const [goal] = (await now()).profile.goals;
    expect(goal).not.toHaveProperty('sources');
    expect(wordsOf(goalRow('Leave room'))).toBe('Leave roomEditRemove');
  });

  it('never draws a limit as a target, a count so far or something left', async () => {
    const { container } = await showDirection(SEEDS.populated);
    await openArea('Health');

    const row = goalRow('Coffee, and only before lunch');
    expect(row).toHaveTextContent('At most twice a day');
    for (const word of ['at least', 'goal', 'target', 'left', 'remaining', 'so far', 'of 2', '%']) {
      expect(row.textContent?.toLowerCase()).not.toContain(word);
    }
    expect(container.querySelector('progress, meter, [role="progressbar"], [role="meter"]')).toBeNull();
  });

  it('says what is missing, on the field it is missing from, and writes nothing', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await openArea('Health');
    await tap(button('Add to Health'));
    expect(screen.queryByRole('alert')).toBeNull();

    await tap(button('Add'));
    const name = screen.getByLabelText('Name');
    expect(name).toHaveAccessibleDescription('Give it a name first.');
    expect(name).toBeInvalid();
    expect(name).toHaveFocus();

    fill(name, 'Walk');
    await tap(button('More about it'));
    await tap(line('Enough is'));
    await tap(screen.getByLabelText('So often'));
    fill(screen.getByLabelText('At least'), 'three');
    // Folded away, it is opened again to say so.
    await tap(line('Enough is'));
    await tap(button('Add'));
    expect(screen.getByLabelText('At least')).toHaveAccessibleDescription('A whole number, 1 to 1000.');
    expect(screen.getByLabelText('At least')).toHaveFocus();
    // One more than any reader of the record would give back.
    fill(screen.getByLabelText('At least'), '1001');
    await tap(button('Add'));
    expect(gateway.fake.writes()).toEqual([]);
  });

  it('still shows one a settings file paused', async () => {
    const seed = structuredClone(SEEDS.populated);
    seed.goals[0].active = false;
    await showDirection(seed);
    await openArea('Health');

    expect(goalRow('Move enough to sleep well')).toHaveTextContent('Paused · Protected · 3 a week');
  });

  it('edits one in place, and a number changes sides with what it is', async () => {
    const { now } = await showDirection(SEEDS.populated);
    await openArea('Health');

    await tap(button('Edit Move enough to sleep well'));
    expect(screen.getByLabelText('Short name')).toHaveValue('');
    expect(line('In your own words')).toHaveTextContent('Move enough to sleep well');
    await tap(line('Enough is'));
    expect(screen.getByLabelText('At least')).toHaveValue('3');
    await tap(screen.getByLabelText('No more than'));
    await tap(button('Save'));

    const goal = (await now()).profile.goals.find(entry => entry.id === 'g-move');
    expect(goal).toMatchObject({ kind: 'limit', limit: { max: 3, per: 'week' }, text: 'Move enough to sleep well' });
    expect(goal?.cadence).toBeUndefined();
    expect(button('Edit Move enough to sleep well')).toHaveFocus();
  });

  it('gives one a short name, and keeps the sentence under it', async () => {
    await showDirection(SEEDS.populated);
    await openArea('Health');
    await tap(button('Edit Move enough to sleep well'));
    fill(screen.getByLabelText('Short name'), 'Move');
    await tap(button('Save'));
    expect(goalRow('Move')).toHaveTextContent('MoveMove enough to sleep well');
    expect(button('Edit Move')).toBeInTheDocument();
  });

  it('leaves everything as it was on Cancel, and on Escape', async () => {
    const { gateway } = await showDirection(SEEDS.populated);
    await openArea('Health');

    await tap(button('Edit Move enough to sleep well'));
    fill(screen.getByLabelText('Short name'), 'Something else');
    await tap(button('Cancel'));
    expect(goalRow('Move enough to sleep well')).toBeInTheDocument();

    await tap(button('Edit Move enough to sleep well'));
    fireEvent.keyDown(screen.getByLabelText('Short name'), { key: 'Escape' });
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
    await tap(line('In your own words'));
    expect(screen.getByLabelText('My intention for 2027')).not.toBeChecked();
    await tap(button('Save'));
    expect((await now()).profile.goals.find(goal => goal.id === 'g-replies')?.intentionYear).toBe(2026);

    await tap(button('Edit Answer what is consequential, then stop'));
    await tap(line('In your own words'));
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
    await tap(button('Kept: On all my devices'));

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
    fill(screen.getByLabelText('Name'), 'Nothing in particular');
    await tap(button('More about it'));
    await tap(button('Kept: On all my devices'));
    await tap(screen.getByLabelText('Keep on this device only'));
    await tap(button('Add'));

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
