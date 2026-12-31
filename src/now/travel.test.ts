/**
 * The engine, with the clock in the test's hands.
 *
 * What a real finger and a real browser make of it is tried in e2e/scene. Here
 * is what must be true whatever they do: one frame at a time, one decision per
 * gesture, and the layer's word over everybody's.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EASE_AFTER_DRAG, EASE_AFTER_TAP, dragLength, travelAt } from './motion';
import { createTravel } from './travel';
import type { Travel } from './travel';

const PAPER_PX = 400;
const LENGTH = dragLength(PAPER_PX);

let frame: HTMLElement;
let pill: HTMLElement;
let paper: HTMLElement;
let page: HTMLElement;
let open: boolean;
let show: ReturnType<typeof vi.fn<() => void>>;
let hide: ReturnType<typeof vi.fn<() => void>>;
let engine: Travel;
let detach: () => void;
let still: boolean;

const at = () => Number(frame.style.getPropertyValue('--travel'));

/** The engine wired the way the scene wires it: the layer answers at once, and the scene follows. */
function start(initiallyOpen = false): void {
  open = initiallyOpen;
  engine = createTravel(initiallyOpen);
  show = vi.fn(() => {
    open = true;
    engine.follow(true);
  });
  hide = vi.fn(() => {
    open = false;
    engine.follow(false);
  });
  detach = engine.attach({ frame, pill, paper, page }, { show, hide, isOpen: () => open });
}

function pointer(target: EventTarget, type: string, y: number, more: PointerEventInit = {}): void {
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, button: 0, clientX: 100, clientY: y, ...more })
  );
}

/** Press, move by `dy` in four stages over `ms`, and let go. Negative is up. */
function drag(target: HTMLElement, dy: number, ms: number): void {
  pointer(target, 'pointerdown', 500);
  for (let i = 1; i <= 4; i += 1) {
    vi.advanceTimersByTime(ms / 4);
    pointer(target, 'pointermove', 500 + (dy * i) / 4);
  }
  pointer(target, 'pointerup', 500 + dy);
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'],
  });
  still = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: still && query.includes('reduce') }));
  // Events are stamped by the browser's clock; here that is the test's.
  vi.spyOn(Event.prototype, 'timeStamp', 'get').mockImplementation(() => performance.now());

  frame = document.createElement('div');
  pill = document.createElement('button');
  paper = document.createElement('section');
  page = document.createElement('div');
  paper.append(page);
  frame.append(pill, paper);
  document.body.append(frame);
  Object.defineProperty(paper, 'offsetHeight', { value: PAPER_PX });
});

