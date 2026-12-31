/**
 * The engine under the scene: one value, written to one custom property.
 *
 * `--travel` on the scene's frame is the only thing that moves. Every element
 * reads its own place out of it in now.css, so a frame of motion is a style
 * change and never a React render, and nothing in the scene can disagree with
 * anything else about how open the journal is.
 *
 * Whether the journal IS open is not decided here. It is a layer — an entry in
 * the browser's history (lib/layers) — and this follows it: `follow(open)` is
 * called when the layer changes, whoever changed it. A finger is the one
 * exception. While it is down it moves the scene directly, and letting go
 * either asks for the other position, once, or puts things back and asks for
 * nothing.
 *
 * Lives outside React on purpose. A drag has to survive a render, and a render
 * must never cost a frame.
 */

import {
  DELIBERATE_THRESHOLD_PX,
  DRAG_THRESHOLD_PX,
  EASE_AFTER_DRAG,
  EASE_AFTER_TAP,
  SETTLED_WITHIN,
  claimDrag,
  clampTravel,
  dragLength,
  dragTravel,
  releaseCommits,
  settleMs,
  travelAt,
} from './motion';
import type { DragToward } from './motion';

/** The elements the engine listens to, and the one it writes on. */
export interface TravelParts {
  /** Carries `--travel`. Contains everything else here. */
  frame: HTMLElement;
  /** The next-anchor pill: drag up on it to open. */
  pill: HTMLElement;
  /** The Field Journal: drag down on it to close. */
  paper: HTMLElement;
  /** The part of the paper that scrolls. */
  page: HTMLElement;
}

export interface TravelCommands {
  show: () => void;
  hide: () => void;
  /** What the layer says right now. */
  isOpen: () => boolean;
}

export interface Travel {
  /** Start listening. Returns the undoing of it. */
  attach: (parts: TravelParts, commands: TravelCommands) => () => void;
  /**
   * The layer changed: go to where it says. `atOnce` when the owner has just
   * watched the browser make the change itself — an edge swipe Back slides the
   * old page away, and travelling the same way again would be seeing it twice.
   */
  follow: (open: boolean, atOnce?: boolean) => void;
}

interface Drag {
  pointerId: number;
  toward: DragToward;
  surface: HTMLElement;
  startX: number;
  startY: number;
  /** Travel at the moment the drag was taken. */
  from: number;
  length: number;
  thresholdPx: number;
  /** False until the movement has shown itself to be ours. */
  taken: boolean;
  lastY: number;
  lastAt: number;
  /** Upward, px per ms, over the last real movement. */
  speed: number;
}

/** How long after a gesture settles to wait before believing the layer over it. */
const RECONCILE_MS = 250;

