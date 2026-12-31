/**
 * What the Direction tests share. Imported by tests only.
 *
 * Every gateway call the fake answers settles within a turn of the event loop,
 * so one turn after a tap is "everything that tap caused has happened" — no
 * polling, and nothing left running into the next assertion.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';

import type { ViewType } from '../../types';
import { DirectionView } from '../DirectionView';
import type { DirectionSnapshot } from './gateway';
import type { FakeGateway, FakeSeed } from './fakeGateway';
import { createFakeGateway } from './fakeGateway';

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

/** Open one of the five areas. Its button carries the light's words as well, so it is found by its start. */
export async function openArea(label: string): Promise<void> {
  const row = screen
    .getAllByRole('button')
    .find(element => element.hasAttribute('aria-expanded') && element.textContent?.startsWith(label));
  if (row === undefined) throw new Error(`no area called ${label}`);
  await tap(row);
}
