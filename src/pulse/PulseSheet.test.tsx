/**
 * The sheet, used the way an owner uses it, against the real journal.
 *
 * `createPulse`, `correctPulse`, the outbox and the fold are all real and run
 * on fake-indexeddb. Three things are replaced: the coder's network call, the
 * flush timer, and — where a test needs a write to be slow or to fail — the
 * outbox write itself.
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const scheduleFlushMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/sync', () => ({ scheduleFlush: scheduleFlushMock }));

const codePulseMock = vi.hoisted(() => vi.fn());
vi.mock('../services/coder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/coder')>();
  return { ...actual, codePulse: codePulseMock };
});

const outbox = vi.hoisted(() => ({ fail: false, hold: null as Promise<void> | null }));
vi.mock('../lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/db')>();
  return {
    ...actual,
    enqueue: async (events: Parameters<typeof actual.enqueue>[0]) => {
      if (outbox.hold !== null) await outbox.hold;
      if (outbox.fail) throw new Error('the device is full');
      return actual.enqueue(events);
    },
  };
});

import { closeDb, peekOutbox } from '../lib/db';
import type { OutboxRecord } from '../lib/db';
import { ENTITY, resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import { getPulses } from '../services/data';
import type { CaptureSuggestion, PulseSheetProps } from './contract';
import { PulseSheet } from './PulseSheet';

const NOW = new Date('2027-01-12T06:15:00.000Z');

type Calls = { onClose: ReturnType<typeof vi.fn>; onOpenHistory: ReturnType<typeof vi.fn>; onSaved: ReturnType<typeof vi.fn> };

function show(props: Partial<PulseSheetProps> = {}): Calls & { rerender: (next: Partial<PulseSheetProps>) => void } {
  const calls: Calls = { onClose: vi.fn(), onOpenHistory: vi.fn(), onSaved: vi.fn() };
  const element = (extra: Partial<PulseSheetProps>) => (
    <PulseSheet
      open
      suggestions={[]}
      onClose={calls.onClose}
      onOpenHistory={calls.onOpenHistory}
      onSaved={calls.onSaved}
      {...props}
      {...extra}
    />
  );
  const view = render(element({}));
  return { ...calls, rerender: (next) => view.rerender(element(next)) };
}

const field = () => screen.getByLabelText('The note') as HTMLTextAreaElement;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

function typeNote(text: string) {
  fireEvent.change(field(), { target: { value: text } });
}

/**
 * How many coder calls this line drew. Never the spy's total: coding is fired
 * and not awaited, so a call from one test can reach the coder inside the next.
 */
function codedTimes(line: string): number {
  return codePulseMock.mock.calls.filter(([text]) => text === line).length;
}

async function pulseEvents() {
  const queued = await peekOutbox<JournalEvent & OutboxRecord>();
  return queued.filter((event) => event.entity === ENTITY.pulse);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  resetSession();
  scheduleFlushMock.mockReset();
  codePulseMock.mockReset();
  codePulseMock.mockResolvedValue(null);
  outbox.fail = false;
  outbox.hold = null;
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  resetSession();
  await closeDb();
  for (const name of ['meridian', 'meridian-capture']) {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
      request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
    });
  }
});

