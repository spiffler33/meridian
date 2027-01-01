/**
 * The work-morning lens.
 *
 * Pinned: it is off until it is turned on, one tap covers the whole of it, a
 * part can be covered on its own, each can be taken back, and outside its
 * window the question is not on the screen at all — including the moment the
 * cutoff passes with the page left open.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, within } from '@testing-library/react';

import { LANTERN_MORNING, SEEDS } from './dev/seeds';
import { button, fill, showDirection, showSetUp, tap, turn } from './testing';

vi.mock('../../components/BackupStatus', () => ({ BackupStatus: () => <span>backup line</span> }));

afterEach(cleanup);

function section() {
  return within(screen.getByRole('region', { name: 'Work morning' }));
}

const buttons = () =>
  section()
    .getAllByRole('button')
    .map(element => element.textContent);

describe('setting one up', () => {
  it('is off, and one sentence, until it is asked for', async () => {
    const { now } = await showSetUp(SEEDS.empty);

    expect(
      section().getByText('Off. It keeps part of a working day for what matters most there, and stops asking at a cutoff.')
    ).toBeInTheDocument();
    expect(buttons()).toEqual(['Set one up']);
    expect((await now()).profile.preferences.workMorning).toBeNull();
  });

  it('keeps nothing it suggested until it is turned on', async () => {
    const { gateway, now } = await showSetUp(SEEDS.empty);

    await tap(button('Set one up: a work morning'));
    expect(section().getByLabelText('Starts')).toHaveValue('09:00');
    expect(section().getByLabelText('Part 1')).toHaveValue('Replies that matter');
    await tap(button('Cancel'));

    expect(gateway.fake.writes()).toEqual([]);
    expect((await now()).profile.preferences.workMorning).toBeNull();
    expect(button('Set one up: a work morning')).toHaveFocus();
  });

  it('takes the window, the days and the parts as they were left', async () => {
    const { now } = await showSetUp(SEEDS.empty);

    await tap(button('Set one up: a work morning'));
    fill(section().getByLabelText('Starts'), '08:30');
    fill(section().getByLabelText('Cutoff'), '11:45');
    await tap(section().getByLabelText('Friday'));
    fill(section().getByLabelText('Part 1'), 'Letters');
    await tap(button('Take out Direction for the team'));
    await tap(button('Add a part'));
    expect(section().getByLabelText('Part 3')).toHaveFocus();
    fill(section().getByLabelText('Part 3'), ' The hard page ');
    // An empty one is not a part.
    await tap(button('Add a part'));
    await tap(button('Turn on'));

    const lens = (await now()).profile.preferences.workMorning;
    expect(lens?.enabled).toBe(true);
    expect(lens?.window).toEqual({ startMin: 510, endMin: 705, days: [1, 2, 3, 4] });
    expect(lens?.parts.map(part => part.label)).toEqual(['Letters', 'One real piece of work', 'The hard page']);
    expect(new Set(lens?.parts.map(part => part.id)).size).toBe(3);
    expect(section().getByText('08:30 to 11:45 on Monday, Tuesday, Wednesday and Thursday')).toBeInTheDocument();
  });

  it('says so when the cutoff is before the start', async () => {
    const { gateway } = await showSetUp(SEEDS.empty);
    await tap(button('Set one up: a work morning'));
    fill(section().getByLabelText('Cutoff'), '08:00');
    await tap(button('Turn on'));

    expect(section().getByLabelText('Cutoff')).toHaveAccessibleDescription(
      'The end has to be after the start, on the same day.'
    );
    expect(gateway.fake.writes()).toEqual([]);
  });

  it('turns off without forgetting, back on as it was, and is forgotten only on purpose', async () => {
    const { now } = await showSetUp(SEEDS.populated);

    await tap(button('Turn off the work morning'));
    expect((await now()).profile.preferences.workMorning).toEqual({ ...LANTERN_MORNING, enabled: false });
    expect(section().getByText(/^Off\./)).toBeInTheDocument();
    await tap(button('Turn on the work morning'));
    expect((await now()).profile.preferences.workMorning).toEqual(LANTERN_MORNING);

    await tap(button('Turn off the work morning'));
    await tap(button('Remove the work morning'));
    await tap(button('Remove for good'));
    expect((await now()).profile.preferences.workMorning).toBeNull();
    expect(buttons()).toEqual(['Set one up']);
  });

  it('keeps the parts it had when it is edited, ids and all', async () => {
    const { now } = await showSetUp(SEEDS.populated);
    await tap(button('Edit the work morning'));
    fill(section().getByLabelText('Part 2'), 'A word with the team');
    await tap(button('Save'));

    expect((await now()).profile.preferences.workMorning?.parts).toEqual([
      LANTERN_MORNING.parts[0],
      { id: 'team', label: 'A word with the team' },
      LANTERN_MORNING.parts[2],
    ]);
  });
});

describe('covering a morning', () => {
  it('covers the whole of it in one tap, and takes it back in another', async () => {
    const { gateway, now } = await showDirection(SEEDS.morning);
    const report = vi.spyOn(gateway, 'report');

    await tap(button('The whole morning'));

    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({ areas: ['work'], morningPart: 'all' });
    expect((await now()).morning?.covered).toEqual(['all', 'replies', 'team', 'piece']);
    expect(section().getByRole('status')).toHaveTextContent('The whole morning is covered');
    // Nothing is left to tap but the way back: this is not a list to finish.
    expect(buttons()).toEqual(['Undo']);
    expect(section().queryByText('Tap what is covered')).toBeNull();

    await tap(button('Undo covering the whole morning'));
    expect((await now()).morning).toEqual({ inWindow: true, covered: [], reports: [] });
    expect(button('The whole morning')).toBeInTheDocument();
  });

  it('covers one part and leaves the others alone', async () => {
    const { now } = await showDirection(SEEDS.morning);

    await tap(button('Direction for the team'));

    expect((await now()).morning?.covered).toEqual(['team']);
    expect(section().getByRole('status')).toHaveTextContent('Direction for the team is covered');
    // The control that was pressed is gone; what took its place has the focus.
    expect(button('Undo covering Direction for the team')).toHaveFocus();
    expect(button('Replies that matter')).toBeInTheDocument();
    expect(button('The whole morning')).toBeInTheDocument();

    await tap(button('Undo covering Direction for the team'));
    expect((await now()).morning?.covered).toEqual([]);
    expect(button('Direction for the team')).toHaveFocus();
  });

  it('returns to the parts that were covered when the whole is taken back', async () => {
    const { now } = await showDirection(SEEDS.morning);
    await tap(button('Replies that matter'));
    await tap(button('The whole morning'));
    await tap(button('Undo covering the whole morning'));

    expect((await now()).morning?.covered).toEqual(['replies']);
    expect(button('Undo covering Replies that matter')).toBeInTheDocument();
  });

  it('shows what is known some other way as covered, with nothing to take back', async () => {
    const { gateway } = await showDirection(SEEDS.morning);
    const load = gateway.load.bind(gateway);
    vi.spyOn(gateway, 'load').mockImplementation(async () => ({
      ...(await load()),
      morning: { inWindow: true, covered: ['piece'], reports: [] },
    }));
    gateway.fake.announce();
    await turn();

    expect(section().getByRole('status')).toHaveTextContent('One real piece of work');
    expect(screen.queryByRole('button', { name: 'Undo covering One real piece of work' })).toBeNull();
  });

  it('says so when it is refused', async () => {
    const { gateway, now } = await showDirection(SEEDS.morning);
    gateway.fake.failNext('report');

    await tap(button('The whole morning'));

    expect(section().getByRole('alert')).toHaveTextContent('That did not go through; try again.');
    expect((await now()).morning?.covered).toEqual([]);
  });
});

describe('outside its window', () => {
  // Direction has nothing to say about a morning that is not now. What was set
  // up is in Settings, and is not asked about there either.
  it('does not ask, on either page', async () => {
    const { unmount } = await showDirection(SEEDS.populated);
    expect(screen.queryByRole('region', { name: 'Work morning' })).toBeNull();
    unmount();

    await showSetUp(SEEDS.populated);
    expect(buttons()).toEqual(['Turn off', 'Edit']);
    expect(section().getByText('09:00 to 12:30 on weekdays')).toBeInTheDocument();
    expect(section().getByText('Replies that matter · Direction for the team · One real piece of work')).toBeInTheDocument();
  });

  it('stops asking when the cutoff passes, and does not say a morning was missed', async () => {
    const { gateway } = await showDirection(SEEDS.morning);
    expect(button('The whole morning')).toBeInTheDocument();

    gateway.fake.setNow(Date.parse('2027-01-12T12:30:00+08:00'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await turn();

    expect(screen.queryByRole('region', { name: 'Work morning' })).toBeNull();
    expect(screen.queryByText(/missed|not covered|uncovered/i)).toBeNull();
  });
});
