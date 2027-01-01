/**
 * useNavigation: what is showing, on which day, and the history it is written
 * into.
 *
 * What every address means is `lib/routes.test.ts`, as a table. Here is what the
 * hook adds to it: what an address leaves out is filled in from the session and
 * the clock, an address is tidied where it stands rather than written again, and
 * a page is opened at its top or put back where it was left.
 *
 * The Read routes come first because they are a contract: citations resolve to
 * them and have to keep resolving.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { openLayers, resetLayersForTest } from '../lib/layers';
import { setOwnerZone } from '../lib/zone';
import { getToday } from '../utils/dates';
import { useNavigation } from './useNavigation';

function goTo(hash: string) {
  window.history.replaceState(null, '', hash);
}

afterEach(() => {
  goTo('/');
});

describe('reading a read route', () => {
  it('mounts the read view on the surface and item in the URL', () => {
    goTo('#/read/canon/risk-memos/04');
    const { result } = renderHook(() => useNavigation());

    expect(result.current.view).toBe('read');
    expect(result.current.read.surface).toBe('canon');
    expect(result.current.read.item).toEqual(['risk-memos', '04']);
  });

  it('keeps a two-part item whole, and a one-part item single', () => {
    goTo('#/read/raw/2026-08-18--sample-macro');
    const { result } = renderHook(() => useNavigation());

    expect(result.current.read.surface).toBe('raw');
    expect(result.current.read.item).toEqual(['2026-08-18--sample-macro']);
  });

  it('opens the pane bare when the route names no surface', () => {
    goTo('#/read');
    const { result } = renderHook(() => useNavigation());

    expect(result.current.view).toBe('read');
    expect(result.current.read.surface).toBe('tape');
    expect(result.current.read.item).toEqual([]);
  });

  it('falls back to a surface that exists rather than rendering nothing', () => {
    goTo('#/read/onepager/whatever');
    const { result } = renderHook(() => useNavigation());

    expect(result.current.view).toBe('read');
    // And without the item: `whatever` was named on a surface that is not here,
    // and asking another one for it would open something nobody cited.
    expect(result.current.read).toEqual({ surface: 'tape', item: [] });
  });

  it('leaves a segment that is not valid encoding as itself', () => {
    goTo('#/read/raw/100%25-broken');
    const { result } = renderHook(() => useNavigation());
    expect(result.current.read.item).toEqual(['100%-broken']);

    goTo('#/read/raw/100%-broken');
    const { result: malformed } = renderHook(() => useNavigation());
    expect(malformed.current.read.item).toEqual(['100%-broken']);
  });

  it('does not mistake another hash that starts the same way for a read route', () => {
    goTo('#/readings');
    const { result } = renderHook(() => useNavigation());
    // Not a read route, and not any other view's either: the default, which
    // since Meridian 2027 is Now rather than Tower.
    expect(result.current.view).toBe('now');
  });
});

describe('writing a read route', () => {
  it('puts the chosen tab in the URL', () => {
    const { result } = renderHook(() => useNavigation());

    act(() => result.current.setReadSurface('chart'));

    expect(window.location.hash).toBe('#/read/chart');
    expect(result.current.view).toBe('read');
  });

  it('drops the item when the tab changes', () => {
    goTo('#/read/canon/risk-memos/04');
    const { result } = renderHook(() => useNavigation());

    act(() => result.current.setReadSurface('library'));

    expect(window.location.hash).toBe('#/read/library');
    expect(result.current.read.item).toEqual([]);
  });

  it('carries a cited span through the address intact', () => {
    // A citation is an address, and the corpus quotes prose: the span it
    // names contains slashes, pipes, quotes and percent signs. If the hash
    // mangles any of them the tap lands at the top of the entry instead.
    const span = 'by 1890, 40% of railroad capitalization represented "water" | 1/4th of all track';
    const item = ['2025-12-18--railroad-buildout', 'prose', span];
    const { result } = renderHook(() => useNavigation());

    act(() => result.current.setReadRoute('raw', item));

    // Read back the way a reload or a back button would, not from memory.
    const reread = renderHook(() => useNavigation());
    expect(reread.result.current.read).toEqual({ surface: 'raw', item });
  });
});

describe('what a read route does not carry', () => {
  it('holds on to the date the session was already on', () => {
    goTo('#view=pulse&date=2026-01-05&year=2026');
    const { result } = renderHook(() => useNavigation());
    expect(result.current.selectedDate).toBe('2026-01-05');

    act(() => result.current.setReadSurface('tape'));
    act(() => {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    expect(result.current.view).toBe('read');
    expect(result.current.selectedDate).toBe('2026-01-05');
    expect(result.current.selectedYear).toBe(2026);
  });
});

/**
 * Back must always be a way out.
 *
 * An address the owner arrived on — typed, pasted, bookmarked, or reached with
 * Back — is tidied in place. It used to be rewritten to its long form as a NEW
 * history entry, so Back returned to the short form, which was rewritten
 * again: from `#view=tower` there was no leaving. Found in both engines the
 * night Now became the default.
 */