describe('typing a note', () => {
  it('saves on one control, says so after the write, and codes it exactly once', async () => {
    const { onSaved } = show();

    typeNote('  the kettle is on  ');
    fireEvent.click(button('Save'));

    expect(await screen.findByRole('heading', { name: 'Saved' })).toBeInTheDocument();
    expect(screen.getByText('the kettle is on')).toBeInTheDocument();

    const rows = await getPulses();
    expect(rows).toEqual([{ id: rows[0].id, text: 'the kettle is on', at: NOW.toISOString() }]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith({ id: rows[0].id, at: NOW.toISOString(), text: 'the kettle is on' });
    expect(scheduleFlushMock).toHaveBeenCalled();
    await waitFor(() => expect(codedTimes('the kettle is on')).toBe(0));
  });

  it('saves on Enter, and closes on the next one', async () => {
    const { onClose } = show();

    typeNote('the ferry left early');
    fireEvent.keyDown(field(), { key: 'Enter' });

    const done = await screen.findByRole('button', { name: 'Done' });
    // Focus follows: the control that saved is gone, and focus dropped on the
    // page behind would take Escape and Tab with it.
    await waitFor(() => expect(done).toHaveFocus());
    fireEvent.click(done);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(await getPulses()).toHaveLength(1);
  });

  it('leaves Enter to an input method that is still composing, and to Shift', () => {
    show();
    typeNote('ふ');
    fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });

    expect(screen.getByRole('heading', { name: 'A quick note' })).toBeInTheDocument();
  });

  it('keeps the instant the owner began, however long they took', async () => {
    show();
    typeNote('the');
    vi.setSystemTime(new Date(NOW.getTime() + 4 * 60_000));
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));

    await screen.findByRole('heading', { name: 'Saved' });
    expect((await getPulses())[0].at).toBe(NOW.toISOString());
  });

  it('offers nothing to save until there are words', () => {
    show();
    expect(button('Save')).toBeDisabled();
    typeNote('   ');
    expect(button('Save')).toBeDisabled();
    typeNote('one');
    expect(button('Save')).toBeEnabled();
  });
});

describe('a save is what the store says it is', () => {
  it('never shows a note as saved before its write has resolved', async () => {
    let release: () => void = () => undefined;
    outbox.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { onSaved } = show();

    typeNote('the ferry left early');
    fireEvent.click(button('Save'));

    expect(await screen.findByRole('button', { name: 'Saving' })).toBeDisabled();
    expect(screen.queryByRole('heading', { name: 'Saved' })).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();

    outbox.hold = null;
    release();
    expect(await screen.findByRole('heading', { name: 'Saved' })).toBeInTheDocument();
  });

  it('keeps the words and says so when the write failed, and saves the same note on a retry', async () => {
    outbox.fail = true;
    const { onSaved } = show();

    typeNote('the tide came in');
    fireEvent.click(button('Save'));

    expect(await screen.findByText(/^Not saved\./)).toBeInTheDocument();
    expect(field().value).toBe('the tide came in');
    expect(onSaved).not.toHaveBeenCalled();
    expect(await getPulses()).toHaveLength(0);

    outbox.fail = false;
    vi.setSystemTime(new Date(NOW.getTime() + 9 * 60_000));
    fireEvent.click(button('Save'));

    await screen.findByRole('heading', { name: 'Saved' });
    const rows = await getPulses();
    expect(rows).toHaveLength(1);
    // The retry is the same capture: it still happened when it happened.
    expect(rows[0].at).toBe(NOW.toISOString());
    // The attempt that failed cost nothing.
    await waitFor(() => expect(codedTimes('the tide came in')).toBe(0));
  });

  it('makes one note, one callback and no legacy coder call out of a double tap', async () => {
    const { onSaved } = show();

    typeNote('the lamp is out');
    const save = button('Save');
    fireEvent.click(save);
    fireEvent.click(save);
    fireEvent.keyDown(field(), { key: 'Enter' });

    await screen.findByRole('heading', { name: 'Saved' });
    expect(await pulseEvents()).toHaveLength(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(codedTimes('the lamp is out')).toBe(0));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(codedTimes('the lamp is out')).toBe(0);
  });

  it('is finished whether or not the coder ever answers', async () => {
    codePulseMock.mockImplementation(() => new Promise(() => undefined));
    show();

    typeNote('the coder never says');
    fireEvent.click(button('Save'));

    expect(await screen.findByRole('button', { name: 'Done' })).toBeEnabled();
    await waitFor(() => expect(codedTimes('the coder never says')).toBe(0));
  });

  it('keeps the words when the coding fails', async () => {
    codePulseMock.mockRejectedValue(new Error('offline'));
    show();

    typeNote('out past the breakwater');
    fireEvent.click(button('Save'));

    await screen.findByRole('heading', { name: 'Saved' });
    await waitFor(() => expect(codedTimes('out past the breakwater')).toBe(0));
    const [row] = await getPulses();
    expect(row).toEqual({ id: row.id, text: 'out past the breakwater', at: NOW.toISOString() });
  });
});