afterEach(() => {
  detach();
  frame.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('following the layer', () => {
  it('starts where the layer is, with nothing travelling', () => {
    start(true);
    expect(at()).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(at()).toBe(1);
  });

  it('opens along the approved curve and stops exactly there', () => {
    start();
    engine.follow(true);
    vi.advanceTimersByTime(208);
    expect(at()).toBeCloseTo(travelAt(0, 1, 208, EASE_AFTER_TAP), 1);
    expect(at()).toBeLessThan(1);
    vi.advanceTimersByTime(240);
    expect(at()).toBe(1);
  });

  it('turns round from the value on screen', () => {
    start();
    engine.follow(true);
    vi.advanceTimersByTime(144);
    const caught = at();
    expect(caught).toBeGreaterThan(0.1);
    engine.follow(false);
    vi.advanceTimersByTime(16);
    expect(at()).toBeLessThanOrEqual(caught);
    expect(at()).toBeGreaterThan(caught - 0.1);
    vi.advanceTimersByTime(400);
    expect(at()).toBe(0);
  });

  it('is asked twice and moves once', () => {
    start();
    engine.follow(true);
    vi.advanceTimersByTime(96);
    const before = at();
    engine.follow(true);
    vi.advanceTimersByTime(16);
    expect(at()).toBeGreaterThan(before);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('does not repeat a transition the browser has already shown', () => {
    start(true);
    engine.follow(false, true);
    expect(at()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('with reduced motion, simply is there', () => {
    still = true;
    start();
    engine.follow(true);
    expect(at()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a finger', () => {
  it('moves the scene linearly and decides nothing until it lets go', () => {
    start();
    pointer(pill, 'pointerdown', 500);
    pointer(pill, 'pointermove', 497);
    expect(at()).toBe(0);
    pointer(pill, 'pointermove', 400);
    expect(at()).toBeCloseTo(100 / LENGTH, 6);
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    pointer(pill, 'pointerup', 400);
    expect(show).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(at()).toBe(1);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('settles with the drag’s easing, not the tap’s', () => {
    start();
    drag(pill, -120, 400);
    const from = 120 / LENGTH;
    vi.advanceTimersByTime(96);
    expect(at()).toBeCloseTo(travelAt(from, 1, 96, EASE_AFTER_DRAG), 1);
    expect(at()).toBeGreaterThan(travelAt(from, 1, 96, EASE_AFTER_TAP));
  });

  it('that goes a short way slowly puts things back and asks for nothing', () => {
    start();
    drag(pill, -40, 800);
    expect(at()).toBeGreaterThan(0);
    vi.advanceTimersByTime(500);
    expect(at()).toBe(0);
    expect(show).not.toHaveBeenCalled();
  });

  it('that flicks is believed', () => {
    start();
    drag(pill, -40, 40);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('that flicks and then waits is not', () => {
    start();
    pointer(pill, 'pointerdown', 500);
    vi.advanceTimersByTime(10);
    pointer(pill, 'pointermove', 460);
    vi.advanceTimersByTime(95);
    pointer(pill, 'pointerup', 460);
    expect(show).not.toHaveBeenCalled();
  });

  it('closes from the paper', () => {
    start(true);
    drag(paper, 120, 400);
    expect(hide).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(at()).toBe(0);
  });

  it('on a page scrolled part way is scrolling', () => {
    start(true);
    page.scrollTop = 40;
    drag(page, 200, 300);
    expect(at()).toBe(1);
    expect(hide).not.toHaveBeenCalled();
  });

  it('is not stopped by the touch’s own capture passing to the surface', () => {
    start();
    const word = document.createElement('span');
    pill.append(word);
    pointer(word, 'pointerdown', 500);
    pointer(word, 'pointermove', 440);
    pointer(word, 'lostpointercapture', 0);
    pointer(pill, 'pointermove', 380);
    expect(at()).toBeCloseTo(120 / LENGTH, 6);
    pointer(pill, 'pointerup', 380);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('that the browser takes away puts things back', () => {
    start();
    for (const ending of ['pointercancel', 'lostpointercapture']) {
      pointer(pill, 'pointerdown', 500);
      pointer(pill, 'pointermove', 300);
      expect(at()).toBeGreaterThan(0.4);
      pointer(pill, ending, 0);
      vi.advanceTimersByTime(500);
      expect(at(), ending).toBe(0);
    }
    expect(show).not.toHaveBeenCalled();
  });

  it('gives way to a second one', () => {
    start();
    pointer(pill, 'pointerdown', 500);
    pointer(pill, 'pointermove', 400);
    pointer(pill, 'pointerdown', 450, { isPrimary: false, pointerId: 2 });
    vi.advanceTimersByTime(500);
    expect(at()).toBe(0);
    pointer(pill, 'pointermove', 300);
    expect(at()).toBe(0);
  });

  it('loses to the layer, if Back or Escape closes it meanwhile', () => {
    start(true);
    pointer(paper, 'pointerdown', 500);
    pointer(paper, 'pointermove', 560);
    hide();
    pointer(paper, 'pointermove', 480);
    vi.advanceTimersByTime(500);
    expect(at()).toBe(0);
    pointer(paper, 'pointerup', 480);
    vi.advanceTimersByTime(800);
    expect(at()).toBe(0);
  });
});

describe('the click a browser adds after a drag', () => {
  function clicks(): MouseEvent[] {
    const heard: MouseEvent[] = [];
    document.body.addEventListener('click', event => heard.push(event), { once: false });
    return heard;
  }

  it('is not a tap on whatever is under it by then', () => {
    start();
    const heard = clicks();
    drag(pill, -120, 300);
    paper.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(heard).toHaveLength(0);
    paper.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(heard, 'and only that one').toHaveLength(1);
  });

  it('a key press is never mistaken for it', () => {
    start();
    const heard = clicks();
    drag(pill, -120, 300);
    paper.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
    expect(heard).toHaveLength(1);
  });

  it('is forgotten at the next press, if it never came', () => {
    start();
    const heard = clicks();
    drag(pill, -120, 300);
    pointer(paper, 'pointerdown', 100);
    paper.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(heard).toHaveLength(1);
  });
});

describe('leaving', () => {
  it('out of sight, it arrives rather than waiting for frames that will not come', () => {
    start();
    engine.follow(true);
    vi.advanceTimersByTime(80);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(at()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('unmounted, it stops and hears nothing more', () => {
    start();
    engine.follow(true);
    vi.advanceTimersByTime(80);
    const left = at();
    detach();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(500);
    pointer(pill, 'pointerdown', 500);
    pointer(pill, 'pointermove', 300);
    expect(at()).toBe(left);
  });

  it('if a layer never answers, the layer is believed', () => {
    start();
    show.mockImplementation(() => undefined);
    drag(pill, -120, 300);
    vi.advanceTimersByTime(450);
    expect(at()).toBe(1);
    vi.advanceTimersByTime(900);
    expect(at()).toBe(0);
  });
});
