/**
 * The Direction page as a whole.
 *
 * The brief's hardest requirement is a negative one: a page nobody has touched
 * is a finished page. So that is pinned first — every section present, each a
 * sentence, nothing asked for — and then what the shell owes whatever happens:
 * a way back to the lake, the doors to the older tools, and the backup line,
 * none of which wait for a read that may have failed.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

import { DirectionView } from './DirectionView';
import { SEEDS } from './direction/dev/seeds';
import { createFakeGateway } from './direction/fakeGateway';
import { button, forgetLayers, showDirection, tap, turn } from './direction/testing';

vi.mock('../components/BackupStatus', () => ({ BackupStatus: () => <span>backup line</span> }));

afterEach(() => {
  cleanup();
  forgetLayers();
});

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
    const { gateway, container } = await showDirection(SEEDS.empty);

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

describe('the frame', () => {
  it('leads back to the lake', async () => {
    const { onViewChange } = await showDirection(SEEDS.populated);

    await tap(button('Back to Lakeside'));

    expect(onViewChange).toHaveBeenCalledWith('now');
  });

  it.each([
    ['Tower', 'tower'],
    ['Habits', 'habits'],
    ['Pulse history', 'pulse'],
    ['Read', 'read'],
    ['Year', 'year'],
    ['Settings', 'settings'],
  ])('has a door to %s', async (label, view) => {
    const { onViewChange } = await showDirection(SEEDS.empty);

    await tap(button(label));

    expect(onViewChange).toHaveBeenCalledWith(view);
  });

  it('ends with the backup line', async () => {
    const { container } = await showDirection(SEEDS.empty);
    const line = screen.getByText('backup line');
    const last = [...container.querySelectorAll('section')].at(-1);

    expect(last?.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('keeps its headings in order with everything open', async () => {
    await showDirection(SEEDS.break);
    for (const row of screen.getAllByRole('button', { expanded: false })) await tap(row);

    expectOrderedHeadings();
  });
});

describe('reading', () => {
  it('says so when the page cannot be read, keeps the doors open, and tries again on request', async () => {
    const gateway = createFakeGateway(SEEDS.populated);
    gateway.fake.failNext('load');
    render(<DirectionView gateway={gateway} onViewChange={vi.fn()} />);
    await turn();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This page could not be read from this device. Nothing has been changed.'
    );
    expect(button('Tower')).toBeInTheDocument();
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
    expect(screen.getByRole('heading', { level: 1, name: 'Back to training' })).toBeInTheDocument();
  });
});

describe('the place on the page', () => {
  function scrolledTo(y: number): void {
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(y);
  }
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is left in the entry that Back returns to, and the next view starts at its own top', async () => {
    window.history.replaceState({ layers: [], other: 'kept' }, '', '/');
    const { onViewChange } = await showDirection(SEEDS.empty);
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    onViewChange.mockImplementation(() => {
      // By the time the view changes, both are already done.
      expect(window.history.state).toEqual({ layers: [], other: 'kept', directionY: 1240 });
      expect(scrollTo).toHaveBeenCalledWith(0, 0);
    });
    scrolledTo(1240);

    await tap(button('Year'));

    expect(onViewChange).toHaveBeenCalledWith('year');
  });

  it('is returned to once the page is drawn, and used up', async () => {
    window.history.replaceState({ directionY: 1240, other: 'kept' }, '', '/');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    await showDirection(SEEDS.empty);

    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 1240);
    expect(window.history.state).toEqual({ other: 'kept' });
  });

  it('is the top for anyone arriving any other way', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    await showDirection(SEEDS.empty);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('before a gateway is wired', () => {
  it('is its doors and its backup line', () => {
    const onViewChange = vi.fn();
    render(<DirectionView onViewChange={onViewChange} />);

    expect(button('Back to Lakeside')).toBeInTheDocument();
    expect(button('Tower')).toBeInTheDocument();
    expect(screen.getByText('backup line')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
