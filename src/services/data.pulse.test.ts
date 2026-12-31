/**
 * The two things capture needed from the data API: a save that can be repeated
 * without repeating the note, and a correction that replaces a line without
 * ever editing one.
 *
 * Everything runs against fake-indexeddb with the real journal and the real
 * fold. Only the coder's network call is replaced, and one seam is opened in
 * the outbox write: a pull can drop the session while a save is still being
 * made, which is the one moment a saved line used to be reported as lost.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const codePulseMock = vi.hoisted(() => vi.fn());
vi.mock('./coder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./coder')>();
  return { ...actual, codePulse: codePulseMock };
});

const seam = vi.hoisted(() => ({ afterEnqueue: null as (() => void) | null }));
vi.mock('../lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/db')>();
  return {
    ...actual,
    enqueue: async (events: Parameters<typeof actual.enqueue>[0]) => {
      await actual.enqueue(events);
      const run = seam.afterEnqueue;
      seam.afterEnqueue = null;
      run?.();
    },
  };
});

import { closeDb, peekOutbox } from '../lib/db';
import type { OutboxRecord } from '../lib/db';
import { ENTITY, resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import { CODER_REV } from './coder';
import type { Coding } from './coder';
import { codeCapturedPulse, correctPulse, createPulse, deletePulse, enrichPulse, getPulses } from './data';

const NOW = new Date('2027-01-12T06:15:00.000Z');
const BEGAN = '2027-01-12T06:02:30.000Z';

const CODING: Coding = {
  signal: 'note',
  domain: 'garden',
  activity: null,
  people: [],
  span: { start: BEGAN, end: null, approx: false },
  links: { eventId: null },
  nutrition: { kcal: 300, kcalSource: 'estimated' },
  corrections: [],
  coderRev: CODER_REV,
  effects: [],
  vocabProposal: null,
};

async function pulseEvents(): Promise<(JournalEvent & OutboxRecord)[]> {
  const queued = await peekOutbox<JournalEvent & OutboxRecord>();
  return queued.filter((event) => event.entity === ENTITY.pulse);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  resetSession();
  codePulseMock.mockReset();
  codePulseMock.mockResolvedValue(null);
  seam.afterEnqueue = null;
});

afterEach(async () => {
  vi.useRealTimers();
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

describe('createPulse with nothing but text', () => {
  it('is what it always was: a fresh id, now, and exactly two fields', async () => {
    const row = await createPulse('  moved the canoe  ');

    expect(row).toEqual({ id: row.id, text: 'moved the canoe', at: NOW.toISOString() });
    const events = await pulseEvents();
    expect(events).toHaveLength(1);
    expect(events[0].fields).toEqual({ text: 'moved the canoe', at: NOW.toISOString() });
  });

  it('writes a second pulse for a second call — two utterances may use the same words', async () => {
    const first = await createPulse('watered the ferns');
    const second = await createPulse('watered the ferns');

    expect(second.id).not.toBe(first.id);
    expect(await getPulses()).toHaveLength(2);
  });
});

describe('createPulse with an id and an instant', () => {
  it('keeps the instant the owner began, not the one it was saved at', async () => {
    const row = await createPulse('found the oar', { id: 'capture-1', at: BEGAN });

    expect(row).toEqual({ id: 'capture-1', text: 'found the oar', at: BEGAN });
  });

  it('writes nothing the second time and hands back the pulse that is there', async () => {
    const first = await createPulse('found the oar', { id: 'capture-1', at: BEGAN });
    const again = await createPulse('found the oar, again', { id: 'capture-1', at: NOW.toISOString() });

    expect(again).toEqual(first);
    expect(await pulseEvents()).toHaveLength(1);
  });

  it('writes once when two calls for one capture arrive together', async () => {
    const [a, b] = await Promise.all([
      createPulse('found the oar', { id: 'capture-1', at: BEGAN }),
      createPulse('found the oar', { id: 'capture-1', at: BEGAN }),
    ]);

    expect(a).toEqual(b);
    expect(await pulseEvents()).toHaveLength(1);
  });

  it('is still idempotent after a reload', async () => {
    await createPulse('found the oar', { id: 'capture-1', at: BEGAN });
    resetSession();
    await createPulse('found the oar', { id: 'capture-1', at: BEGAN });

    expect(await pulseEvents()).toHaveLength(1);
  });

  it('does not report a saved line as lost when a pull drops the session mid-write', async () => {
    // `syncDown` resets the session on every foreground, which is exactly when
    // a phone is picked up to capture something. The write had landed and the
    // read-back found an empty session.
    seam.afterEnqueue = resetSession;

    const row = await createPulse('found the oar', { id: 'capture-1', at: BEGAN });

    expect(row).toEqual({ id: 'capture-1', text: 'found the oar', at: BEGAN });
    expect(await pulseEvents()).toHaveLength(1);
  });
});

describe('correctPulse', () => {
  it('puts a new pulse at the original instant in place of the old one, in one commit', async () => {
    const original = await createPulse('met Orla at the pear', { id: 'capture-1', at: BEGAN });

    const corrected = await correctPulse(original.id, '  met Orla at the pier  ');

    expect(corrected).toEqual({ id: corrected.id, text: 'met Orla at the pier', at: BEGAN });
    expect(corrected.id).not.toBe(original.id);
    expect(await getPulses()).toEqual([corrected]);

    const [, removal, replacement] = await pulseEvents();
    expect(removal).toMatchObject({ type: 'delete', entityId: original.id });
    expect(replacement).toMatchObject({
      type: 'upsert',
      entityId: corrected.id,
      fields: { text: 'met Orla at the pier', at: BEGAN },
    });
    // One commit: one timestamp, and never a moment with neither or both.
    expect(replacement.ts).toBe(removal.ts);
  });

  it('leaves the original utterance in the journal exactly as it was said', async () => {
    const original = await createPulse('met Orla at the pear', { id: 'capture-1', at: BEGAN });
    await correctPulse(original.id, 'met Orla at the pier');

    const [said] = await pulseEvents();
    expect(said).toMatchObject({ entityId: original.id, fields: { text: 'met Orla at the pear', at: BEGAN } });
  });

  it('carries nothing over from the coding of the wrong words', async () => {
    const original = await createPulse('ate a pear', { id: 'capture-1', at: BEGAN });
    await enrichPulse(original.id, CODING);

    const corrected = await correctPulse(original.id, 'met a bear');

    expect(corrected).toEqual({ id: corrected.id, text: 'met a bear', at: BEGAN });
  });

  it('is not undone by a coder still answering for the old words', async () => {
    const original = await createPulse('ate a pear', { id: 'capture-1', at: BEGAN });
    let answer: (coding: Coding | null) => void = () => undefined;
    codePulseMock.mockImplementationOnce(
      () =>
        new Promise<Coding | null>((resolve) => {
          answer = resolve;
        })
    );
    const late = codeCapturedPulse(original.id);
    await vi.waitFor(() => expect(codePulseMock).toHaveBeenCalledTimes(1));

    const corrected = await correctPulse(original.id, 'met a bear');
    answer(CODING);
    await late;

    // No ghost under the old id, and the new words are still uncoded rather
    // than carrying an interpretation of the old ones.
    expect(await getPulses()).toEqual([{ id: corrected.id, text: 'met a bear', at: BEGAN }]);
    // The late answer cost nothing further.
    expect(codePulseMock).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when the words are the same', async () => {
    const original = await createPulse('met Orla at the pier', { id: 'capture-1', at: BEGAN });

    expect(await correctPulse(original.id, ' met Orla at the pier ')).toEqual(original);
    expect(await pulseEvents()).toHaveLength(1);
  });

  it('refuses to correct a line into nothing, and leaves it standing', async () => {
    const original = await createPulse('met Orla at the pier', { id: 'capture-1', at: BEGAN });

    await expect(correctPulse(original.id, '   ')).rejects.toThrow('no text');
    expect(await getPulses()).toEqual([original]);
  });

  it('refuses a pulse that is already gone, and writes nothing', async () => {
    const original = await createPulse('met Orla at the pier', { id: 'capture-1', at: BEGAN });
    await deletePulse(original.id);
    const before = (await pulseEvents()).length;

    await expect(correctPulse(original.id, 'met Orla at the jetty')).rejects.toThrow('no matching record');
    expect(await pulseEvents()).toHaveLength(before);
  });

  it('makes one correction out of two that arrive together', async () => {
    const original = await createPulse('met Orla at the pear', { id: 'capture-1', at: BEGAN });

    const results = await Promise.allSettled([
      correctPulse(original.id, 'met Orla at the pier'),
      correctPulse(original.id, 'met Orla at the pier'),
    ]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(await getPulses()).toHaveLength(1);
  });
});