describe('an address the owner arrived on', () => {
  it('is tidied in place, not written as a new entry', () => {
    goTo('#view=pulse');
    const before = window.history.length;

    const { result } = renderHook(() => useNavigation());

    expect(result.current.view).toBe('pulse');
    // The long form, on the SAME entry.
    expect(window.location.hash).toContain('view=pulse');
    expect(window.location.hash).toContain('date=');
    expect(window.history.length).toBe(before);
  });

  it('does the same for the bare read route', () => {
    goTo('#/read');
    const before = window.history.length;

    renderHook(() => useNavigation());

    expect(window.location.hash).toBe('#/read/tape');
    expect(window.history.length).toBe(before);
  });

  it('keeps the open layers recorded on that entry', () => {
    window.history.replaceState({ layers: ['journal'] }, '', '#view=now');

    renderHook(() => useNavigation());

    // `#view=now` today is the clean address; the state came along.
    expect(window.location.hash).toBe('');
    expect(window.history.state).toEqual({ layers: ['journal'] });
  });

  it('still writes a new entry when the app itself moves', () => {
    const { result } = renderHook(() => useNavigation());
    const before = window.history.length;

    act(() => result.current.setView('records'));

    expect(window.location.hash).toContain('view=records');
    expect(window.history.length).toBe(before + 1);
  });

  it('gives Now its own entry when arriving from another view, so Back returns there', () => {
    goTo('#view=pulse');
    const { result } = renderHook(() => useNavigation());
    const before = window.history.length;

    act(() => result.current.setView('now'));

    expect(window.location.hash).toBe('');
    expect(window.history.length).toBe(before + 1);
  });
});

/**
 * Links from before the app was rearranged.
 *
 * Where each one lands is the table's to say. What is asked here is that it gets
 * there with its own day, in one step, and that Back is still a way out of it.
 */
