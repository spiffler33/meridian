/**
 * The one bottom sheet.
 *
 * Pinned here: it is a real modal while up (named, focus in, Tab kept in,
 * Escape and the mask close it, focus back to the opener), it leaves over a
 * short transition rather than vanishing, and — the regression that earned
 * this file — a sheet that has sat closed for a while still appears when a
 * layer opens it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

import { useLayer } from '../../hooks/useLayer';
import { closeLayer, openLayer, resetLayersForTest } from '../../lib/layers';
import { Sheet, SheetBoundaryContext } from './Sheet';

function Layered({ id }: { id: string }) {
  const layer = useLayer(id);
  return (
    <Sheet open={layer.open} onClose={layer.hide} label="Details" kicker="Health / This week" title="Movement">
      <button type="button">first</button>
      <button type="button">last</button>
    </Sheet>
  );
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
});

describe('a sheet opened by a layer', () => {
  it('appears even after sitting closed for longer than its own leave', async () => {
    render(<Layered id="sheet:test" />);
    expect(screen.queryByRole('dialog')).toBeNull();

    // Longer than the 180ms leave: the stale timer, if there is one, has fired.
    await act(() => pause(300));
    act(() => openLayer('sheet:test'));
    await act(() => pause(100));

    expect(screen.getByRole('dialog', { name: 'Movement' })).toBeInTheDocument();
  });

  it('is in the tree on the very render that opens it', () => {
    render(<Layered id="sheet:test" />);
    act(() => openLayer('sheet:test'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('stays for its leave, then goes', async () => {
    render(<Layered id="sheet:test" />);
    act(() => openLayer('sheet:test'));
    await act(() => pause(50));

    act(() => closeLayer('sheet:test'));
    // Still mounted while it travels out…
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(() => pause(300));
    // …and gone once it has.
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens a second time', async () => {
    render(<Layered id="sheet:test" />);
    act(() => openLayer('sheet:test'));
    await act(() => pause(50));
    act(() => closeLayer('sheet:test'));
    await act(() => pause(300));

    act(() => openLayer('sheet:test'));
    await act(() => pause(50));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('a sheet over another', () => {
  function Two({ upper }: { upper: boolean }) {
    return (
      <>
        <Sheet open onClose={() => undefined} label="Health" title="Health" behind={upper}>
          <button type="button">a habit</button>
        </Sheet>
        <Sheet open={upper} onClose={() => undefined} label="A habit" title="A habit" tall>
          <button type="button">a day</button>
        </Sheet>
      </>
    );
  }

  it('is the only dialog, and the one under it is where it was when it goes', async () => {
    const { rerender } = render(<Two upper={false} />);
    await act(() => pause(50));
    const row = screen.getByRole('button', { name: 'a habit' });
    row.focus();

    rerender(<Two upper />);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'A habit' })).toBeInTheDocument();
    expect(row.closest('.lk-mask')).toHaveAttribute('inert');
    await act(() => pause(50));
    expect(document.activeElement?.closest('[role="dialog"]')).toBe(screen.getByRole('dialog', { name: 'A habit' }));

    rerender(<Two upper={false} />);
    expect(row.closest('.lk-mask')).not.toHaveAttribute('inert');
    await act(() => pause(300));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(row).toHaveFocus();
  });

  it('with nothing to go back to, hands the keyboard to the sheet under it', async () => {
    // A reload with both of them up: nothing on this page opened either.
    const { rerender } = render(<Two upper />);
    await act(() => pause(50));
    (document.activeElement as HTMLElement).blur();
    rerender(<Two upper={false} />);
    await act(() => pause(300));
    expect(document.activeElement?.closest('[role="dialog"]')).toBe(screen.getByRole('dialog', { name: 'Health' }));
  });
});

describe('a sheet as a modal', () => {
  function Plain({ onClose }: { onClose: () => void }) {
    return (
      <Sheet open onClose={onClose} label="Why now?">
        <button type="button">first</button>
        <button type="button">last</button>
      </Sheet>
    );
  }

  it('takes its name from the label when it has no title', () => {
    render(<Plain onClose={() => undefined} />);
    expect(screen.getByRole('dialog', { name: 'Why now?' })).toHaveAttribute('aria-modal', 'true');
  });

  it('moves focus in, to the close control', async () => {
    render(<Plain onClose={() => undefined} />);
    await act(() => pause(0));
    expect(document.activeElement).toBe(screen.getAllByRole('button', { name: 'Close' })[1]);
  });

  it('keeps Tab to the places Tab goes: the far end of a grid is not its last stop', () => {
    render(
      <Sheet open onClose={() => undefined} label="A month">
        <button type="button">the one stop</button>
        <button type="button" tabIndex={-1}>
          another day
        </button>
      </Sheet>
    );
    // jsdom lays nothing out, so nothing has an offset parent: say that they do.
    for (const button of screen.getAllByRole('button')) Object.defineProperty(button, 'offsetParent', { value: document.body });
    const stop = screen.getByRole('button', { name: 'the one stop' });
    stop.focus();
    fireEvent.keyDown(stop, { key: 'Tab' });
    expect(screen.getAllByRole('button', { name: 'Close' })[1]).toHaveFocus();
  });

  it('closes on Escape, and keeps the key from reaching whatever is underneath', () => {
    const onClose = vi.fn();
    const underneath = vi.fn();
    window.addEventListener('keydown', underneath);
    render(<Plain onClose={onClose} />);

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(underneath).not.toHaveBeenCalled();
    window.removeEventListener('keydown', underneath);
  });

  it('closes on a tap outside', () => {
    const onClose = vi.fn();
    render(<Plain onClose={onClose} />);
    // The mask is the first of the two controls named Close; the X is the second.
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('draws inside a boundary when one is provided, and takes the viewport when not', () => {
    const frame = document.createElement('div');
    document.body.appendChild(frame);
    const { unmount } = render(
      <SheetBoundaryContext.Provider value={frame}>
        <Plain onClose={() => undefined} />
      </SheetBoundaryContext.Provider>
    );
    expect(frame.querySelector('[role="dialog"]')).not.toBeNull();
    expect(frame.querySelector('.lk-mask-viewport')).toBeNull();
    unmount();
    frame.remove();

    render(<Plain onClose={() => undefined} />);
    expect(document.body.querySelector('.lk-mask-viewport [role="dialog"]')).not.toBeNull();
  });
});
