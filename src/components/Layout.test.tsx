/**
 * The shell around every page that is not Now.
 *
 * It used to be a rail of six items at the top and a menu of the same six at the
 * foot of Direction, and this file pinned the rail. What replaced both is one
 * navigation of five destinations, so what is pinned now is that there is one:
 * the same five on every page, nothing else that leads anywhere except the one
 * way back and the one way into Settings, and Pulse a sheet rather than a page.
 *
 * Positions are read off the document's order and never off a class name, which
 * could be edited without a test noticing.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

import type { ViewType } from '../types';
import { Dock } from './Dock';
import { Layout } from './Layout';

const backup = vi.hoisted(() => ({ trouble: false }));

// A marker rather than null: half of what is pinned here is where this line
// stands, and that needs something to be standing. The real one reads IndexedDB.
vi.mock('./BackupStatus', () => ({
  BackupStatus: () => <span>backup line</span>,
  useBackupTrouble: () => backup.trouble,
}));

const PAGES: readonly Exclude<ViewType, 'now'>[] = [
  'direction',
  'read',
  'year',
  'settings',
  'pulse',
  'tower',
  'habits',
];

beforeEach(() => {
  backup.trouble = false;
});
afterEach(cleanup);

function show(currentView: ViewType, children: React.ReactNode = <div>the view</div>) {
  const onViewChange = vi.fn<(view: ViewType) => void>();
  const onCapture = vi.fn<() => void>();
  const shell = (view: ViewType) => (
    <Layout currentView={view} onViewChange={onViewChange} onCapture={onCapture}>
      {children}
    </Layout>
  );
  const { container, rerender } = render(shell(currentView));
  return { container, onViewChange, onCapture, goTo: (view: ViewType) => rerender(shell(view)) };
}

const destinations = () => screen.getByRole('navigation', { name: 'Meridian' });

/** True when `first` comes before `second` in the document, and neither holds the other. */
function before(first: HTMLElement, second: HTMLElement): boolean {
  return first.compareDocumentPosition(second) === Node.DOCUMENT_POSITION_FOLLOWING;
}

describe('the one navigation', () => {
  it.each(PAGES)('is the same five in the same order on %s, and the only one there is', (view) => {
    show(view);

    const names = within(destinations())
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent);
    expect(names).toEqual(['Now', 'Direction', 'Pulse, capture a note', 'Read', 'Year']);
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
  });

  it.each([
    ['Now', 'now'],
    ['Direction', 'direction'],
    ['Read', 'read'],
    ['Year', 'year'],
  ] as const)('%s leads to %s', (name, view) => {
    const { onViewChange, onCapture } = show('settings');

    fireEvent.click(within(destinations()).getByRole('button', { name }));

    expect(onViewChange.mock.calls).toEqual([[view]]);
    expect(onCapture).not.toHaveBeenCalled();
  });

  it('Pulse opens capture over the page, inside the tap itself, and goes nowhere', () => {
    const { onViewChange, onCapture } = show('year');
    // A microphone may only be asked for during the owner's own gesture, so a
    // callback put off to a later task would open a sheet that cannot listen.
    let during = false;
    onCapture.mockImplementation(() => {
      during = true;
    });

    act(() => {
      within(destinations()).getByRole('button', { name: 'Pulse, capture a note' }).click();
      expect(during).toBe(true);
    });

    expect(onCapture).toHaveBeenCalledTimes(1);
    expect(onViewChange).not.toHaveBeenCalled();
  });

  it.each([
    ['direction', 'Direction'],
    ['read', 'Read'],
    ['year', 'Year'],
    // Under none of the five. Saying otherwise would be a guess at where they are.
    ['settings', null],
    ['pulse', null],
    ['tower', null],
    ['habits', null],
  ] as const)('on %s it says that here is %s', (view, here) => {
    show(view);

    const current = within(destinations())
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-current') === 'page')
      .map((button) => button.textContent);
    expect(current).toEqual(here === null ? [] : [here]);
  });
});

describe('what the old rail and the old menu led to', () => {
  // Tower and Habits are older records, opened by address. Pulse history is a
  // link in the capture sheet. None of them is offered by the shell of any page.
  it.each(PAGES)('is not offered on %s', (view) => {
    show(view);

    const offered = screen
      .getAllByRole('button')
      .map((button) => (button.getAttribute('aria-label') ?? button.textContent ?? '').toLowerCase());
    for (const gone of ['tower', 'habits', 'pulse', 'pulse history', 'week', 'more']) {
      expect(offered).not.toContain(gone);
    }
  });

  it('Settings is reached from Direction, and from no other page', () => {
    const { onViewChange } = show('direction');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onViewChange.mock.calls).toEqual([['settings']]);

    for (const view of PAGES.filter((page) => page !== 'direction')) {
      cleanup();
      show(view);
      expect(screen.queryByRole('button', { name: 'Settings' }), view).toBeNull();
    }
  });
});

