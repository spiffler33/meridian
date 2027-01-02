/** Extract ledger fields and habit evidence from one saved note, with no extra API request. */
import type { InterpretationRequest } from '../interpret/contract';
import { fits } from '../interpret/fits';
import { INSTRUCTIONS } from '../interpret/instructions';
import { readingSchema } from '../interpret/schema';
import type { JsonSchema } from '../interpret/schema';
import { InterpreterError } from './interpretationSend';
import { toCoding } from './coder';

const object = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const text = { type: ['string','null'] };
const number = { type: ['number','null'] };
const source = { type: 'string', enum: ['stated','estimated'] };
const ledger = object({
  signal: { type: 'string', enum: ['block','event','state','plan','task','claim','note'] },
  domain: text, activity: text, people: { type: 'array', items: { type: 'string' } },
  span: object({ start: text, end: text, approx: { type: 'boolean' } }),
  nutrition: { anyOf: [object({ kcal: number, kcalSource: source, proteinG: number, proteinSource: source }), {type:'null'}] },
  corrections: { type: 'array', items: object({ date: {type:'string'}, kcal: number, proteinG: number }) },
});

export const combinedInstructions = INSTRUCTIONS + `
- Also classify the note itself in ledger. Use a concise activity and domain, or null if unknown. List only people explicitly named. Use plan for future activities. For a time block give ISO instants with offset only when known, else null. No inferred commitments.
- Nutrition is null unless the speaker actually ate or drank something. For an item use stated kcal or grams of protein if given. Estimate only from sufficient portion information and label estimates, otherwise give null. Never count someone else's meal or a plan. Corrections are only explicitly stated daily totals with local YYYY-MM-DD dates. Do not count a day's total as a meal.
- Keep estimates out of habit observations. Keep the ledger independent of what counts as a completed habit.`;

export function combinedSchema(request: InterpretationRequest): JsonSchema {
  const reading = readingSchema(request);
  return object({ ...(reading.properties as Record<string, JsonSchema>), ledger });
}

export function unpack(request: InterpretationRequest, value: unknown) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InterpreterError('failed', 200);
  const { ledger: summary, ...reading } = value as Record<string,unknown>;
  if (!fits(readingSchema(request), reading)) throw new InterpreterError('failed', 200);
  const reply = {noteId: request.noteId, revision: request.revision, reading};
  if (summary === undefined) return reply;
  if (!fits(ledger, summary)) throw new InterpreterError('failed', 200);
  return { ...reply, ledger: summary };
}

/** Only the constrained fields above may reach the ledger. Never accept effects or links here. */
export function ledgerCoding(reply: unknown, at: string) {
  const summary = (reply as { ledger?: unknown } | null)?.ledger;
  return fits(ledger, summary) ? toCoding(summary, at) : null;
}