describe('what a saved note can change', () => {
  function suggestion(over: Partial<CaptureSuggestion>): CaptureSuggestion {
    return { id: 'one', kind: 'area', label: 'Health', apply: vi.fn(async () => undefined), ...over };
  }

  async function savedWith(suggestions: CaptureSuggestion[]) {
    const view = show({ suggestions });
    typeNote('the ferry left early');
    fireEvent.click(button('Save'));
    await screen.findByRole('heading', { name: 'Saved' });
    return view;
  }

  it('offers nothing before the note is safe, and applies nothing by itself', async () => {
    const health = suggestion({ color: '#158555' });
    show({ suggestions: [health] });
    expect(screen.queryByRole('button', { name: 'Health' })).toBeNull();

    typeNote('the ferry left early');
    fireEvent.click(button('Save'));

    expect(await screen.findByRole('button', { name: 'Health' })).toBeEnabled();
    expect(health.apply).not.toHaveBeenCalled();
  });

  it('puts the completion first, then the areas with their dots, then the rest', async () => {
    await savedWith([
      suggestion({ id: 'm', kind: 'morning', label: 'Morning covered' }),
      suggestion({ id: 'h', kind: 'area', label: 'Health', color: '#158555' }),
      suggestion({ id: 'c', kind: 'complete', label: 'Mark Project sign-off done' }),
      suggestion({ id: 's', kind: 'area', label: 'Self', color: '#D9433E' }),
    ]);

    const group = screen.getByRole('group', { name: 'What this note can change' });
    expect(within(group).getAllByRole('button').map((one) => one.textContent)).toEqual([
      'Mark Project sign-off done',
      'Health',
      'Self',
      'Morning covered',
    ]);
    expect(within(group).getByRole('button', { name: 'Health' }).querySelector('.lk-dot')).not.toBeNull();
    expect(within(group).getByRole('button', { name: 'Morning covered' }).querySelector('.lk-dot')).toBeNull();
  });

  it('accepts one exactly once, however many times it is tapped, and can take it back', async () => {
    let settle: () => void = () => undefined;
    const undo = vi.fn(async () => undefined);
    const apply = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        })
    );
    await savedWith([suggestion({ id: 'c', kind: 'complete', label: 'Mark Project sign-off done', apply, undo })]);

    const chip = screen.getByRole('button', { name: 'Mark Project sign-off done' });
    fireEvent.click(chip);
    fireEvent.click(chip);
    expect(chip).toBeDisabled();
    fireEvent.click(chip);
    expect(apply).toHaveBeenCalledTimes(1);
    const [row] = await getPulses();
    expect(apply).toHaveBeenCalledWith({ id: row.id, at: row.at, text: row.text });

    settle();
    const undoButton = await screen.findByRole('button', { name: 'Undo Mark Project sign-off done' });
    expect(screen.queryByRole('button', { name: 'Mark Project sign-off done' })).toBeNull();

    fireEvent.click(undoButton);
    expect(await screen.findByRole('button', { name: 'Mark Project sign-off done' })).toBeEnabled();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('says when one was not applied and lets it be tried again', async () => {
    const apply = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('stale')).mockResolvedValue(undefined);
    await savedWith([suggestion({ label: 'Family', apply })]);

    fireEvent.click(screen.getByRole('button', { name: 'Family' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Family: not applied');

    fireEvent.click(screen.getByRole('button', { name: 'Family' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Family' })).toBeNull());
    expect(screen.getByText('Family')).toBeInTheDocument();
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it('keeps an accepted one on screen with its undo when the caller stops offering it', async () => {
    const one = suggestion({ id: 'c', kind: 'complete', label: 'Mark Project sign-off done', undo: vi.fn(async () => undefined) });
    const { rerender } = await savedWith([one]);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Project sign-off done' }));
    await screen.findByRole('button', { name: 'Undo Mark Project sign-off done' });

    rerender({ suggestions: [] });

    expect(screen.getByRole('button', { name: 'Undo Mark Project sign-off done' })).toBeEnabled();
  });
});

describe('the way out', () => {
  it('goes to Pulse history', () => {
    const { onOpenHistory } = show();
    fireEvent.click(button('Pulse history'));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);
  });
});
