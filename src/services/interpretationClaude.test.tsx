/**
 * Claude as the reader: what is sent, what is made of each kind of answer, and
 * that it is paid for no more often than it is asked. Goes with
 * `interpretationClaude.ts`. Anthropic is a stand-in throughout.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import { asked, did, GOALS, on, reading, SWAM_WALKED_MIGHT, swamWalkedMight, TODAY } from '../interpret/fixtures';
import { closeDb } from '../lib/db';
import { resetSession } from '../lib/entities';
import { PulseSheet } from '../pulse/PulseSheet';
import { clearApiKey, saveApiKey } from './claude';
import { CODER_MODEL } from './coder';
import { codeUncodedPulses, createPulse, getPulses } from './data';
import { saveGoal } from './direction';
import { createHabitPorts } from './habits';
import { createNoteReader } from './interpretation';
import { interpreter } from './interpretationClaude';
import { chooseInterpreter, INTERPRETERS, none } from './interpretationProviders';

const MESSAGES = 'https://api.anthropic.com/v1/messages';
type Body = { model: string; system: string; output_config: { format?: unknown }; messages: { content: string }[] };
let sent: { url: string; init: RequestInit; body: Body }[];
let answer: () => Response | Promise<Response>;

const message = (made: unknown, over: object = {}) => () =>
  Response.json({ stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text: typeof made === 'string' ? made : JSON.stringify(made) }], ...over });

/** The two jobs go to one address, and are told apart by what is asked for. */
const forReader = () => sent.filter(({ url, body }) => url === MESSAGES && body.output_config.format !== undefined);
const forCoder = () => sent.filter(({ url, body }) => url === MESSAGES && body.output_config.format === undefined);

beforeEach(async () => {
  resetSession();
  sent = [];
  answer = message(reading(swamWalkedMight));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = (init.body === undefined ? {} : JSON.parse(String(init.body))) as Body;
    sent.push({ url, init, body });
    return url === MESSAGES && body.output_config.format === undefined ? message('not JSON')() : answer();
  }));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await saveApiKey('synthetic-claude-key');
});

afterEach(async () => {
  cleanup();
  await clearApiKey();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeDb();
  for (const name of ['meridian', 'meridian-capture']) {
    await new Promise<void>((resolve) => {
      const gone = indexedDB.deleteDatabase(name);
      gone.onsuccess = gone.onerror = () => resolve();
    });
  }
  resetSession();
});

const { request } = asked(SWAM_WALKED_MIGHT);
const read = () => interpreter.read!(request, new AbortController().signal);

describe('one note', () => {
  it('is one request, to the coder’s model, without its id', async () => {
    expect(await read()).toEqual({ answered: true, reply: { noteId: request.noteId, revision: request.revision, reading: reading(swamWalkedMight) } });
    expect(sent).toHaveLength(1);
    expect(sent[0].body.model).toBe(CODER_MODEL);
    expect(new Headers(sent[0].init.headers).get('x-api-key')).toBe('synthetic-claude-key');
    for (const kept of [request.noteId, request.revision]) expect(JSON.stringify(sent[0].body)).not.toContain(kept);
  });

  it.each<[string, () => Response | Promise<Response>, string]>([
    ['refused', message(reading(), { stop_reason: 'refusal' }), 'failed'],
    ['cut short', message(reading(), { stop_reason: 'max_tokens' }), 'failed'],
    ['not JSON', message('swam'), 'failed'],
    ['a key it does not know', () => new Response('', { status: 401 }), 'key'],
    ['nothing left to spend', () => new Response('', { status: 402 }), 'credit'],
    ['overloaded', () => new Response('', { status: 529 }), 'busy'],
    ['broken', () => new Response('', { status: 500 }), 'failed'],
    ['no connection', () => Promise.reject(new TypeError('synthetic-claude-key')), 'offline'],
  ])('that comes back %s is named, and not asked again', async (_, made, why) => {
    answer = made;
    expect(await read()).toEqual({ answered: false, why });
    expect(sent).toHaveLength(1);
  });

  it('is not sent without a key', async () => {
    await clearApiKey();
    expect(await interpreter.availability()).toMatchObject({ available: false });
    expect(await read()).toEqual({ answered: false, why: 'key' });
    expect(await interpreter.check!()).toBe('refused');
    expect(sent).toEqual([]);
  });

  it('can be preceded by a look that sends no note', async () => {
    answer = () => Response.json({});
    expect(await interpreter.check!()).toBe('ok');
    answer = () => new Response('', { status: 404 });
    expect(await interpreter.check!()).toBe('absent');
    expect(sent.map(({ url, init }) => [init.method, init.body, url.endsWith(`/models/${CODER_MODEL}`)])).toEqual([['GET', undefined, true], ['GET', undefined, true]]);
  });
});

describe('beside the coder', () => {
  const ports = () => {
    const made = createHabitPorts();
    return { made, reader: createNoteReader({ facts: made.facts, habits: made.habits, ready: made.ready }) };
  };

  it('is found by the app, and is off', async () => {
    expect(INTERPRETERS).toContain(interpreter);
    const { made, reader } = ports();
    expect(await reader.isOn()).toBe(false);
    reader.dispose();
    made.dispose();
  });

  it('a saved note is sent once to each, and the coder’s sweeps send nothing to the reader', async () => {
    const swim = GOALS[0];
    await saveGoal({ id: swim.id, area: swim.area, kind: swim.kind, text: swim.text, name: swim.name, cadence: swim.cadence, sources: swim.sources }, 'journal');
    await chooseInterpreter(interpreter);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(`${TODAY}T08:00:00.000Z`) });
    answer = message(reading({ observations: [did('swim', on(TODAY), 'swam')] }));
    const { made, reader } = ports();
    try {
      render(<PulseSheet open suggestions={[]} onClose={() => undefined} onOpenHistory={() => undefined} reader={reader} />);
      fireEvent.change(screen.getByLabelText('The note'), { target: { value: 'swam' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/^Read by Claude\./)).toBeInTheDocument();
      await waitFor(() => expect(forCoder()).toHaveLength(1));
      expect(forReader()).toHaveLength(1);

      await createPulse('an older one');
      await reader.isOn();
      await codeUncodedPulses();
      expect(forCoder().length).toBeGreaterThan(1);
      expect(forReader()).toHaveLength(1);
      expect(await getPulses()).toHaveLength(2);
    } finally {
      await chooseInterpreter(none);
      reader.dispose();
      made.dispose();
      vi.useRealTimers();
    }
  });
});
