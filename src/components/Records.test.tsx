/**
 * What is said before a page of records is drawn.
 *
 * The page under this one draws an empty list as an empty list, and is right to.
 * So whether it is drawn at all is the whole question: until the store has
 * answered an empty page is a guess, and when it cannot, it is untrue.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { RecordsState } from '../store/AppContext';
import { Records } from './Records';

const app = vi.hoisted(() => ({ records: 'ready' as string, rereadRecords: vi.fn(async () => undefined) }));

vi.mock('../store/AppContext', () => ({ useApp: () => app }));

afterEach(() => {
  cleanup();
  app.rereadRecords.mockClear();
});

function show(records: RecordsState): void {
  app.records = records;
  render(
    <Records>
      <p>nothing needs attention.</p>
    </Records>
  );
}

const page = () => screen.queryByText('nothing needs attention.');

describe('a page drawn from the local store', () => {
  it('is only the page once the store has been read', () => {
    show('ready');
    expect(page()).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('is not drawn while it is being read, which is said and is not a fault', () => {
    show('loading');
    expect(page()).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('reading what is on this device.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is not drawn when the store could not be read, and asking again is one tap', () => {
    show('failed');
    expect(page()).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('could not be read. nothing has been changed.');

    fireEvent.click(screen.getByRole('button', { name: 'try again' }));
    expect(app.rereadRecords).toHaveBeenCalledTimes(1);
  });

  it('stays when a later read fails, and says that it may be behind', () => {
    show('behind');
    expect(page()).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('may be a little behind');

    fireEvent.click(screen.getByRole('button', { name: 'try again' }));
    expect(app.rereadRecords).toHaveBeenCalledTimes(1);
  });
});
