/**
 * Where the owner was on a page, kept in that page's own history entry.
 *
 * Three promises. Leaving a page halfway down does not open the next one
 * halfway down. Coming back to one — Back, Forward, a reload — does not land at
 * the top of a page that was left halfway, however it was left. And a page that
 * is still being read in is waited for, but never pulled out from under a thumb
 * that has already moved it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { keepPlaces, leavePlace, returnToPlace, toTop } from './place';

let scrolledTo: ReturnType<typeof vi.fn>;
/** Where the page is, and how tall it is. The window is 800. */
let y = 0;
let tall = 800;
let grew: (() => void)[] = [];

class Watched {
  private readonly run: () => void;
  constructor(run: () => void) {
    this.run = run;
  }
  observe(): void {
    grew.push(this.run);
  }
  disconnect(): void {
    grew = grew.filter(one => one !== this.run);
  }
}

/** The page becomes this tall, as it does when its records have been read. */
function becomes(height: number): void {
  tall = height;
  for (const tell of [...grew]) tell();
}

/** The owner moves the page, and it comes to rest. */
function moves(to: number): void {
  y = to;
  window.dispatchEvent(new Event('scroll'));
}

const atRest = () => vi.advanceTimersByTime(150);

let stopKeeping: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  y = 0;
  tall = 800;
  grew = [];
  scrolledTo = vi.fn((_x: number, to: number) => {
    y = to;
  });
  window.scrollTo = scrolledTo as unknown as typeof window.scrollTo;
  vi.stubGlobal('ResizeObserver', Watched);
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => tall);
  window.history.replaceState(null, '', '/');
  // jsdom keeps no places, and so has nothing to turn off.
  Object.defineProperty(window.history, 'scrollRestoration', { value: 'auto', writable: true, configurable: true });
  stopKeeping = keepPlaces();
});

afterEach(() => {
  stopKeeping();
  vi.advanceTimersByTime(5_000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('a page that is being read', () => {
  it('has its place on its own entry once it comes to rest, beside what is already there', () => {
    window.history.replaceState({ layers: ['pulse'], other: 'kept' }, '');
    tall = 4000;

    moves(300);
    moves(1240);
    expect(window.history.state, 'not while it is moving').toEqual({ layers: ['pulse'], other: 'kept' });
    atRest();

    expect(window.history.state).toEqual({ layers: ['pulse'], other: 'kept', place: { y: 1240, tall: 4000 } });
  });

  it('has none at the top, which is where a page opens anyway', () => {
    tall = 4000;
    moves(1240);
    atRest();
    moves(0);
    atRest();
    expect(window.history.state).toEqual({});
  });

  it('writes nothing about itself on an entry that is not its own', () => {
    window.history.replaceState({ mine: 'the next page' }, '');
    tall = 4000;
    moves(1240);
    // Back, before the page has come to rest. The entry is another page's now.
    window.dispatchEvent(new PopStateEvent('popstate'));
    atRest();
    expect(window.history.state).toEqual({ mine: 'the next page' });
  });

  it('goes on working when the browser has had enough of being told', () => {
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw new DOMException('Attempt to use history.replaceState() more than 100 times per 30 seconds', 'SecurityError');
    });
    tall = 4000;
    moves(1240);
    expect(atRest).not.toThrow();
  });

  it("keeps the browser's own memory of places out of it, and gives it back", () => {
    expect(window.history.scrollRestoration).toBe('manual');
    stopKeeping();
    expect(window.history.scrollRestoration).toBe('auto');
  });
});

describe('leaving for another page', () => {
  it('writes the place down without waiting, and goes to the top', () => {
    tall = 4000;
    moves(1240);

    leavePlace();

    expect(window.history.state).toEqual({ place: { y: 1240, tall: 4000 } });
    expect(scrolledTo).toHaveBeenCalledExactlyOnceWith(0, 0);
  });

  it('from the top says nothing and moves nothing', () => {
    window.history.replaceState({ layers: ['journal'] }, '');

    leavePlace();

    expect(window.history.state).toEqual({ layers: ['journal'] });
    expect(scrolledTo).not.toHaveBeenCalled();
  });
});

describe('coming back', () => {
  const PLACE = { place: { y: 1240, tall: 4000 } };

  it('returns to the place, and leaves it written down for a reload', () => {
    window.history.replaceState({ ...PLACE, other: 'kept' }, '');
    tall = 4000;

    expect(returnToPlace()).not.toBeNull();

    expect(scrolledTo).toHaveBeenCalledExactlyOnceWith(0, 1240);
    expect(window.history.state).toEqual({ ...PLACE, other: 'kept' });
  });

  it('to an entry that says nothing says so, and moves nothing', () => {
    expect(returnToPlace()).toBeNull();
    window.history.replaceState({ place: 'somewhere' }, '');
    expect(returnToPlace()).toBeNull();
    expect(scrolledTo).not.toHaveBeenCalled();
  });

  it('waits for a page that is one line tall until it has been read', () => {
    window.history.replaceState(PLACE, '');

    returnToPlace();
    expect(scrolledTo).not.toHaveBeenCalled();
    becomes(1400);
    expect(scrolledTo, 'not yet tall enough to stand there').not.toHaveBeenCalled();
    becomes(4000);
    expect(scrolledTo).toHaveBeenCalledExactlyOnceWith(0, 1240);

    becomes(6000);
    expect(scrolledTo, 'and is then done').toHaveBeenCalledTimes(1);
  });

  it('is not carried off by a section that is read in above it', () => {
    window.history.replaceState(PLACE, '');
    returnToPlace();
    becomes(3900);
    expect(y).toBe(1240);

    // The browser holds what is on the screen still, which is the wrong thing:
    // it has moved the page on by what arrived above.
    y = 1340;
    becomes(4000);

    expect(y).toBe(1240);
  });

  it('writes nothing down while it is on its way, since that is nobody\'s choice', () => {
    window.history.replaceState(PLACE, '');
    returnToPlace();
    // A page that cannot yet be as far down as that is somewhere else for now.
    moves(300);
    atRest();
    expect(window.history.state).toEqual(PLACE);
  });

  it.each(['wheel', 'touchstart', 'pointerdown', 'keydown'])('stops waiting the moment the owner does anything: %s', kind => {
    window.history.replaceState(PLACE, '');
    returnToPlace();

    window.dispatchEvent(new Event(kind));
    becomes(4000);
    expect(scrolledTo).not.toHaveBeenCalled();

    // And where they then go is theirs, and is written down.
    moves(90);
    atRest();
    expect(window.history.state).toEqual({ place: { y: 90, tall: 4000 } });
  });

  it('does not wait for ever for a page that is shorter now', () => {
    window.history.replaceState(PLACE, '');
    returnToPlace();

    vi.advanceTimersByTime(2_000);
    becomes(4000);

    expect(scrolledTo).not.toHaveBeenCalled();
  });

  it('can be called off by going somewhere else', () => {
    window.history.replaceState(PLACE, '');
    returnToPlace()?.();
    becomes(4000);
    expect(scrolledTo).not.toHaveBeenCalled();
  });
});

describe('the top', () => {
  it('is asked for only by a page that is not there', () => {
    toTop();
    expect(scrolledTo).not.toHaveBeenCalled();
    y = 300;
    toTop();
    expect(scrolledTo).toHaveBeenCalledExactlyOnceWith(0, 0);
  });
});
