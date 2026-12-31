/**
 * What the Direction tests share. Imported by tests only.
 *
 * Every gateway call the fake answers settles within a turn of the event loop,
 * so one turn after a tap is "everything that tap caused has happened" — no
 * polling, and nothing left running into the next assertion.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';

import { resetLayersForTest } from '../../lib/layers';
import type { ViewType } from '../../types';
import { DirectionView } from '../DirectionView';
import type { DirectionSnapshot } from './gateway';
import type { FakeGateway, FakeSeed } from './fakeGateway';
import { createFakeGateway } from './fakeGateway';

// The page is a large one to find things in by role, and the machine this runs
// on is usually doing something else. A slow answer is not a wrong one.
vi.setConfig({ testTimeout: 20_000 });

// jsdom has no page to scroll and says so loudly each time it is asked.
window.scrollTo = vi.fn();

/** Let everything already under way finish. */
export async function turn(): Promise<void> {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

export async function tap(element: HTMLElement): Promise<void> {
  // A pointer focuses what it presses, and `fireEvent.click` alone does not.
  act(() => element.focus());
  fireEvent.click(element);
  await turn();
}

export function fill(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

/** What an element says, as it reads: the spaces that keep a date on one line are still spaces. */
export function wordsOf(element: HTMLElement): string {
  return (element.textContent ?? '').split('\u00a0').join(' ');
}

/** By role and exact accessible name, which is how the owner's screen reader finds it. */
export function button(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

export interface Shown {
  gateway: FakeGateway;
  onViewChange: ReturnType<typeof vi.fn<(view: ViewType) => void>>;
  container: HTMLElement;
  unmount: () => void;
  /** What the gateway would answer now. */
  now: () => Promise<DirectionSnapshot>;
}

export async function showDirection(seed: FakeSeed): Promise<Shown> {
  const gateway = createFakeGateway(seed);
  const onViewChange = vi.fn<(view: ViewType) => void>();
  const { container, unmount } = render(<DirectionView gateway={gateway} onViewChange={onViewChange} />);
  await turn();
  return { gateway, onViewChange, container, unmount, now: () => gateway.load() };
}

/** What is open over the page is recorded in the history, which outlives a test unless it is told not to. */
export function forgetLayers(layers: string[] = []): void {
  window.history.replaceState(layers.length === 0 ? null : { layers }, '', '/');
  resetLayersForTest();
}

/** A sheet leaves over 180ms. What matters to a test is that it does leave. */
export async function sheetGone(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 10_000 });
}

/** Open one of the five areas. Its button carries the light's words as well, so it is found by its start. */
export async function openArea(label: string): Promise<void> {
  const row = screen
    .getAllByRole('button')
    .find(element => element.hasAttribute('aria-expanded') && element.textContent?.startsWith(label));
  if (row === undefined) throw new Error(`no area called ${label}`);
  await tap(row);
}
