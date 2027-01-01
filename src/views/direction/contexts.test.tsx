/**
 * Contexts.
 *
 * What is pinned is the plan's argument with a season picker. Several can be
 * true at once and are all shown; "through Monday" includes Monday in the zone
 * it was chosen in; an open-ended one says how it fades; and ending one takes
 * nothing else with it and can be undone where it was done.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';

import { SEEDS } from './dev/seeds';
import { seedContext } from './fakeGateway';
import { button, fill, showDirection, showSetUp, tap, turn } from './testing';

vi.mock('../../components/BackupStatus', () => ({ BackupStatus: () => <span>backup line</span> }));

afterEach(cleanup);

function contexts() {
  return within(screen.getByRole('region', { name: 'Contexts' }));
}

function row(label: string): HTMLElement {
  const found = contexts().getByText(label).closest('li');
  if (found === null) throw new Error(`no context called ${label}`);
  return found;
}

const labels = () =>
  contexts()
    .getAllByRole('listitem')
    .map(item => item.querySelector('p')?.textContent);

describe('the list', () => {
  it('is one way in and not a sentence about having none', async () => {
    await showDirection(SEEDS.empty);

    expect(contexts().queryAllByRole('listitem')).toEqual([]);
    expect(contexts().getAllByRole('button').map(element => element.textContent)).toEqual(['Add a context']);
  });

  it('shows overlapping contexts together, each asking for its own thing', async () => {
    await showDirection(SEEDS.break);

    expect(labels()).toEqual([
      'Evening study',
      'Lantern release',
      'Break with guests',
      'Back to training',
      'Moving the workshop',
    ]);
    expect(row('Break with guests')).toHaveTextContent('31 December through 4 January');
    expect(row('Break with guests')).toHaveTextContent('Protecting this time for Family Self');
    expect(row('Break with guests')).toHaveTextContent('Pinned · shown as “Time together”');
    expect(row('Lantern release')).toHaveTextContent('28 December through 8 January');
    expect(row('Lantern release')).toHaveTextContent('Leaning toward Build');
    expect(row('Evening study')).toHaveTextContent('From 20 December, open-ended');
    expect(row('Evening study')).toHaveTextContent('Leaning toward Self 19:00 to 21:00 on weekdays');
    // Seven days on from the 30th, when it was last said to be true.
    expect(row('Evening study')).toHaveTextContent('Fades after 6 January');
  });

  it('separates what is coming, and what ended lately, from what is in force', async () => {
    await showDirection(SEEDS.break);

    const headings = contexts()
      .getAllByRole('heading', { level: 3 })
      .map(heading => heading.textContent);
    expect(headings).toEqual(['Coming up', 'Recently ended']);
    expect(row('Back to training')).toHaveTextContent('From 5 January, open-ended');
    expect(row('Moving the workshop')).toHaveTextContent('10 December through 29 December');
    expect(row('Moving the workshop')).toHaveTextContent('Going easy on Work Build');
    expect(row('Moving the workshop')).toHaveTextContent('Ended 27 December');
  });

  it('lets one that ended a while ago go', async () => {
    const seed = structuredClone(SEEDS.break);
    seed.nowMs = Date.parse('2027-01-11T08:15:00+08:00');
    await showDirection(seed);

    // Fifteen local days after the 27th.
    expect(labels()).not.toContain('Moving the workshop');
    // One that ran out by itself on the 4th is still within reach, and can be extended.
    expect(within(row('Break with guests')).getByRole('button', { name: 'Edit Break with guests' })).toBeInTheDocument();
    expect(within(row('Break with guests')).queryByRole('button', { name: 'End Break with guests' })).toBeNull();
  });
});

describe('adding one', () => {
  it('takes a dated one, and the last day is included in its own zone', async () => {
    const { now } = await showDirection(SEEDS.empty);

    await tap(button('Add a context'));
    const form = within(screen.getByRole('form', { name: 'Add a context' }));
    expect(form.getByLabelText('Name')).toHaveFocus();
    expect(form.getByLabelText('From')).toHaveValue('2027-01-12');
    fill(form.getByLabelText('Name'), 'Cousins in town');
    fill(form.getByLabelText('From'), '2027-01-14');
    fill(form.getByLabelText('Through'), '2027-01-18');
    await tap(form.getByLabelText('Self'));
    await tap(form.getByLabelText('Family'));
    await tap(form.getByRole('button', { name: 'Save' }));

    const [context] = (await now()).profile.contexts;
    expect(context).toMatchObject({
      label: 'Cousins in town',
      startDay: '2027-01-14',
      endDay: '2027-01-18',
      zone: 'Asia/Singapore',
      // The order of the water, not the order of the taps.
      areas: ['family', 'self'],
      effect: 'protect',
      strength: 'soft',
      pinned: false,
      scope: 'journal',
    });
    // Monday the 18th is in it: it ends when Tuesday begins.
    expect(new Date(context.endMs ?? 0).toISOString()).toBe('2027-01-18T16:00:00.000Z');
    expect(row('Cousins in town')).toHaveTextContent('14 January through 18 January');
    expect(button('Add a context')).toHaveFocus();
  });

  it('takes an open-ended one, having said what open-ended means', async () => {
    const seed = { ...SEEDS.empty, openContextFadeDays: 10 };
    const { now } = await showDirection(seed);

    await tap(button('Add a context'));
    expect(
      screen.getByText(
        'Leave the last day empty if you do not know it. It then fades after 10 days, unless you say it is still true.'
      )
    ).toBeInTheDocument();
    fill(screen.getByLabelText('Name'), 'Slow mornings');
    await tap(screen.getByLabelText('Go easy on it'));
    await tap(button('Save'));

    const [context] = (await now()).profile.contexts;
    expect(context).toMatchObject({ label: 'Slow mornings', effect: 'ease', areas: [] });
    expect(context.endDay).toBeUndefined();
    expect(context.endMs).toBeUndefined();
    expect(row('Slow mornings')).toHaveTextContent('From 12 January, open-ended');
    expect(row('Slow mornings')).toHaveTextContent('Going easy on everything');
    expect(row('Slow mornings')).toHaveTextContent('Fades after 22 January');
  });

  it('collects the rest of it behind More', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await tap(button('Add a context'));
    expect(screen.queryByLabelText('Shown in the sky as')).toBeNull();

    await tap(button('More'));
    fill(screen.getByLabelText('Name'), 'Evening course');
    fill(screen.getByLabelText('Shown in the sky as'), 'An evening of your own');
    await tap(screen.getByLabelText('Lean toward it'));
    await tap(screen.getByLabelText('Only part of the day'));
    fill(screen.getByLabelText('From this time'), '19:30');
    fill(screen.getByLabelText('Until'), '00:00');
    await tap(screen.getByLabelText('Thursday'));
    await tap(screen.getByLabelText('Monday'));
    await tap(screen.getByLabelText('Pin it above other soft contexts'));
    await tap(screen.getByLabelText('Keep on this device only'));
    await tap(button('Save'));

    expect((await now()).profile.contexts[0]).toMatchObject({
      heading: 'An evening of your own',
      effect: 'emphasise',
      // Midnight as an end is the end of that day.
      window: { startMin: 1170, endMin: 1440, days: [1, 4] },
      pinned: true,
      scope: 'device',
    });
    expect(row('Evening course')).toHaveTextContent('Leaning toward this 19:30 to midnight on Monday and Thursday');
  });

  it('says a fixed one holds, and does not offer to pin it', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await tap(button('Add a context'));
    await tap(button('More'));
    await tap(screen.getByLabelText('Fixed'));

    expect(screen.queryByLabelText('Pin it above other soft contexts')).toBeNull();
    expect(screen.getByText(/Being fixed, it then holds until you end it\.$/)).toBeInTheDocument();
    fill(screen.getByLabelText('Name'), 'Workshop open day');
    await tap(button('Save'));

    expect((await now()).profile.contexts[0].strength).toBe('commitment');
    // Nothing about it fades, so nothing asks whether it is still true.
    expect(screen.queryByRole('button', { name: 'Still true: Workshop open day' })).toBeNull();
    expect(row('Workshop open day')).toHaveTextContent('Fixed');
  });

  it('says what is wrong with a day or a time, on its field, and writes nothing', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await tap(button('Add a context'));
    await tap(button('Save'));
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Give it a name first.');
    expect(screen.getByLabelText('Name')).toHaveFocus();

    fill(screen.getByLabelText('Name'), 'Backwards');
    fill(screen.getByLabelText('Through'), '2027-01-11');
    await tap(button('Save'));
    expect(screen.getByLabelText('Through')).toHaveAccessibleDescription('The last day is before the first.');
    expect(screen.getByLabelText('Through')).toHaveFocus();

    fill(screen.getByLabelText('Through'), '2027-01-12');
    fill(screen.getByLabelText('From'), '');
    await tap(button('Save'));
    expect(screen.getByLabelText('From')).toHaveAccessibleDescription('Choose the day it starts.');

    fill(screen.getByLabelText('From'), '2027-01-12');
    await tap(button('More'));
    await tap(screen.getByLabelText('Only part of the day'));
    await tap(button('Save'));
    expect(screen.getByLabelText('Until')).toHaveAccessibleDescription('Choose both times.');
    fill(screen.getByLabelText('From this time'), '21:00');
    fill(screen.getByLabelText('Until'), '19:00');
    await tap(button('Save'));
    expect(screen.getByLabelText('Until')).toHaveAccessibleDescription(
      'The end has to be after the start, on the same day.'
    );
    expect(gateway.fake.writes()).toEqual([]);
  });

  it('holds a name to the length a settings file will read back', async () => {
    await showDirection(SEEDS.empty);
    await tap(button('Add a context'));
    await tap(button('More'));

    expect(screen.getByLabelText('Name')).toHaveAttribute('maxlength', '60');
    expect(screen.getByLabelText('Shown in the sky as')).toHaveAttribute('maxlength', '60');
  });

  it('keeps every field as it was typed when the write is refused', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await tap(button('Add a context'));
    fill(screen.getByLabelText('Name'), 'Cousins in town');
    fill(screen.getByLabelText('Through'), '2027-01-18');
    await tap(screen.getByLabelText('Family'));
    gateway.fake.failNext('saveContext');

    await tap(button('Save'));

    expect(screen.getByRole('alert')).toHaveTextContent('That was not saved. What you typed is still here; try again.');
    expect(screen.getByLabelText('Name')).toHaveValue('Cousins in town');
    expect(screen.getByLabelText('Through')).toHaveValue('2027-01-18');
    expect(screen.getByLabelText('Family')).toBeChecked();
    expect(gateway.fake.writes()).toEqual([]);
  });

  it('survives a re-load from somewhere else while it is being typed', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await tap(button('Add a context'));
    fill(screen.getByLabelText('Name'), 'Half a thought');

    gateway.fake.announce();
    await turn();

    expect(screen.getByLabelText('Name')).toHaveValue('Half a thought');
  });
});

describe('changing one', () => {
  it('opens with everything it holds in view, and changes only what was changed', async () => {
    const { now } = await showDirection(SEEDS.break);
    const before = (await now()).profile.contexts.find(context => context.id === 'c-break');

    await tap(within(row('Break with guests')).getByRole('button', { name: 'Edit Break with guests' }));
    const form = within(contexts().getByRole('form', { name: 'Edit Break with guests' }));
    // It uses a heading and a pin, so those are not hidden behind More.
    expect(form.getByLabelText('Shown in the sky as')).toHaveValue('Time together');
    expect(form.getByLabelText('Pin it above other soft contexts')).toBeChecked();
    fill(form.getByLabelText('Through'), '2027-01-05');
    await tap(form.getByRole('button', { name: 'Save' }));

    const after = (await now()).profile.contexts.find(context => context.id === 'c-break');
    expect(after).toEqual({
      ...before,
      endDay: '2027-01-05',
      endMs: Date.parse('2027-01-06T00:00:00+08:00'),
      affirmedAtMs: SEEDS.break.nowMs,
    });
    expect(row('Break with guests')).toHaveTextContent('31 December through 5 January');
  });

  it('keeps the zone its days were chosen in, and says so', async () => {
    const seed = structuredClone(SEEDS.break);
    seed.contexts.push(
      seedContext({ id: 'c-away', label: 'Somewhere else', startDay: '2027-01-02', endDay: '2027-01-06', zone: 'Europe/Lisbon' })
    );
    const { now } = await showDirection(seed);

    await tap(button('Edit Somewhere else'));
    expect(screen.getByText('The last day is included. These days are in Europe/Lisbon.')).toBeInTheDocument();
    fill(screen.getByLabelText('Through'), '2027-01-07');
    await tap(button('Save'));

    const context = (await now()).profile.contexts.find(entry => entry.id === 'c-away');
    expect(context?.zone).toBe('Europe/Lisbon');
    expect(context?.endMs).toBe(Date.parse('2027-01-08T00:00:00Z'));
  });

  it('ends one in its place, with the undo under the same thumb, and leaves the others alone', async () => {
    const { gateway, now } = await showDirection(SEEDS.break);
    const before = await now();
    const order = labels();

    await tap(within(row('Lantern release')).getByRole('button', { name: 'End Lantern release' }));

    expect(labels()).toEqual(order);
    expect(row('Lantern release')).toHaveTextContent('Ended today');
    const undo = within(row('Lantern release')).getByRole('button', { name: 'Undo ending Lantern release' });
    expect(undo).toHaveFocus();
    const others = (list: typeof before.profile.contexts) => list.filter(context => context.id !== 'c-release');
    expect(others((await now()).profile.contexts)).toEqual(others(before.profile.contexts));

    await tap(undo);
    expect(await now()).toEqual(before);
    expect(gateway.fake.writes()).toEqual(['endContext', 'reviveContext']);
  });

  it('brings back one that was ended days ago', async () => {
    const seed = structuredClone(SEEDS.break);
    // Ended on the 27th, though it was to run to the 29th; brought back on the 28th.
    seed.nowMs = Date.parse('2026-12-28T09:00:00+08:00');
    await showDirection(seed);
    expect(row('Moving the workshop')).toHaveTextContent('Ended yesterday');

    await tap(within(row('Moving the workshop')).getByRole('button', { name: 'Undo ending Moving the workshop' }));

    expect(row('Moving the workshop')).not.toHaveTextContent('Ended');
    expect(within(row('Moving the workshop')).getByRole('button', { name: 'End Moving the workshop' })).toBeInTheDocument();
  });

  it('takes “still true” for an open-ended one, in one tap', async () => {
    const { now } = await showDirection(SEEDS.break);

    await tap(button('Still true: Evening study'));

    expect((await now()).profile.contexts.find(context => context.id === 'c-study')?.affirmedAtMs).toBe(
      SEEDS.break.nowMs
    );
    expect(row('Evening study')).toHaveTextContent('Fades after 8 January');
    expect(within(row('Evening study')).getByRole('status')).toHaveTextContent('Noted: still true today.');
    // A dated one has its own end and needs no such thing.
    expect(within(row('Break with guests')).queryByRole('button', { name: /^Still true/ })).toBeNull();
  });

  it('says when one has faded, and one tap brings it back', async () => {
    const seed = structuredClone(SEEDS.break);
    const study = seed.contexts.find(context => context.id === 'c-study');
    if (study) study.affirmedAtMs = Date.parse('2026-12-20T20:00:00+08:00');
    // A Friday evening, when it would otherwise be what the moment is about.
    seed.nowMs = Date.parse('2027-01-01T19:30:00+08:00');
    const { now } = await showDirection(seed);
    expect(row('Evening study')).toHaveTextContent('Faded after 27 December');
    expect((await now()).influences.map(influence => influence.label)).not.toContain('Evening study');

    await tap(button('Still true: Evening study'));

    expect(row('Evening study')).toHaveTextContent('Fades after 8 January');
    expect((await now()).influences.map(influence => influence.label)).toContain('Evening study');
  });

  it('gives an open-ended one its last day whole, and says faded only from the next', async () => {
    const seed = structuredClone(SEEDS.break);
    seed.nowMs = Date.parse('2027-01-06T10:00:00+08:00');
    const { unmount } = await showDirection(seed);
    // In the morning, outside its hours, it influences nothing and has still not faded.
    expect(row('Evening study')).toHaveTextContent('Fades after 6 January');
    unmount();

    seed.nowMs = Date.parse('2027-01-07T10:00:00+08:00');
    await showDirection(seed);
    expect(row('Evening study')).toHaveTextContent('Faded after 6 January');
  });

  it('does not ask whether something that has not begun is still true', async () => {
    await showDirection(SEEDS.break);

    expect(row('Back to training')).toHaveTextContent('From 5 January, open-ended');
    expect(row('Back to training')).not.toHaveTextContent('Fades');
    expect(screen.queryByRole('button', { name: 'Still true: Back to training' })).toBeNull();
  });

  it('removes one in two taps', async () => {
    const { now } = await showDirection(SEEDS.break);

    await tap(within(row('Lantern release')).getByRole('button', { name: 'Remove Lantern release' }));
    expect((await now()).profile.contexts).toHaveLength(5);
    await tap(within(row('Lantern release')).getByRole('button', { name: 'Remove for good' }));

    expect((await now()).profile.contexts.map(context => context.id)).not.toContain('c-release');
    expect(labels()).not.toContain('Lantern release');
  });

  it('says when it is only on this device, and keeps it everywhere on request', async () => {
    const { now } = await showDirection(SEEDS.break);
    expect(row('Evening study')).toHaveTextContent('Only on this device.');

    await tap(within(row('Evening study')).getByRole('button', { name: 'Keep on all my devices: Evening study' }));

    expect((await now()).profile.contexts.find(context => context.id === 'c-study')?.scope).toBe('journal');
    expect(row('Evening study')).not.toHaveTextContent('Only on this device.');
  });

  it('says so when something is refused, and changes nothing', async () => {
    const { gateway, now } = await showDirection(SEEDS.break);
    const before = await now();
    gateway.fake.failNext('affirmContext');

    await tap(button('Still true: Evening study'));

    expect(within(row('Evening study')).getByRole('alert')).toHaveTextContent(
      'That did not go through. Nothing has changed; try again.'
    );
    expect(await now()).toEqual(before);
  });
});

/** Set once, so it is in Settings; what it does to one context is said on that context. */
describe('how long an open-ended one lasts', () => {
  it('is said in Settings, and can be changed there', async () => {
    const { now } = await showSetUp(SEEDS.break);
    expect(screen.getByText(/An open-ended context fades after 7 days/)).toBeInTheDocument();

    await tap(button('Change when an open-ended context fades'));
    fill(screen.getByLabelText('Days until it fades'), '0');
    await tap(button('Save'));
    expect(screen.getByLabelText('Days until it fades')).toHaveAccessibleDescription('A whole number of days, 1 to 366.');
    fill(screen.getByLabelText('Days until it fades'), '1');
    await tap(button('Save'));

    expect((await now()).profile.preferences.openContextFadeDays).toBe(1);
    expect(screen.getByText(/An open-ended context fades after 1 day,/)).toBeInTheDocument();
  });

  it('is not on Direction, and nor is a sentence about having none', async () => {
    await showDirection(SEEDS.empty);
    expect(screen.queryByText(/An open-ended context fades/)).toBeNull();
    expect(screen.queryByText(/^None/)).toBeNull();
    expect(button('Add a context')).toBeInTheDocument();
  });
});
