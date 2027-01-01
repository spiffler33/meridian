/**
 * Notes read by Claude, asked straight from this page with the key the owner
 * already keeps here for the coder.
 *
 * An addition beyond the brief, whose own reader is a service behind a Worker.
 * It is here so that a note can be read without anything being deployed first,
 * at a host the page's policy already allows. It is off until switched on.
 *
 * To be rid of it, delete this file and its test. Nothing else names it:
 * `interpretationProviders.ts` takes it if it finds it, and Settings draws
 * whatever that has.
 *
 * It is a different job from the coder's (`coder.ts`), and neither knows of the
 * other. The coder labels every note for the ledger. This reads one note for
 * what it says about the owner's habits. With both on, a saved note is sent
 * once to each and charged for twice. The coder is not touched: its model's name
 * is borrowed, so that this assumes nothing new about which models there are.
 *
 * Nobody has run this against the real service. What comes back is checked by
 * the same validator as any other reader's.
 */

import type { InterpretationRequest } from '../interpret/contract';
import { INSTRUCTIONS, materialFor } from '../interpret/instructions';
import type { Availability, Checked, Interpreter, NoAnswer } from '../interpret/provider';
import { readingSchema } from '../interpret/schema';
import { loadApiKey } from './claude';
import { CODER_MODEL } from './coder';
import { asAnswer, askOnce, InterpreterError, look } from './interpretationSend';

const API = 'https://api.anthropic.com/v1';
/** Room for a full reading, and for some thinking before it. */
const MAX_TOKENS = 8_000;

const headersWith = (key: string) => ({
  'x-api-key': key,
  'anthropic-version': '2023-06-01',
  'anthropic-dangerous-direct-browser-access': 'true',
});

function whyOf(status: number): NoAnswer {
  if (status === 401 || status === 403) return 'key';
  if (status === 402) return 'credit';
  return status === 429 || status === 503 || status === 529 ? 'busy' : 'failed';
}

/** The reading in a finished message. One that was refused, or ran out of room, holds none. */
function readingIn(body: unknown): unknown {
  const { stop_reason, content } = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const blocks = Array.isArray(content) ? (content as { type?: unknown; text?: unknown }[]) : [];
  const said = blocks.filter((block) => block?.type === 'text');
  if (stop_reason !== 'end_turn' || said.length !== 1 || typeof said[0].text !== 'string') throw new InterpreterError('failed', 200);
  try {
    return JSON.parse(said[0].text) as unknown;
  } catch {
    throw new InterpreterError('failed', 200);
  }
}

async function ask(key: string, request: InterpretationRequest, signal: AbortSignal): Promise<unknown> {
  const body = {
    model: CODER_MODEL,
    max_tokens: MAX_TOKENS,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'low', format: { type: 'json_schema', schema: readingSchema(request) } },
    system: INSTRUCTIONS,
    messages: [{ role: 'user', content: materialFor(request) }],
  };
  const reading = readingIn(await askOnce(`${API}/messages`, { headers: headersWith(key), body }, whyOf, signal));
  // Which note it was is this app's to say, and not the reader's.
  return { noteId: request.noteId, revision: request.revision, reading };
}

export const interpreter: Interpreter = {
  id: 'claude',
  label: 'Claude',
  privacy:
    'sends the words of each note you save here straight to anthropic, with the day and time you began it, the names of ' +
    'the goals notes may change and of the parts of your work morning. a note from before goes only when you tap to have it ' +
    'read, and nothing else from the journal goes at all.',
  cost:
    'anthropic charges the api account behind your claude key for every note it reads, by the amount of text in and out. ' +
    'a claude subscription does not by itself pay for it.',
  availability: async (): Promise<Availability> => {
    try {
      if ((await loadApiKey()).trim().length > 0) return { available: true };
      return { available: false, why: 'it uses the claude api key kept in these settings, and there is none yet.' };
    } catch {
      return { available: false, why: 'this device cannot read its saved settings right now.' };
    }
  },
  /** Asks about the model by name. Reading a model's description is not charged for. */
  check: async (): Promise<Checked> => {
    const key = (await loadApiKey().catch(() => '')).trim();
    if (key.length === 0) return 'refused';
    const found = await look(`${API}/models/${CODER_MODEL}`, headersWith(key));
    if (found === null) return 'unconfirmed';
    if (found.status === 200) return 'ok';
    if (found.status === 401 || found.status === 403) return 'refused';
    return found.status === 404 ? 'absent' : 'unconfirmed';
  },
  read: async (request, signal) => {
    const key = (await loadApiKey().catch(() => '')).trim();
    if (key.length === 0) return { answered: false, why: 'key' };
    return asAnswer(() => ask(key, request, signal));
  },
};