function prefersStillness(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function createTravel(initiallyOpen: boolean): Travel {
  let travel = initiallyOpen ? 1 : 0;
  /** Where the scene is, or is on its way to. */
  let goal: 0 | 1 = initiallyOpen ? 1 : 0;
  let frameRequest = 0;
  let reconcileTimer = 0;
  let drag: Drag | null = null;
  /** The browser's own click after a drag is not a tap on anything. */
  let swallowClick = false;

  let parts: TravelParts | null = null;
  let commands: TravelCommands | null = null;

  function place(next: number): void {
    travel = clampTravel(next);
    parts?.frame.style.setProperty('--travel', String(travel));
  }

  function stop(): void {
    if (frameRequest !== 0) cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    window.clearTimeout(reconcileTimer);
  }

  function settle(to: 0 | 1, k: number): void {
    stop();
    goal = to;
    const from = travel;
    if (prefersStillness() || Math.abs(to - from) < SETTLED_WITHIN) {
      place(to);
      return;
    }
    const length = settleMs(from, to);
    const began = performance.now();
    const step = (now: number) => {
      const elapsed = now - began;
      if (elapsed >= length) {
        frameRequest = 0;
        place(to);
        return;
      }
      place(travelAt(from, to, elapsed, k));
      frameRequest = requestAnimationFrame(step);
    };
    frameRequest = requestAnimationFrame(step);
  }

  function follow(open: boolean, atOnce = false): void {
    const to = open ? 1 : 0;
    if (drag) {
      // Back, or Escape, under a finger that is still down. The layer wins.
      swallowClick = swallowClick || drag.taken;
      drag = null;
    }
    if (atOnce) {
      stop();
      goal = to;
      place(to);
      return;
    }
    // A drag that committed is already carrying the scene there.
    if (goal === to && (frameRequest !== 0 || travel === to)) return;
    settle(to, EASE_AFTER_TAP);
  }

  /** The end of a drag: on to the other position, or back to this one. */
  function finish(held: Drag, commit: boolean): void {
    const opening = held.toward === 'open';
    settle(opening === commit ? 1 : 0, EASE_AFTER_DRAG);
    if (!commit) return;
    if (opening) commands?.show();
    else commands?.hide();
    // Almost always the layer has already answered by here. When its own Back
    // was still in flight the answer comes a moment later — and if it never
    // does, the layer is the truth and the scene goes to it.
    window.clearTimeout(reconcileTimer);
    reconcileTimer = window.setTimeout(() => {
      const open = commands?.isOpen();
      if (open !== undefined && drag === null) follow(open);
    }, settleMs(0, 1) + RECONCILE_MS);
  }

  /** Give up on whatever the finger was doing and put the scene back. */
  function abandon(): void {
    if (!drag) return;
    const held = drag;
    drag = null;
    if (!held.taken) return;
    swallowClick = true;
    finish(held, false);
  }

  function onPointerDown(event: PointerEvent, toward: DragToward, surface: HTMLElement): void {
    if (!parts) return;
    // A second finger is a pinch, and the pinch is the browser's.
    if (!event.isPrimary) {
      abandon();
      return;
    }
    if (event.button !== 0 || (goal === 1) === (toward === 'open')) return;
    const { page, paper } = parts;
    const onPage = toward === 'close' && event.target instanceof Node && page.contains(event.target);
    // Part-way down its own scroll, vertical movement on the page is scrolling.
    if (onPage && page.scrollTop > 0) return;
    const scrolls = onPage && page.scrollHeight > page.clientHeight + 1;
    drag = {
      pointerId: event.pointerId,
      toward,
      surface,
      startX: event.clientX,
      startY: event.clientY,
      from: travel,
      // Measured once, here, so that no frame of the drag has to.
      length: dragLength(paper.offsetHeight),
      thresholdPx: scrolls ? DELIBERATE_THRESHOLD_PX : DRAG_THRESHOLD_PX,
      taken: false,
      lastY: event.clientY,
      lastAt: event.timeStamp,
      speed: 0,
    };
  }

  function onPointerMove(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const up = drag.startY - event.clientY;
    if (!drag.taken) {
      const claim = claimDrag(event.clientX - drag.startX, up, drag.toward, drag.thresholdPx);
      if (claim === 'wait') return;
      if (claim === 'leave') {
        drag = null;
        return;
      }
      // Ours. Stop whatever was moving and pick the scene up from there.
      stop();
      drag.taken = true;
      drag.from = travel;
      try {
        drag.surface.setPointerCapture?.(event.pointerId);
      } catch {
        // The pointer has already gone. Its cancel is on the way, and puts
        // things back; without capture there is simply less to release.
      }
    }
    // An event that reports no movement says nothing about speed; the time
    // since the last one that did is what tells a pause from a flick.
    if (event.clientY !== drag.lastY) {
      drag.speed = (drag.lastY - event.clientY) / Math.max(1, event.timeStamp - drag.lastAt);
      drag.lastY = event.clientY;
      drag.lastAt = event.timeStamp;
    }
    if (!prefersStillness()) place(dragTravel(drag.from, up, drag.length));
  }

  function onPointerEnd(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.type !== 'pointerup') {
      // A touch is captured by whatever small thing it landed on. Taking the
      // drag moves that capture to the surface, and the child announces its
      // loss — which is the drag starting, not ending.
      if (event.type === 'lostpointercapture' && event.target !== drag.surface) return;
      abandon();
      return;
    }
    const held = drag;
    drag = null;
    if (!held.taken) return;
    swallowClick = true;
    const sign = held.toward === 'open' ? 1 : -1;
    finish(
      held,
      releaseCommits({
        movedPx: (held.startY - event.clientY) * sign,
        length: held.length,
        speed: held.speed * sign,
        sinceMoveMs: event.timeStamp - held.lastAt,
      })
    );
  }

  /** Before a drag is taken, a pointer that leaves the surface was going somewhere else. */
  function onPointerLeave(event: PointerEvent): void {
    if (drag && !drag.taken && event.pointerId === drag.pointerId) drag = null;
  }

  /**
   * At the top of the page, pulling down means closing the journal, and the
   * browser would otherwise claim that movement as a scroll and take the
   * pointer away. It has to be told so on the first movement, which is before
   * the drag is certain; every other direction is left to it.
   */
  function onTouchMove(event: TouchEvent): void {
    if (!drag || drag.toward !== 'close' || !event.cancelable || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const down = touch.clientY - drag.startY;
    if (drag.taken || (down > 0 && down >= Math.abs(touch.clientX - drag.startX))) event.preventDefault();
  }

  function onAnyPointerDown(): void {
    swallowClick = false;
  }

  function onAnyClick(event: MouseEvent): void {
    // `detail` is 0 for a key or an assistive device, which never dragged.
    if (!swallowClick || event.detail === 0) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  /** Out of sight there are no frames. Arrive, rather than resume half way later. */
  function onVisibilityChange(): void {
    if (document.visibilityState !== 'hidden') return;
    if (drag) {
      swallowClick = swallowClick || drag.taken;
      drag = null;
    }
    stop();
    place(goal);
  }

  function attach(nextParts: TravelParts, nextCommands: TravelCommands): () => void {
    parts = nextParts;
    commands = nextCommands;
    place(travel);

    const { frame, pill, paper, page } = nextParts;
    const leaving = new AbortController();
    const { signal } = leaving;
    const surfaces: readonly (readonly [HTMLElement, DragToward])[] = [
      [pill, 'open'],
      [paper, 'close'],
    ];
    for (const [surface, toward] of surfaces) {
      surface.addEventListener('pointerdown', event => onPointerDown(event, toward, surface), { signal });
      surface.addEventListener('pointermove', onPointerMove, { signal });
      surface.addEventListener('pointerup', onPointerEnd, { signal });
      surface.addEventListener('pointercancel', onPointerEnd, { signal });
      surface.addEventListener('lostpointercapture', onPointerEnd, { signal });
      surface.addEventListener('pointerleave', onPointerLeave, { signal });
    }
    page.addEventListener('touchmove', onTouchMove, { signal, passive: false });
    // On the frame rather than the surface: once a drag has moved things, the
    // click lands on whatever is under the finger by then.
    frame.addEventListener('pointerdown', onAnyPointerDown, { signal, capture: true });
    frame.addEventListener('click', onAnyClick, { signal, capture: true });
    document.addEventListener('visibilitychange', onVisibilityChange, { signal });

    return () => {
      leaving.abort();
      stop();
      drag = null;
      parts = null;
      commands = null;
    };
  }

  return { attach, follow };
}