describe('where this is', () => {
  it.each([
    ['read', 'Read'],
    ['year', 'Year'],
    ['settings', 'Settings'],
    ['pulse', 'Pulse history'],
    ['tower', 'Older records / Tower'],
    ['habits', 'Older records / Habits'],
  ] as const)('%s is named %s, in the heading and in the landmark', (view, name) => {
    show(view);

    expect(screen.getByRole('heading', { level: 1, name })).toBeInTheDocument();
    expect(screen.getByRole('main', { name })).toBeInTheDocument();
  });

  it('on Direction it is only a label, because that page has a headline of its own', () => {
    show('direction');

    expect(screen.getByRole('main', { name: 'Direction' })).toBeInTheDocument();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it.each([
    ['settings', 'Direction', 'direction'],
    ['pulse', 'Lakeside', 'now'],
    ['tower', 'Lakeside', 'now'],
    ['habits', 'Year', 'year'],
  ] as const)('%s hangs off %s and leads back to it', (view, name, back) => {
    const { onViewChange } = show(view);

    fireEvent.click(screen.getByRole('button', { name: `Back to ${name}` }));

    expect(onViewChange.mock.calls).toEqual([[back]]);
  });

  it.each(['direction', 'read', 'year'] as const)('%s is a destination and hangs off nothing', (view) => {
    show(view);
    expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
  });
});

describe('a keyboard that has just arrived', () => {
  it('is put on the name of the page when what it was on has gone', () => {
    const { goTo } = show('now', <button type="button">on the lake</button>);
    // Pressing it is what goes to the page, and the page does not have it.
    act(() => (document.activeElement as HTMLElement | null)?.blur());

    goTo('settings');

    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toHaveFocus();
  });

  it('is left in the navigation when that is what was pressed', () => {
    const { goTo } = show('read');
    const year = within(destinations()).getByRole('button', { name: 'Year' });
    act(() => year.focus());

    goTo('year');

    expect(within(destinations()).getByRole('button', { name: 'Year' })).toHaveFocus();
  });

  it('is not taken anywhere by a launch', () => {
    show('settings');
    expect(document.body).toHaveFocus();
  });
});

describe('Now', () => {
  it('draws its own frame, so the shell adds nothing at all to it', () => {
    const { container } = show('now');
    expect(container.innerHTML).toBe('<div>the view</div>');
  });
});

/**
 * The dock is the fix for a real bug rather than a tidy-up: both capture bars
 * used to be `fixed bottom-0`, which put them underneath the sticky footer and
 * sliced their placeholder in half. What makes that impossible is WHERE the bar
 * renders, so that is what is pinned.
 */
describe('what stays at the foot', () => {
  const bar = (
    <Dock>
      <span>what needs doing?</span>
    </Dock>
  );

  it("holds the page's own bar outside the page, directly above the destinations", () => {
    show('tower', bar);
    const docked = screen.getByText('what needs doing?');

    expect(screen.getByRole('main').contains(docked)).toBe(false);
    expect(before(screen.getByRole('main'), docked)).toBe(true);
    expect(before(docked, destinations())).toBe(true);
  });

  it('leaves a healthy backup as the last quiet line of the page, above all of that', () => {
    show('tower', bar);
    const line = screen.getByRole('contentinfo');

    expect(line).toHaveTextContent('backup line');
    expect(before(screen.getByRole('main'), line)).toBe(true);
    expect(before(line, screen.getByText('what needs doing?'))).toBe(true);
  });

  // It used to be pinned on every page on every day. It is pinned when there is
  // something to be told, which is the half that must never be lost: at the end
  // of the page a failure is, on a phone, several screens below the fold.
  it.each(PAGES)('a failed backup on %s is pinned above the destinations, and said once', (view) => {
    backup.trouble = true;
    show(view, bar);
    const line = screen.getByRole('contentinfo');

    expect(screen.getAllByText('backup line')).toHaveLength(1);
    expect(before(screen.getByText('what needs doing?'), line)).toBe(true);
    expect(before(line, destinations())).toBe(true);
    // In the strip that holds still: the navigation's own, and not the page's.
    expect(line.parentElement?.contains(destinations())).toBe(true);
    expect(line.parentElement?.contains(screen.getByRole('main'))).toBe(false);
  });

  it('once put right stays there to say so, and goes back to the end of the next page', () => {
    backup.trouble = true;
    const { goTo } = show('tower', bar);

    backup.trouble = false;
    goTo('tower');
    expect(before(screen.getByText('what needs doing?'), screen.getByRole('contentinfo'))).toBe(true);

    goTo('read');
    expect(before(screen.getByRole('contentinfo'), screen.getByText('what needs doing?'))).toBe(true);
    // And is not still waiting on the page it was put right on.
    goTo('tower');
    expect(before(screen.getByRole('contentinfo'), screen.getByText('what needs doing?'))).toBe(true);
  });
});
