/**
 * How tall the paper is.
 *
 * The approved journal shows the direction and three things that follow. With
 * its own words that is 47.7% of the composition, and that is what the paper
 * is. Real words run longer, and larger type longer still, so when the first
 * three rows would not all be in view the paper is made taller by exactly what
 * they lack — `--need`, which now.css caps at the water there is to spare.
 *
 * Measured when the words, the frame or the faces change. Never during motion,
 * and never at the moment of opening, when a frame matters most.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';

/** What the design promises at a glance. */
export const ROWS_AT_A_GLANCE = 3;

/** Air under the third row when it is the last, and enough of a fourth to show there is one. */
const LAST_ROW_AIR_PX = 4;
const NEXT_ROW_PEEK_PX = 22;

/** Past the end of the closing motion, when nothing on the paper can be seen to change. */
export const FOLDED_AFTER_MS = 450;

/** The extra height, given where the glance ends and how tall the page is without any. */
export function paperNeed(glanceBottomPx: number, pagePx: number, hasMore: boolean): number {
  return Math.max(0, Math.ceil(glanceBottomPx + (hasMore ? NEXT_ROW_PEEK_PX : LAST_ROW_AIR_PX) - pagePx));
}

function fit(frame: HTMLElement, page: HTMLElement, mayShrink: boolean): void {
  const rows = page.querySelectorAll('.now-row');
  // With three rows or fewer there is one more line to a glance where there are
  // habits: the one that says they are there. Folded, it is a line and no more.
  const foot = rows.length > ROWS_AT_A_GLANCE ? null : page.querySelector('.now-habits > h2');
  const last = foot ?? rows[Math.min(rows.length, ROWS_AT_A_GLANCE) - 1] ?? page.lastElementChild;
  const before = Number.parseFloat(frame.style.getPropertyValue('--need')) || 0;
  // From nothing each time, so the answer never depends on the one before it.
  frame.style.setProperty('--need', '0px');
  const top = page.getBoundingClientRect().top - page.scrollTop;
  const need = last
    ? paperNeed(last.getBoundingClientRect().bottom - top, page.clientHeight, rows.length > ROWS_AT_A_GLANCE)
    : 0;
  frame.style.setProperty('--need', `${mayShrink ? need : Math.max(before, need)}px`);
}

/**
 * @param words Changes identity when anything on the page may have.
 * @param open  While the journal is open the paper may grow and does not
 *              shrink: a heading that gets shorter must not drop the page from
 *              under the thumb that just tapped it.
 */
export function usePaperFit(
  frame: HTMLElement | null,
  pageRef: React.RefObject<HTMLElement | null>,
  words: unknown,
  open: boolean
): void {
  const openNow = useRef(open);

  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!frame || !page) return;
    let live = true;
    const refit = () => {
      if (live) fit(frame, page, !openNow.current);
    };
    refit();
    // The faces are bundled, but they can still arrive after the first layout.
    void document.fonts?.ready.then(refit);
    if (typeof ResizeObserver === 'undefined') {
      return () => {
        live = false;
      };
    }
    const sizes = new ResizeObserver(refit);
    sizes.observe(frame);
    return () => {
      live = false;
      sizes.disconnect();
    };
  }, [frame, pageRef, words]);

  // Folded away: back to the top of the page and to the height its words need,
  // so the next opening starts at the direction, not wherever this one ended.
  useEffect(() => {
    openNow.current = open;
    if (open) return;
    const timer = window.setTimeout(() => {
      const page = pageRef.current;
      if (!page) return;
      page.scrollTop = 0;
      if (frame) fit(frame, page, true);
    }, FOLDED_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [open, frame, pageRef]);
}
