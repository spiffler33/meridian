/**
 * This week, and "Why now?".
 *
 * What is pinned is that the question gets one answer and nothing beside it
 * that denies it; that an influence can be ended without a prompt, because the
 * way back is left exactly where the ending happened; and that a refusal is
 * said out loud rather than drawn as if it had worked.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';

import { SEEDS } from './dev/seeds';
import { fill, showDirection, tap, turn, wordsOf } from './testing';

vi.mock('../../components/BackupStatus', () => ({ BackupStatus: () => <span>backup line</span> }));

afterEach(cleanup);

/** The top of the page. The same contexts appear again further down it. */
function whyNow() {
  return within(screen.getByRole('region', { name: 'This week' }));
}

/** Everything under the question, as it reads. */
function answer(): string {
  return wordsOf(screen.getByRole('region', { name: 'This week' })).split('Why now?')[1];
}

describe('the headline', () => {
  it('is the direction in the sky, with its detail', async () => {
    await showDirection(SEEDS.populated);

    expect(screen.getByRole('heading', { level: 1, name: 'Project sign-off' })).toBeInTheDocument();
    expect(screen.getByText('20 min · Due by 17:00')).toBeInTheDocument();
  });
});

describe('the answer to why now?', () => {
  it('is the reason, and nothing that denies it, when no context is in force', async () => {
    await showDirection({ ...SEEDS.populated, contexts: [] });

    // "No context is in force" under a reason reads as "there is no reason".
    expect(answer()).toBe('It is due by 17:00.');
    expect(whyNow().queryByRole('list')).toBeNull();
  });

  it('is the reason first, and then the contexts', async () => {
    await showDirection(SEEDS.break);

    expect(answer()).toMatch(/^You set this time aside through Monday, 4 January\.Break with guests/);
    expect(whyNow().getAllByRole('listitem')).toHaveLength(2);
  });

  it('is one sentence on a page nobody has touched', async () => {
    await showDirection(SEEDS.empty);

    expect(answer()).toBe('Nothing is recorded for this moment.');
  });

  it('is the contexts alone when they are all there is', async () => {
    await showDirection({ ...SEEDS.break, heading: { title: 'Today', detail: null, reason: null } });

    expect(answer()).toMatch(/^Break with guests/);
    expect(whyNow().getAllByRole('listitem')).toHaveLength(2);
  });

  // It said "No context is in force." An absence is not an answer, so where
  // there is none the question is not asked.
  it('is not asked for when there is no reason and nothing in force', async () => {
    await showDirection({ ...SEEDS.empty, heading: { title: 'Today', detail: null, reason: null } });

    expect(screen.queryByText('Why now?')).toBeNull();
    expect(screen.queryByText(/no context/i)).toBeNull();
  });
});

describe('what is in force', () => {
  it('is named, with how far it runs and where it came from', async () => {
    await showDirection(SEEDS.break);

    const [first, second] = whyNow().getAllByRole('listitem');
    expect(within(first).getByText('Break with guests')).toBeInTheDocument();
    expect(within(first).getByText('Through Monday · set here')).toBeInTheDocument();
    expect(within(second).getByText('Lantern release')).toBeInTheDocument();
    expect(within(second).getByText('Through 8 January · from a pulse')).toBeInTheDocument();
  });

  it('can be ended without a prompt, leaves its undo in the same place, and is undone exactly', async () => {
    const { gateway, now } = await showDirection(SEEDS.break);
    const before = await now();

    await tap(whyNow().getByRole('button', { name: 'End Break with guests' }));

    expect((await now()).influences.map(influence => influence.label)).toEqual(['Lantern release']);
    // The headline has moved on with it; the row it left is still the first.
    expect(whyNow().getByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument();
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

  it('is still standing when ending it is refused, and that is said', async () => {
    const { gateway } = await showDirection(SEEDS.break);
    gateway.fake.failNext('endContext');

    await tap(whyNow().getByRole('button', { name: 'End Break with guests' }));

    expect(whyNow().getByRole('alert')).toHaveTextContent('It was not ended. Nothing has changed; try again.');
    expect(whyNow().getByText('Through Monday · set here')).toBeInTheDocument();
    // Whatever the gateway threw is not for reading.
    expect(document.body).not.toHaveTextContent('fake:');
  });

  it('can be edited where it stands, down to the day it runs through', async () => {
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

  it('keeps no undo for one that was removed further down', async () => {
    const { gateway } = await showDirection(SEEDS.break);
    await tap(whyNow().getByRole('button', { name: 'End Break with guests' }));

    await gateway.removeContext('c-break');
    await turn();

    expect(screen.queryByRole('button', { name: 'Undo ending Break with guests' })).toBeNull();
    expect(whyNow().getByRole('button', { name: 'End Lantern release' })).toBeInTheDocument();
  });
});
