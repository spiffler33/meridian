/**
 * A service of the owner's own that reads notes: the app's half of it. The
 * other half is `worker/interpret.ts`. The address and the key are parameters,
 * and nothing is kept here.
 */

import type { InterpretationRequest } from '../interpret/contract';
import type { Answer, Checked } from '../interpret/provider';
import { INTERPRETATIONS_PATH, noAnswerFor, REFUSALS } from '../interpret/wire';
import { asAnswer, askOnce, look } from './interpretationSend';

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

/** Send one note to be read. One request, and never a rejection. */
export function answerFrom(address: string, key: string, request: InterpretationRequest, signal: AbortSignal): Promise<Answer> {
  return asAnswer(() => askOnce(`${address}${INTERPRETATIONS_PATH}`, { headers: bearer(key), body: request }, noAnswerFor, signal));
}

/**
 * Whether the service is there and this is its key. It is asked without a note
 * and passes nothing on, so nothing is charged for. Only its own words count as
 * yes: where no service has been put in front of it, the address is the app's
 * own site, and that answers anything.
 */
export async function checkRelay(address: string, key: string): Promise<Checked> {
  const found = await look(`${address}${INTERPRETATIONS_PATH}`, bearer(key));
  if (found === null) return 'unconfirmed';
  const { status, body } = found;
  const said = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (status === 200 && said.ready === true) return 'ok';
  if (said.error === 'unauthorized' && status === REFUSALS.unauthorized) return 'refused';
  if (said.error === 'disabled') return 'closed';
  return status >= 500 || status === REFUSALS.rate_limited ? 'unconfirmed' : 'absent';
}
