/** One direct Responses request with the same device key that transcribes recordings. */
import type { Interpreter, NoAnswer } from '../interpret/provider';
import { loadVoiceKey } from '../pulse/voiceKey';
import { pulseSetup } from '../pulse/provider';
import { materialFor } from '../interpret/instructions';
import { asAnswer, askOnce, InterpreterError, look } from './interpretationSend';
import { combinedInstructions, combinedSchema, unpack } from './pulseAnalysis';

export const PULSE_MODEL = 'gpt-5.4-mini';
const base = 'https://api.openai.com/v1';
const headers = (key: string) => ({ Authorization: 'Bearer ' + key });

function reason(status: number): NoAnswer {
  if (status === 401 || status === 403) return 'key';
  if (status === 402) return 'credit';
  return status === 429 || status === 503 ? 'busy' : 'failed';
}

function readingOf(value: unknown): unknown {
  const body = value as { status?: unknown; output?: { type?: unknown; content?: {type?: unknown; text?: unknown}[] }[] };
  if (body?.status !== 'completed' || !Array.isArray(body.output)) throw new InterpreterError('failed', 200);
  const parts = body.output.flatMap(item => item?.type === 'message' && Array.isArray(item.content) ? item.content : []);
  const [part] = parts;
  if (parts.length !== 1 || part?.type !== 'output_text' || typeof part.text !== 'string') throw new InterpreterError('failed', 200);
  try { return JSON.parse(part.text); } catch { throw new InterpreterError('failed', 200); }
}

export const openai: Interpreter = {
  id: 'openai',
  label: 'OpenAI',
  privacy: 'OpenAI transcribes your recordings and reads the words you save.',
  cost: 'API usage applies.',
  availability: async () => (await loadVoiceKey()) ? { available: true } : { available: false, why: 'Add your OpenAI key.' },
  check: async () => {
    const key = await loadVoiceKey();
    if (!key) return 'absent';
    const result = await look(base + '/models/' + PULSE_MODEL, headers(key));
    if (result?.status === 200) return 'ok';
    if (result?.status === 401 || result?.status === 403) return 'refused';
    return result?.status === 404 ? 'absent' : 'unconfirmed';
  },
  read: async (request, signal) => asAnswer(async () => {
    const key = await loadVoiceKey();
    if (!key || (await pulseSetup()).active !== 'openai') throw new InterpreterError('key', 0);
    const schema = combinedSchema(request);
    const body = {
      model: PULSE_MODEL,
      store: false,
      instructions: combinedInstructions,
      input: materialFor(request),
      reasoning: { effort: 'low' },
      max_output_tokens: 8000,
      text: { format: { type: 'json_schema', name: 'pulse', strict: true, schema } },
    };
    const response = await askOnce(base + '/responses', { headers: headers(key), body }, reason, signal);
    return unpack(request, readingOf(response));
  }),
};
