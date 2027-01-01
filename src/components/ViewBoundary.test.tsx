/**
 * The view boundary.
 *
 * Three things have to be true or it is worse than nothing: the shell must
 * survive the crash, changing view must clear it, and the error's own words
 * must never reach the screen. The last one is the secrets fence — anything
 * thrown near a token could be carrying one.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

import { useNavigation } from '../hooks/useNavigation';
import { parseAddress } from '../lib/routes';
import type { ViewType } from '../types';
import { ViewBoundary, WAYS_OUT } from './ViewBoundary';

const SECRET = 'github_pat_11ABCDEFG_this_should_never_be_rendered';

function Boom(): never {
  throw new Error(`request failed with ${SECRET}`);
}

/** React logs a caught error itself; the test is not about that noise. */
function quietly(run: () => void): void {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    run();
  } finally {
    spy.mockRestore();
  }
}

afterEach(cleanup);

describe('a view that throws while rendering', () => {
  it('leaves the shell standing and says which view died', () => {
    quietly(() => {
      render(
        <div>
          <nav>the five destinations</nav>
          <ViewBoundary view="year">
            <Boom />
          </ViewBoundary>
        </div>
      );
    });

    expect(screen.getByText('the year view stopped working')).toBeInTheDocument();
    expect(screen.getByText('the five destinations')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'reload' })).toBeInTheDocument();
  });

  // The old list was the six-item rail's, and so did not have Direction or Read
  // on it at all. This one is the five destinations and Settings, written out in
  // full, because on the day it is needed there is nothing else on the screen.
  it('offers a way out by itself, because Now has no shell around it', () => {
    // Now draws its own frame, with the navigation inside it. With nothing but
    // "reload" here a crash on the view a plain launch opens would be a phone
    // with no way out.
    quietly(() => {
      render(
        <ViewBoundary view="now">
          <Boom />
        </ViewBoundary>
      );
    });

    const ways = screen.getByRole('navigation', { name: 'other views' });
    const links = Array.from(ways.querySelectorAll('a')).map((a) => [a.textContent, a.getAttribute('href')]);
    expect(links).toEqual([
      ['direction', '#view=direction'],
      ['pulse history', '#view=pulse'],
      ['read', '#/read'],
      ['year', '#view=year'],
      ['settings', '#view=settings'],
    ]);
  });

  it.each(WAYS_OUT.map(({ view }) => view))('from a dead %s, offers every other way and not that one', (dead) => {
    quietly(() => {
      render(
        <ViewBoundary view={dead}>
          <Boom />
        </ViewBoundary>
      );
    });

    const ways = screen.getByRole('navigation', { name: 'other views' });
    const hrefs = Array.from(ways.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(WAYS_OUT.filter(({ view }) => view !== dead).map(({ href }) => href));
  });

  it.each(['tower', 'habits'] as const)('calls a dead %s what the page itself is called, and leads to all six', (view) => {
    quietly(() => {
      render(
        <ViewBoundary view={view}>
          <Boom />
        </ViewBoundary>
      );
    });

    expect(screen.getByText('the older records view stopped working')).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(WAYS_OUT.length);
  });

  it('never puts the error on screen', () => {
    let body = '';
    quietly(() => {
      const { container } = render(
        <ViewBoundary view="read">
          <Boom />
        </ViewBoundary>
      );
      body = container.textContent ?? '';
    });

    expect(body).not.toContain(SECRET);
    expect(body).not.toContain('request failed');
  });

  it('clears when the view changes, rather than latching for the session', () => {
    // The key is what does this: without it the fallback outlives the view it
    // was raised for and every other tab is dead too.
    const { rerender } = render(
      <ViewBoundary key="year" view="year">
        <div>a view that works</div>
      </ViewBoundary>
    );

    quietly(() => {
      rerender(
        <ViewBoundary key="year" view="year">
          <Boom />
        </ViewBoundary>
      );
    });
    expect(screen.getByText('the year view stopped working')).toBeInTheDocument();

    rerender(
      <ViewBoundary key="read" view="read">
        <div>the read view</div>
      </ViewBoundary>
    );
    expect(screen.getByText('the read view')).toBeInTheDocument();
    expect(screen.queryByText('the year view stopped working')).not.toBeInTheDocument();
  });

  it('renders the view untouched when nothing throws', () => {
    render(
      <ViewBoundary view="year">
        <div>the year view</div>
      </ViewBoundary>
    );

    expect(screen.getByText('the year view')).toBeInTheDocument();
  });
});

describe('the way out, through the real router', () => {
  /** The shell in miniature: nothing around the view, exactly as Layout leaves Now. */
  function BareShell({ dead }: { dead: ViewType }) {
    const nav = useNavigation();
    return (
      <ViewBoundary key={nav.view} view={nav.view}>
        {nav.view === dead ? <Boom /> : <p>the {nav.view} view, alive</p>}
      </ViewBoundary>
    );
  }

  afterEach(() => {
    window.location.hash = '';
  });

  // Every one of them, not one for all: a way out that leads somewhere else is
  // only found out on the day the app is broken.
  it.each(WAYS_OUT)('$name is an address the app answers with that view', ({ view, href }) => {
    expect(parseAddress(href).view).toBe(view);
  });

  it.each(WAYS_OUT.filter(({ view }) => view !== 'now'))(
    'the link to $name leaves a dead Now for a living view',
    async ({ view, name }) => {
      window.location.hash = '';
      quietly(() => {
        render(<BareShell dead="now" />);
      });
      expect(screen.getByText('the now view stopped working')).toBeInTheDocument();

      // What a tap on the link does: the address changes, and the router hears it.
      const link = screen.getByRole('link', { name });
      await act(async () => {
        window.location.hash = link.getAttribute('href') ?? '';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });

      await waitFor(() => expect(screen.getByText(`the ${view} view, alive`)).toBeInTheDocument());
      expect(screen.queryByText('the now view stopped working')).toBeNull();
    }
  );
});
