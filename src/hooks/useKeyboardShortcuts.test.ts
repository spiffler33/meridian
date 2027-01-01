/**
 * useKeyboardShortcuts: one letter for each of the five destinations, and the
 * few things beside them.
 *
 * The one thing worth holding down for every letter is that it stays a shortcut
 * and not a stray letter: typing the word "read" into a field must not throw the
 * owner out of the field and into the pane.
 *
 * Three of these letters have changed what they do, and the tests that held the
 * old meaning are replaced here by ones that hold the new. `p` opened the Pulse
 * page; Pulse is a sheet now, over wherever the owner is, so `p` opens that.
 * `t` and `h` opened Tower and Habits; those are older records on no menu, so
 * the two letters do nothing, and say so by leaving the key to the browser.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, renderHook } from '@testing-library/react';

import { useKeyboardShortcuts } from './useKeyboardShortcuts';

function mount({ dated = true }: { dated?: boolean } = {}) {
  const called = {
    onViewChange: vi.fn(),
    onCapture: vi.fn(),
    onGoToToday: vi.fn(),
    onPreviousDay: vi.fn(),
    onNextDay: vi.fn(),
    onOpenWeek: vi.fn(),
  };
  renderHook(() =>
    useKeyboardShortcuts({
      ...called,
      onPreviousDay: dated ? called.onPreviousDay : null,
      onNextDay: dated ? called.onNextDay : null,
    })
  );
  return called;
}

/** What was asked for, by any of them. */
const asked = (called: ReturnType<typeof mount>): string[] =>
  Object.entries(called).flatMap(([name, spy]) => spy.mock.calls.map((args) => [name, ...args].join(' ')));

/** Presses a key and says whether the app took it, which is whether the browser still gets to. */
function press(key: string, init: KeyboardEventInit = {}, on: Window | Element = window): 'taken' | 'left' {
  return fireEvent.keyDown(on, { key, ...init }) ? 'left' : 'taken';
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe('the letters', () => {
  it.each([
    ['n', 'onViewChange now'],
    ['d', 'onViewChange direction'],
    ['r', 'onViewChange read'],
    ['y', 'onViewChange year'],
    ['s', 'onViewChange settings'],
    ['0', 'onGoToToday'],
    ['ArrowLeft', 'onPreviousDay'],
    ['ArrowRight', 'onNextDay'],
  ])('%s is %s', (key, meaning) => {
    const called = mount();
    expect(press(key)).toBe('taken');
    expect(asked(called)).toEqual([meaning]);
  });

  it('p opens capture where the owner is, and goes nowhere', () => {
    const called = mount();
    // Taken, or the same press could also type a p into the sheet.
    expect(press('p')).toBe('taken');
    expect(asked(called)).toEqual(['onCapture']);
  });

  it('w opens the week as a look at the year, not as a view of its own', () => {
    const called = mount();
    expect(press('w')).toBe('taken');
    expect(asked(called)).toEqual(['onOpenWeek']);
  });

  it.each(['t', 'h'])('%s opens nothing any more, and is left to the browser', (key) => {
    const called = mount();
    expect(press(key)).toBe('left');
    expect(asked(called)).toEqual([]);
  });

  it('answer to a shifted key too', () => {
    const called = mount();
    press('R');
    press('P');
    expect(asked(called)).toEqual(['onViewChange read', 'onCapture']);
  });
});

describe('where they are only letters', () => {
  const EVERY = ['n', 'd', 'p', 'r', 'y', 's', 'w', 't', 'h', '0', 'ArrowLeft', 'ArrowRight'];

  // A drop-down is in the list because a letter in one chooses an option: `w`
  // in a habit's category list used to change the view instead.
  it.each(['input', 'textarea', 'select'])('in a %s', (tag) => {
    const called = mount();
    const field = document.createElement(tag);
    document.body.append(field);

    for (const key of EVERY) expect(press(key, {}, field), key).toBe('left');

    expect(asked(called)).toEqual([]);
  });

  it.each(['metaKey', 'ctrlKey', 'altKey'])("with %s held, which makes them the browser's own", (held) => {
    const called = mount();
    for (const key of EVERY) expect(press(key, { [held]: true }), key).toBe('left');
    expect(asked(called)).toEqual([]);
  });
});

/**
 * The arrows step the selected day. On a view with no date on it that moved a
 * date nobody could see — one history entry per press — and the next dated view
 * then opened on the wrong day. So a caller hands `null` for them there.
 */
describe('the arrows, where there is no date to step', () => {
  it('are left entirely alone', () => {
    const called = mount({ dated: false });
    expect(press('ArrowLeft')).toBe('left');
    expect(press('ArrowRight')).toBe('left');
    expect(asked(called)).toEqual([]);
  });
});