describe('an address from an older Meridian', () => {
  it('Tower is the commitments over the lake, and one Back leaves the lake', async () => {
    window.history.pushState(null, '', '#view=tower&date=2026-01-10&year=2026');
    const { result } = renderHook(() => useNavigation());

    expect(result.current.view).toBe('now');
    expect(result.current.selectedDate).toBe(getToday());
    expect(window.location.hash).toBe('');
    expect(openLayers()).toEqual(['sheet:commitments']);

    act(() => window.history.back());
    await waitFor(() => expect(openLayers()).toEqual([]));
    expect(result.current.view).toBe('now');
  });

  it.each(['#view=today&date=2026-01-10&year=2026', '#view=habits&date=2026-01-10'])(
    '%s opens that day over its year, and one Back leaves the year',
    async address => {
      // A step of its own, so that nothing an earlier test left ahead of it counts.
      window.history.pushState(null, '', address);
      resetLayersForTest();
      const before = window.history.length;

      const { result } = renderHook(() => useNavigation());

      expect(result.current).toMatchObject({ view: 'year', selectedDate: '2026-01-10', selectedYear: 2026 });
      expect(window.location.hash).toBe('#view=year&date=2026-01-10&year=2026');
      // The sheet is one step over the page it is on, as if it had been tapped.
      expect(openLayers()).toEqual(['sheet:day:2026-01-10']);
      expect(window.history.length).toBe(before + 1);

      window.history.back();
      await vi.waitFor(() => expect(openLayers()).toEqual([]));
      expect(window.location.hash).toBe('#view=year&date=2026-01-10&year=2026');
    }
  );

  it('a week is its year, on its day, with nothing over it', () => {
    goTo('#view=week&date=2026-03-04&year=2025');
    resetLayersForTest();
    const before = window.history.length;
    const { result } = renderHook(() => useNavigation());
    expect(result.current).toMatchObject({ view: 'year', selectedDate: '2026-03-04', selectedYear: 2026 });
    expect(openLayers()).toEqual([]);
    expect(window.history.length).toBe(before);
  });

  it('with a day that never was opens no day at all', () => {
    goTo('#view=habits&date=2026-02-30');
    resetLayersForTest();
    const { result } = renderHook(() => useNavigation());
    expect(result.current.view).toBe('records');
    expect(openLayers()).toEqual([]);
  });
});

/**
 * Whose today. The lights went by the zone the owner lives by and the older
 * pages by the phone's, and after a flight they were on two dates.
 */
describe("the owner's day and the phone's", () => {
  afterEach(() => {
    vi.useRealTimers();
    setOwnerZone(null);
  });

  // 23:30 in UTC on the 11th: already the 12th in Singapore, still the 11th in New York.
  it.each([
    ['Asia/Singapore', '2027-01-12'],
    ['America/New_York', '2027-01-11'],
  ])('a session follows the owner to %s as soon as that is known', (zone, day) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-11T23:30:00Z'));
    goTo('#view=year');
    const { result } = renderHook(() => useNavigation());

    act(() => setOwnerZone(zone));

    expect(getToday()).toBe(day);
    expect(result.current.selectedDate).toBe(day);
  });
});

/**
 * Where the page was scrolled to. The five destinations are at the foot of every
 * page, at whatever depth it is, so each of these happens many times a day.
 */
