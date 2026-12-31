/**
 * This week, and "Why now?".
 *
 * What is pinned is that an influence can be ended without a prompt because the
 * way back is left exactly where the ending happened, and that a refusal is
 * said out loud rather than drawn as if it had worked.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';

import { SEEDS } from './dev/seeds';
import { fill, showDirection, tap, turn } from './testing';

vi.mock('../../components/BackupStatus', () => ({ BackupStatus: () => <span>backup line</span> }));

afterEach(cleanup);

/** The top of the page. The same contexts appear again further down it. */
function whyNow() {
  return within(screen.getByRole('region', { name: 'This week' }));
}

describe('the headline', () => {
  it('is the direction in the sky, with its detail and its reason', async () => {
    await showDirection(SEEDS.populated);

    expect(screen.getByRole('heading', { level: 1, name: 'Project sign-off' })).toBeInTheDocument();
    expect(screen.getByText('20 min · Due by 17:00')).toBeInTheDocument();
    expect(screen.getByText('You recorded it on Monday, with a due time and an estimate.')).toBeInTheDocument();
  });
});

describe('why now?', () => {
  it('names every influence, how far it runs and where it came from', async () => {
    await showDirection(SEEDS.break);

    expect(whyNow().getByText('Break with guests')).toBeInTheDocument();
    expect(whyNow().getByText('Through Monday · set here')).toBeInTheDocument();
    expect(whyNow().getByText('Lantern release')).toBeInTheDocument();
    expect(whyNow().getByText('Through 8 January · from a pulse')).toBeInTheDocument();
  });

  it('says one plain sentence when there are none', async () => {
    await showDirection(SEEDS.empty);

    expect(screen.getByText('Nothing in particular. No context is in force.')).toBeInTheDocument();
  });

  it('ends one without asking, leaves its undo in the same place, and undoes it exactly', async () => {
    const { gateway, now } = await showDirection(SEEDS.break);
    const before = await now();

    await tap(whyNow().getByRole('button', { name: 'End Break with guests' }));

    expect((await now()).influences.map(influence => influence.label)).toEqual(['Lantern release']);
    // The headline has moved on with it; the row it left is still the first.
    expect(whyNow().getByRole('heading', { level: 1, name: 'Lantern release' })).toBeInTheDocument();
    const rows = whyNow().getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Break with guestsEnded');
    // And the way back is where the focus is.
    const undo = within(rows[0]).getByRole('button', { name: 'Undo ending Break with guests' });
    expect(undo).toHaveFocus();

    await tap(undo);

    expect(await now()).toEqual(before);
    expect(whyNow().getByText('Through Monday · set here')).toBeInTheDocument();
    expect(whyNow().queryByText('Ended')).toBeNull();
    expect(gateway.fake.writes()).toEqual(['endContext', 'reviveContext']);
  });

  it('says so when the end is refused, and leaves the influence standing', async () => {
    const { gateway } = await showDirection(SEEDS.break);
    gateway.fake.failNext('endContext');

    await tap(whyNow().getByRole('button', { name: 'End Break with guests' }));

    expect(whyNow().getByRole('alert')).toHaveTextContent('It was not ended. Nothing has changed; try again.');
    expect(whyNow().getByText('Through Monday · set here')).toBeInTheDocument();
    // Whatever the gateway threw is not for reading.
    expect(document.body).not.toHaveTextContent('fake:');
  });

  it('opens the context where it stands, and changes the day it runs through', async () => {
    const { now } = await showDirection(SEEDS.break);

    await tap(whyNow().getByRole('button', { name: 'Edit Break with guests' }));
    const editor = within(whyNow().getByRole('form', { name: 'Edit Break with guests' }));
    fill(editor.getByLabelText('Through'), '2027-01-03');
    await tap(editor.getByRole('button', { name: 'Save' }));

    expect((await now()).influences[0].through).toBe('2027-01-03');
    expect(whyNow().getByText('Through Sunday · set here')).toBeInTheDocument();
    // Focus is back on the control that opened it.
    expect(whyNow().getByRole('button', { name: 'Edit Break with guests' })).toHaveFocus();
  });

  it('drops the undo when the context was brought back, or removed, further down', async () => {
    const { gateway } = await showDirection(SEEDS.break);
    await tap(whyNow().getByRole('button', { name: 'End Break with guests' }));

    await gateway.removeContext('c-break');
    await turn();

    expect(screen.queryByRole('button', { name: 'Undo ending Break with guests' })).toBeNull();
    expect(whyNow().getByRole('button', { name: 'End Lantern release' })).toBeInTheDocument();
  });
});
