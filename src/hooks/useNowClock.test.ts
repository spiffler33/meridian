/**
 * The clock Now reads.
 *
 * Pinned: it ticks on the minute boundary rather than a minute after mount, it
 * wakes early when asked to, it catches up the moment the page is foregrounded
 * (a phone that slept through midnight), and it holds no timer while hidden.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { useNowClock } from './useNowClock';

/** 12 January 2027, 14:15:20 in Singapore. */
const START = Date.UTC(2027, 0, 12, 6, 15, 20);

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  setVisibility('visible');
});

afterEach(() => {
  // Inside act: a hook still mounted at this point answers the event with a
  // state update, and that has to be flushed before the timers are restored.
  act(() => setVisibility('visible'));
  vi.useRealTimers();
});

describe('useNowClock', () => {
  it('starts at the current instant', () => {
    const { result } = renderHook(() => useNowClock(null));
    expect(result.current).toBe(START);
  });

  it('ticks on the minute boundary, not sixty seconds after mount', () => {
    const { result } = renderHook(() => useNowClock(null));

    act(() => {
      vi.advanceTimersByTime(39_999);
    });
    expect(result.current).toBe(START);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(Date.UTC(2027, 0, 12, 6, 16, 0));

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toBe(Date.UTC(2027, 0, 12, 6, 17, 0));
  });

  it('wakes early when the projection says it stops being true sooner', () => {
    const wake = START + 5_000;
    const { result } = renderHook(() => useNowClock(wake));

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(result.current).toBe(wake);
  });

  it('ignores a wake time that has already passed', () => {
    const { result } = renderHook(() => useNowClock(START - 1_000));

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    // Still waiting for the minute, not spinning on a past instant.
    expect(result.current).toBe(START);
  });

  it('holds no timer while hidden, and catches up on return', () => {
    const { result } = renderHook(() => useNowClock(null));

    act(() => setVisibility('hidden'));
    expect(vi.getTimerCount()).toBe(0);

    // The phone sleeps through midnight.
    const morning = Date.UTC(2027, 0, 12, 23, 30, 0);
    vi.setSystemTime(morning);
    act(() => setVisibility('visible'));

    expect(result.current).toBe(morning);
  });

  it('clears its timer when unmounted', () => {
    const { unmount } = renderHook(() => useNowClock(null));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
