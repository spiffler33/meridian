/**
 * A bottom sheet on a Lakeside surface.
 *
 * The one sheet every Meridian 2027 surface uses: a light's detail, "Why
 * now?", the Pulse capture, an import preview. It rises 180ms from the bottom
 * edge over a faint ink mask (DESIGN.md: "smaller sheets use a restrained
 * 140–200ms transition") and is a true modal while it is up — focus moves in,
 * Tab stays in, and focus returns to whatever opened it.
 *
 * Where it draws depends on what is around it. Inside a `SheetBoundary` — the
 * Now scene provides one — it is contained by that frame, so on a laptop the
 * sheet stays inside the anchored portrait. With no boundary it takes the
 * viewport and keeps to a phone's width in the middle of it.
 *
 * It owns no history. The caller decides what `open` means; most callers pass
 * a layer from `useLayer`, which is what makes Back close it.
 */

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Icon } from './icons';

/** The element sheets should draw inside, when a surface wants them contained. */
export const SheetBoundaryContext = createContext<HTMLElement | null>(null);

/** How long the leave transition is allowed before the sheet unmounts. Matches lakeside.css. */
const LEAVE_MS = 180;

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** The dialog's accessible name, where it has no title to take it from. */
  label: string;
  /** The small uppercase line above the title. */
  kicker?: React.ReactNode;
  title?: React.ReactNode;
  /**
   * The area the sheet belongs to, when it belongs to one. Its paper takes a
   * little of that light's colour, and `--beam` is there for what is on it.
   */
  world?: { area: string; color: string };
  /**
   * As tall as a sheet can be, whatever is in it. For one whose contents change
   * height as they are used: anchored to the bottom edge, it would otherwise
   * move its own controls out from under the thumb.
   */
  tall?: boolean;
  /**
   * Another sheet is open over this one. It stays where it is and as it was, so
   * that it is already there when the other leaves, and until then it is inert
   * and is not a dialog: there is one dialog at a time, and it is the top one.
   */
  behind?: boolean;
  /**
   * Where focus goes when the sheet opens: the close button (default), or the
   * first field — for a sheet whose whole point is typing.
   */
  initialFocus?: 'close' | 'first-field';
  children: React.ReactNode;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}

export function Sheet({
  open,
  onClose,
  label,
  kicker,
  title,
  world,
  tall = false,
  behind = false,
  initialFocus = 'close',
  children,
}: SheetProps) {
  const boundary = useContext(SheetBoundaryContext);
  const titleId = useId();

  // Mounted for the whole of the leave transition, not just while `open`.
  const [mounted, setMounted] = useState(open);
  // Flipped a frame after mounting, so the transition has a start to leave from.
  const [shown, setShown] = useState(false);

  // `open` changing is handled while rendering rather than in an effect: the
  // sheet must be in the tree on the very render that opens it, and an effect
  // would paint one frame without it first.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setMounted(true);
    else setShown(false);
  }

  const sheet = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (open) {
      opener.current = document.activeElement;
      // Two frames: one to mount at the start position, one to move from it.
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    // Only a sheet that is actually up has a leave to wait out. Without this
    // guard a sheet mounted closed starts the timer anyway and queues a
    // `setMounted(false)` that changes nothing — and a later open, arriving at
    // sync priority from the layer store, renders once and is then overruled
    // by the replay of that stale update: the layer opens, history is right,
    // and the dialog never appears.
    if (!mounted) return;
    const timer = window.setTimeout(() => setMounted(false), prefersReducedMotion() ? 0 : LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  // Focus in on open, and back to the opener once the sheet is gone.
  useEffect(() => {
    if (!mounted || !open) return;
    const field =
      initialFocus === 'first-field'
        ? sheet.current?.querySelector<HTMLElement>('textarea, input:not([type="hidden"])')
        : null;
    (field ?? closeButton.current)?.focus({ preventScroll: true });
  }, [mounted, open, initialFocus]);

  useEffect(() => {
    if (mounted) return;
    const origin = opener.current;
    opener.current = null;
    if (!(origin instanceof HTMLElement)) return;
    if (origin.isConnected && origin !== document.body) {
      origin.focus({ preventScroll: true });
      return;
    }
    // Whatever opened it is not there to go back to: the page was reloaded with
    // two sheets up, or the row is gone. If there is a sheet under this one the
    // keyboard belongs in it, not on the scene behind them both.
    document.querySelector<HTMLElement>('[role="dialog"] > .lk-close')?.focus({ preventScroll: true });
  }, [mounted]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Handled here, and stopped: the shell's own Escape closes the topmost
        // layer, and a second close for the same key would fold the journal
        // underneath as well.
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      // `tabIndex`, because a grid of thirty days is one stop: the rest of them
      // can hold focus and are not places Tab goes.
      const items = Array.from(sheet.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
        item => item.tabIndex >= 0 && (item.offsetParent !== null || item === document.activeElement)
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    },
    [onClose]
  );

  if (!mounted) return null;

  const body = (
    <div
      className={`lk-mask${boundary ? '' : ' lk-mask-viewport'}`}
      data-shown={shown && open ? 'true' : 'false'}
      inert={behind}
      onKeyDown={onKeyDown}
    >
      {/* The mask is a real control: a tap outside is a way back, and it has to be reachable without a pointer. */}
      <button type="button" className="lk-away" aria-label="Close" tabIndex={-1} onClick={onClose} />
      {/*
        The Lakeside surface is this frame, not the mask. Every size in the kit
        is a fraction of the nearest `.lk` width; on the mask that was the
        whole window whenever a sheet opened over an older view, so on a laptop
        the title rendered at 92px and the controls fell below the fold. The
        frame is the sheet's own width — a phone's, in the middle of a wide
        screen — and lets taps beside the sheet through to the mask.
      */}
      <div className="lk lk-frame">
      <div
        ref={sheet}
        className={`lk-sheet${tall ? ' lk-sheet-tall' : ''}`}
        data-area={world?.area}
        style={world === undefined ? undefined : ({ '--beam': world.color } as React.CSSProperties)}
        role={behind ? undefined : 'dialog'}
        aria-modal={behind ? undefined : 'true'}
        aria-label={title ? undefined : label}
        aria-labelledby={title ? titleId : undefined}
      >
        <button ref={closeButton} type="button" className="lk-close" aria-label="Close" onClick={onClose}>
          <Icon name="x" />
        </button>
        {kicker ? <div className="lk-kicker">{kicker}</div> : null}
        {title ? (
          <h2 id={titleId} className="lk-title">
            {title}
          </h2>
        ) : null}
        {children}
      </div>
      </div>
    </div>
  );

  return createPortal(body, boundary ?? document.body);
}
