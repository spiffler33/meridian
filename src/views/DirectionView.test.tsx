/**
 * The Direction page as a whole.
 *
 * The brief's hardest requirement is a negative one: a page nobody has touched
 * is a finished page. So that is pinned first — every section present, each a
 * sentence, nothing asked for — and then what the shell owes whatever happens:
 * the destinations, the way into Settings and the backup line, none of which
 * wait for a read that may have failed.
 *
 * This page used to draw its own frame: a way back to the lake, and a menu at
 * the foot called More that repeated the old rail. Both are gone and the frame
 * is the shell's, so the tests of the frame stand the page in the shell it is
 * shown in. What the shell does on every page alike is in `Layout.test.tsx`, and
 * where a page was scrolled to is in `lib/place.test.ts` and
 * `hooks/useNavigation.test.ts`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';

import { Layout } from '../components/Layout';
import type { ViewType } from '../types';
import { DirectionView } from './DirectionView';
import { SEEDS } from './direction/dev/seeds';
import type { FakeSeed } from './direction/fakeGateway';
import { createFakeGateway } from './direction/fakeGateway';
import { button, forgetLayers, showDirection, tap, turn } from './direction/testing';

vi.mock('../components/BackupStatus', () => ({
  BackupStatus: () => <span>backup line</span>,
  useBackupTrouble: () => false,
}));

afterEach(() => {
  cleanup();
  forgetLayers();
});

/** The page as the app shows it: in the shell. */
async function showInShell(seed: FakeSeed, before?: (gateway: ReturnType<typeof createFakeGateway>) => void) {
  const gateway = createFakeGateway(seed);
  before?.(gateway);
  const onViewChange = vi.fn<(view: ViewType) => void>();
  const { container } = render(
    <Layout currentView="direction" onViewChange={onViewChange} onCapture={vi.fn()}>
      <DirectionView gateway={gateway} onViewChange={onViewChange} />
    </Layout>
  );
  await turn();
  return { gateway, onViewChange, container };
}

/** Heading levels in document order. */
function outline(): number[] {
  return screen.getAllByRole('heading').map(heading => Number(heading.tagName.slice(1)));
}

function expectOrderedHeadings(): void {
  const levels = outline();
  expect(levels[0]).toBe(1);
  expect(levels.filter(level => level === 1)).toHaveLength(1);
  levels.reduce((before, level) => {
    expect(level).toBeLessThanOrEqual(before + 1);
    return level;
  });
}

describe('a page nobody has touched', () => {
  it('is complete, asks for nothing, and reports nothing wrong', async () => {
    const { gateway, container } = await showInShell(SEEDS.empty);

    expect(screen.getByRole('main', { name: 'Direction' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    // No form, no field, no box to tick, and nothing that measures.
    expect(container.querySelector('form, input, textarea, select, progress, meter')).toBeNull();
    expect(container.textContent).not.toMatch(/[%!]/);
    expectOrderedHeadings();
    expect(gateway.fake.writes()).toEqual([]);
  });
});

describe('the page in its shell', () => {
  it('ends with its last section: no menu, and nothing about backups, under it', async () => {
    const { container } = await showDirection(SEEDS.populated);

    expect(container.querySelector('nav, footer, header')).toBeNull();
    expect(screen.queryByRole('heading', { name: /more/i })).toBeNull();
    expect(screen.queryByText('backup line')).toBeNull();
  });

  // What was the longest way round — a list of six at the foot of a long page —
  // is one control at the top of it.
  it('leads to Settings, which is on no menu', async () => {
    const { onViewChange } = await showInShell(SEEDS.populated);

    await tap(button('Settings'));

    expect(onViewChange.mock.calls).toEqual([['settings']]);
  });

  it('has one headline between the two of them, and everything under it in order', async () => {
    await showInShell(SEEDS.break);
    expectOrderedHeadings();

    const main = screen.getByRole('main');
    for (const row of within(main).getAllByRole('button', { expanded: false })) await tap(row);
    expectOrderedHeadings();
  });
});

describe('reading', () => {
  it('says so when the page cannot be read, keeps every way out, and tries again on request', async () => {
    await showInShell(SEEDS.populated, (gateway) => gateway.fake.failNext('load'));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This page could not be read from this device. Nothing has been changed.'
    );
    expect(within(screen.getByRole('navigation', { name: 'Meridian' })).getAllByRole('button')).toHaveLength(5);
    expect(button('Settings')).toBeInTheDocument();
    expect(screen.getByText('backup line')).toBeInTheDocument();

    await tap(button('Try again'));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Project sign-off' })).toBeInTheDocument();
  });

  it('keeps showing what it had when a later read fails', async () => {
    const { gateway } = await showDirection(SEEDS.populated);
    gateway.fake.failNext('load');
    gateway.fake.announce();
    await turn();

    expect(screen.getByRole('alert')).toHaveTextContent('so it may be a little behind');
    expect(screen.getByRole('heading', { level: 1, name: 'Project sign-off' })).toBeInTheDocument();
  });

  it('follows a change made somewhere else, and stops listening when it goes', async () => {
    const { gateway, unmount } = await showDirection(SEEDS.empty);
    expect(gateway.fake.listeners()).toBe(1);

    await act(() => gateway.rename('build', 'Workshop'));
    await turn();
    expect(screen.getByRole('button', { name: /^Workshop/ })).toBeInTheDocument();

    unmount();
    expect(gateway.fake.listeners()).toBe(0);
  });

  it('reads again on coming back to the foreground, so a break does not outlive its Monday', async () => {
    const { gateway } = await showDirection(SEEDS.break);
    expect(screen.getByRole('heading', { level: 1, name: 'Time together' })).toBeInTheDocument();

    // The phone slept from Friday morning to a minute into Tuesday.
    gateway.fake.setNow(Date.parse('2027-01-05T00:01:00+08:00'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await turn();

    expect(screen.queryByRole('heading', { level: 1, name: 'Time together' })).toBeNull();
    // What begins that Tuesday is in force instead.
    const thisWeek = within(screen.getByRole('region', { name: 'This week' }));
    expect(thisWeek.getByText('Back to training')).toBeInTheDocument();
    expect(thisWeek.queryByText('Break with guests')).toBeNull();
  });
});
