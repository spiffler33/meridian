/**
 * Choosing what reads a note: nothing to begin with, one at a time, and nothing
 * that would not answer. Every look is counted, and none carries a note.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { closeDb } from '../lib/db';
import { chosenInterpreter, chooseInterpreter, loadRelay, relay, saveRelay } from '../services/interpretationProviders';
import { InterpretationSettings } from './InterpretationSettings';

const KEY = 'reader-key-for-tests-only-0123456789wxyz';
let asked: { url: string; method: string | undefined; body: unknown }[];
let answer: () => Response;

beforeEach(() => {
  asked = [];
  answer = () => Response.json({ ready: true });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    asked.push({ url, method: init.method, body: init.body });
    return answer();
  }));
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await closeDb();
  await new Promise<void>((resolve) => {
    const gone = indexedDB.deleteDatabase('meridian');
    gone.onsuccess = gone.onerror = () => resolve();
  });
});

const choice = (name: RegExp) => screen.findByRole('radio', { name });
const ready = async () => {
  render(<InterpretationSettings />);
  await waitFor(async () => expect(await choice(/^nothing/)).toBeEnabled());
};

it('starts with nothing, and says what would be sent, what never is, and that the coder is another job', async () => {
  await ready();
  expect(await choice(/^nothing/)).toBeChecked();
  expect(screen.getByText(/the titles of your open commitments/)).toBeInTheDocument();
  expect(screen.getByText(/sent once to each, and each is charged for/)).toBeInTheDocument();
  expect(asked).toEqual([]);
});

it('does not switch on a service nobody has set up, or one that does not answer as itself', async () => {
  await ready();
  fireEvent.click(await choice(/^your own service/));
  expect(await screen.findByText(/^not switched on\. no service has been set up/)).toBeInTheDocument();
  expect(asked).toEqual([]);

  // The address and a key, and behind them only the app's own site.
  answer = () => new Response('<html></html>');
  fireEvent.change(screen.getByLabelText('key for your service'), { target: { value: KEY } });
  fireEvent.click(screen.getByRole('button', { name: 'save your service' }));
  await screen.findByText(/^saved on this device/);
  fireEvent.click(await choice(/^your own service/));
  expect(await screen.findByText(/^not switched on\. nothing that reads notes answered/)).toBeInTheDocument();
  expect(await choice(/^nothing/)).toBeChecked();
  expect((await chosenInterpreter()).id).toBe('none');

  answer = () => Response.json({ ready: true });
  fireEvent.click(await choice(/^your own service/));
  await waitFor(async () => expect(await choice(/^your own service/)).toBeChecked());
  expect((await chosenInterpreter()).id).toBe('relay');
  for (const one of asked) expect(one).toMatchObject({ method: 'GET', body: undefined });
});

it('never shows a saved key back, and keeps it when only the address is saved again', async () => {
  await saveRelay({ address: location.origin, key: KEY });
  await ready();
  const field = screen.getByLabelText<HTMLInputElement>('key for your service');
  await waitFor(() => expect(field.placeholder).toBe('one is saved, ending in wxyz'));
  expect(field.value).toBe('');
  expect(document.body.innerHTML).not.toContain(KEY);
  fireEvent.click(screen.getByRole('button', { name: 'save your service' }));
  await screen.findByText(/^saved on this device/);
  expect((await loadRelay()).key).toBe(KEY);
});

it('refuses an address this build may not talk to', async () => {
  await ready();
  fireEvent.change(screen.getByLabelText('address of your service'), { target: { value: 'https://elsewhere.invalid' } });
  fireEvent.change(screen.getByLabelText('key for your service'), { target: { value: KEY } });
  fireEvent.click(screen.getByRole('button', { name: 'save your service' }));
  expect(await screen.findByText(/^not saved\. this build may only/)).toBeInTheDocument();
  expect(await loadRelay()).toEqual({ address: '', key: '' });
});

it('switches off before the key goes, and off needs nobody’s leave', async () => {
  await saveRelay({ address: location.origin, key: KEY });
  await chooseInterpreter(relay);
  await ready();
  await waitFor(async () => expect(await choice(/^your own service/)).toBeChecked());
  fireEvent.click(await screen.findByRole('button', { name: 'clear your service' }));
  await waitFor(async () => expect(await choice(/^nothing/)).toBeChecked());
  expect((await chosenInterpreter()).id).toBe('none');
  expect(await loadRelay()).toEqual({ address: '', key: '' });
  expect(asked).toEqual([]);
});
