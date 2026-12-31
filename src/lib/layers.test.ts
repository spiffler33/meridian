/**
 * Layers: the record of what is open over a view.
 *
 * What is pinned is the promise the owner's thumb relies on — one history
 * entry per open however it was gestured, Back closes the top thing and only
 * that, and a close from the interface removes the entry the open made rather
 * than leaving one stranded.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  closeLayer,
  closeTopLayer,
  isLayerOpen,
  openLayer,
  openLayers,
  resetLayersForTest,
  subscribeLayers,
} from './layers';

/** jsdom delivers `popstate` on a later task, as a browser does. */
function historySettled(): Promise<void> {
  return new Promise(resolve => {
    const done = () => {
      window.removeEventListener('popstate', done);
      // One more turn, so the store's own listener has run before the test reads it.
      setTimeout(resolve, 0);
    };
    window.addEventListener('popstate', done);
  });
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
});

describe('opening', () => {
  it('pushes exactly one history entry and records the layer in its state', () => {
    const before = window.history.length;

    openLayer('journal');

    expect(window.history.length).toBe(before + 1);
    expect(window.history.state).toEqual({ layers: ['journal'] });
    expect(isLayerOpen('journal')).toBe(true);
  });

  it('does nothing the second time — a double tap is one layer', () => {
    openLayer('journal');
    const once = window.history.length;

    openLayer('journal');

    expect(window.history.length).toBe(once);
    expect(openLayers()).toEqual(['journal']);
  });

  it('stacks, bottom to top', () => {
    openLayer('journal');
    openLayer('sheet:why');

    expect(openLayers()).toEqual(['journal', 'sheet:why']);
  });

  it('keeps whatever else the entry already carried in its state', () => {
    window.history.replaceState({ scroll: 120 }, '', '/');

    openLayer('journal');

    expect(window.history.state).toEqual({ scroll: 120, layers: ['journal'] });
  });
});

describe('closing', () => {
  it('reads as closed at once, and removes the entry the open made', async () => {
    const before = window.history.length;
    openLayer('journal');

    const settled = historySettled();
    closeLayer('journal');

    // The interface must not wait a task to fold.
    expect(isLayerOpen('journal')).toBe(false);

    await settled;
    expect(window.history.state).toBeNull();
    expect(isLayerOpen('journal')).toBe(false);
    // Nothing stranded: Forward exists, but the stack did not grow past it.
    expect(window.history.length).toBe(before + 1);
  });

  it('closes everything above the layer it is asked to close', async () => {
    openLayer('journal');
    openLayer('sheet:why');

    const settled = historySettled();
    closeLayer('journal');

    expect(openLayers()).toEqual([]);
    await settled;
    expect(window.history.state).toBeNull();
  });

  it('closes only the top when asked for the top', async () => {
    openLayer('journal');
    openLayer('sheet:light:health');

    const settled = historySettled();
    expect(closeTopLayer()).toBe(true);

    expect(openLayers()).toEqual(['journal']);
    await settled;
    expect(window.history.state).toEqual({ layers: ['journal'] });
  });

  it('answers false, and touches nothing, when nothing is open', () => {
    const before = window.history.length;
    expect(closeTopLayer()).toBe(false);
    expect(window.history.length).toBe(before);
  });

  it('is a no-op for a layer that is not open', () => {
    openLayer('journal');
    closeLayer('sheet:why');
    expect(openLayers()).toEqual(['journal']);
  });
});

describe('Back', () => {
  it('closes the top layer and tells whoever is listening', async () => {
    openLayer('journal');
    let told = 0;
    const stop = subscribeLayers(() => {
      told += 1;
    });

    const settled = historySettled();
    window.history.back();
    await settled;

    expect(isLayerOpen('journal')).toBe(false);
    expect(told).toBeGreaterThan(0);
    stop();
  });

  it('returning to an entry that had a layer open finds it open', async () => {
    openLayer('journal');
    // A view change: a new entry, with no layers in it.
    window.history.pushState(null, '', '#view=direction');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(isLayerOpen('journal')).toBe(false);

    const settled = historySettled();
    window.history.back();
    await settled;

    expect(isLayerOpen('journal')).toBe(true);
  });
});

describe('reopening while a close is still travelling', () => {
  it('waits for the close to land, then opens — once', async () => {
    openLayer('journal');

    const settled = historySettled();
    closeLayer('journal');
    openLayer('journal');
    await settled;

    expect(openLayers()).toEqual(['journal']);
    expect(window.history.state).toEqual({ layers: ['journal'] });
  });
});

describe('the snapshot', () => {
  it('is the same array until something changes, so a subscriber does not loop', () => {
    openLayer('journal');
    const first = openLayers();
    expect(openLayers()).toBe(first);
  });

  it('ignores a history state that is not ours to read', () => {
    window.history.replaceState({ layers: 'journal' }, '', '/');
    resetLayersForTest();
    expect(openLayers()).toEqual([]);

    window.history.replaceState({ layers: ['journal', 7, null] }, '', '/');
    resetLayersForTest();
    expect(openLayers()).toEqual(['journal']);
  });
});
