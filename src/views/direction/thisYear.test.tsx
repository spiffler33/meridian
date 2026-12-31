/** This year: what was written, nothing about what was not, and the door to the Year view. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';

import { SEEDS } from './dev/seeds';
import { button, showDirection, tap } from './testing';

vi.mock('../../components/BackupStatus', () => ({ BackupStatus: () => <span>backup line</span> }));

afterEach(cleanup);

function section() {
  return within(screen.getByRole('region', { name: 'This year' }));
}

describe('this year', () => {
  it('lists the areas that have an intention, and no others', async () => {
    await showDirection(SEEDS.populated);

    expect(section().getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'FamilyDinner at the table, phones in the drawer',
      'MakingFinish the paper lantern and hang it somewhere',
    ]);
  });

  it('is one sentence when none is written, with no blank to fill', async () => {
    await showDirection(SEEDS.empty);

    expect(section().getByText('No intentions written for 2027.')).toBeInTheDocument();
    expect(section().getAllByRole('button').map(element => element.textContent)).toEqual(['Open the year']);
  });

  it('goes by the local year: at a minute past midnight, last year’s are last year’s', async () => {
    const seed = structuredClone(SEEDS.break);
    seed.goals[3].intentionYear = 2026;
    seed.nowMs = Date.parse('2026-12-31T23:59:00+08:00');
    const { unmount } = await showDirection(seed);
    expect(section().getAllByRole('listitem')).toHaveLength(1);
    expect(section().getByText('Dinner at the table, phones in the drawer')).toBeInTheDocument();
    unmount();

    seed.nowMs = Date.parse('2027-01-01T00:01:00+08:00');
    await showDirection(seed);
    expect(section().getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'BuildFinish the paper lantern and hang it somewhere',
    ]);
  });

  it('opens the year', async () => {
    const { onViewChange } = await showDirection(SEEDS.empty);
    await tap(button('Open the year'));
    expect(onViewChange).toHaveBeenCalledWith('year');
  });
});
