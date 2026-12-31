/**
 * React's window onto the layer stack in `lib/layers`.
 *
 * `useLayer('journal')` is true while that layer is open, and re-renders when
 * Back, a reload, or anything else changes the answer.
 */

import { useCallback, useSyncExternalStore } from 'react';

import { closeLayer, openLayer, openLayers, subscribeLayers } from '../lib/layers';

const NONE: readonly string[] = Object.freeze([]);

function serverSnapshot(): readonly string[] {
  return NONE;
}

/** Every open layer, bottom to top. */
export function useLayers(): readonly string[] {
  return useSyncExternalStore(subscribeLayers, openLayers, serverSnapshot);
}

export interface LayerHandle {
  open: boolean;
  show: () => void;
  hide: () => void;
}

/** One layer: whether it is open, and how to open and close it. */
export function useLayer(id: string): LayerHandle {
  const layers = useLayers();
  const show = useCallback(() => openLayer(id), [id]);
  const hide = useCallback(() => closeLayer(id), [id]);
  return { open: layers.includes(id), show, hide };
}