describe('going from page to page', () => {
  let scrolledTo: ReturnType<typeof vi.fn>;
  let y = 0;

  beforeEach(() => {
    y = 0;
    scrolledTo = vi.fn((_x: number, to: number) => {
      y = to;
    });
    window.scrollTo = scrolledTo as unknown as typeof window.scrollTo;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
    // Every page here is a long one, and already drawn.
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The owner scrolls, once whatever brought them here is over, and the page comes to rest. */
  async function scroll(to: number): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 0));
    y = to;
    window.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 170));
  }

  /**
   * The browser's own Back or Forward, and everything it causes. It is the
   * address that is waited for: the event that says so also fires, late, for the
   * step before.
   */
  async function go(which: 'back' | 'forward'): Promise<void> {
    const leaving = window.location.href;
    await act(async () => {
      window.history[which]();
      await vi.waitFor(() => expect(window.location.href).not.toBe(leaving));
      await new Promise(resolve => setTimeout(resolve, 0));
    });
  }

  it('opens the next one at its top, and comes back to each where it was left', async () => {
    goTo('#view=year&date=2027-01-12&year=2027');
    const { result } = renderHook(() => useNavigation());
    await scroll(900);

    act(() => result.current.setView('direction'));
    expect(y).toBe(0);
    await scroll(300);

    await go('back');
    expect(result.current.view).toBe('year');
    expect(y).toBe(900);

    // Left by the browser and not by the app, and remembered all the same.
    await go('forward');
    expect(result.current.view).toBe('direction');
    expect(y).toBe(300);
  });

  it('does the same between two items in Read, which are two pages', async () => {
    goTo('#/read/tape');
    const { result } = renderHook(() => useNavigation());
    await scroll(1500);

    act(() => result.current.setReadRoute('raw', ['2026-12-24-a-made-up-entry']));
    expect(y).toBe(0);

    await go('back');
    expect(result.current.read.surface).toBe('tape');
    expect(y).toBe(1500);
  });

  it('goes to the top when asked for the page one is already on, and adds nothing to the history', async () => {
    goTo('#view=year&date=2027-01-12&year=2027');
    const { result } = renderHook(() => useNavigation());
    const entries = window.history.length;
    await scroll(900);

    act(() => result.current.setView('year'));

    expect(y).toBe(0);
    expect(window.history.length).toBe(entries);
  });

  it('keeps still while stepping from day to day', async () => {
    goTo('#view=pulse&date=2027-01-12&year=2027');
    const { result } = renderHook(() => useNavigation());
    await scroll(400);

    act(() => result.current.goToPreviousDay());
    await go('back');

    expect(result.current.selectedDate).toBe('2027-01-12');
    expect(scrolledTo).not.toHaveBeenCalled();
  });

  it('opens a link followed from a page at its top', async () => {
    goTo('#view=year&date=2027-01-12&year=2027');
    const { result } = renderHook(() => useNavigation());
    await scroll(900);

    // What a plain link does: the address changes, and nobody asked the app.
    await act(async () => {
      window.location.hash = '#view=settings';
      await vi.waitFor(() => expect(result.current.view).toBe('settings'));
    });

    expect(y).toBe(0);
  });

  it('puts a page that was reloaded back where it was, and moves a new one nowhere', async () => {
    goTo('#view=year&date=2027-01-12&year=2027');
    const first = renderHook(() => useNavigation());
    expect(scrolledTo).not.toHaveBeenCalled();
    await scroll(900);

    // The entry outlives the page. Everything else starts again, at the top.
    first.unmount();
    y = 0;
    renderHook(() => useNavigation());

    expect(y).toBe(900);
  });
});

/**
 * An app left open across midnight.
 *
 * The selected date is "today" until the owner chooses otherwise. It used to
 * stay whatever today was at launch, so a phone picked up on New Year's
 * morning opened Habits on 31 December and recorded the tick there.
 */
describe('the day turning while the app is open', () => {
  function pinClock(iso: string) {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(iso));
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves a session that was on today to the new today, and its year with it', () => {
    pinClock('2026-12-31T23:59:00');
    const { result } = renderHook(() => useNavigation());
    expect(result.current.selectedDate).toBe('2026-12-31');
    expect(result.current.selectedYear).toBe(2026);

    vi.setSystemTime(new Date('2027-01-01T00:01:00'));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(result.current.selectedDate).toBe('2027-01-01');
    expect(result.current.selectedYear).toBe(2027);
    // Still the clean address: Now, today.
    expect(window.location.hash).toBe('');
  });

  it('finds out on foreground, without waiting for the interval', () => {
    pinClock('2026-12-31T23:59:00');
    const { result } = renderHook(() => useNavigation());

    vi.setSystemTime(new Date('2027-01-01T07:30:00'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(result.current.selectedDate).toBe('2027-01-01');
  });

  it('leaves a date the owner chose exactly where it is', () => {
    pinClock('2026-12-31T23:59:00');
    goTo('#view=pulse&date=2026-12-20&year=2026');
    const { result } = renderHook(() => useNavigation());

    vi.setSystemTime(new Date('2027-01-01T00:01:00'));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(result.current.selectedDate).toBe('2026-12-20');
    expect(result.current.selectedYear).toBe(2026);
  });

  it('restates the address in place rather than adding an entry', () => {
    pinClock('2026-12-31T23:59:00');
    goTo('#view=pulse');
    const { result } = renderHook(() => useNavigation());
    const before = window.history.length;

    vi.setSystemTime(new Date('2027-01-01T00:01:00'));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(result.current.selectedDate).toBe('2027-01-01');
    expect(window.location.hash).toContain('date=2027-01-01');
    expect(window.history.length).toBe(before);
  });
});
