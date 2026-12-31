/**
 * useNavigation, the Read routes.
 *
 * The pane's routes are a contract: citations resolve to them and have to keep
 * resolving, so this covers the grammar rather than the hook's older query
 * form — a path parses back to the surface and item that wrote it, an unknown
 * surface opens the pane instead of blanking it, a malformed segment survives
 * as itself, and the date the session was already holding is not thrown away
 * by a route that does not carry one.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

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
    expect(result.current.read.surface).toBe('tape');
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
    goTo('#view=habits&date=2026-01-05&year=2026');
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
    goTo('#view=tower');
    const before = window.history.length;

    const { result } = renderHook(() => useNavigation());

    expect(result.current.view).toBe('tower');
    // The long form, on the SAME entry.
    expect(window.location.hash).toContain('view=tower');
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

    act(() => result.current.setView('habits'));

    expect(window.location.hash).toContain('view=habits');
    expect(window.history.length).toBe(before + 1);
  });

  it('gives Now its own entry when arriving from another view, so Back returns there', () => {
    goTo('#view=tower');
    const { result } = renderHook(() => useNavigation());
    const before = window.history.length;

    act(() => result.current.setView('now'));

    expect(window.location.hash).toBe('');
    expect(window.history.length).toBe(before + 1);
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
    goTo('#view=habits&date=2026-12-20&year=2026');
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
    goTo('#view=habits');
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
