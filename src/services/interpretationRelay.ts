/**
 * A service of the owner's own that reads notes: the app's half of it.
 *
 * Like `lib/openai.ts`, this takes the address and the key as parameters and
 * keeps nothing. A failure is a `kind` with fixed words, and nothing that came
 * back is ever in one. Nothing here decides WHEN to ask; see
 * `interpret/provider.ts` for who may and how often.
 */

import { INTERPRETATIONS_PATH, MAX_REPLY_CHARS, noAnswerFor } from '../interpret/wire';
import type { InterpretationRequest } from '../interpret/contract';
import type { Answer, NoAnswer } from '../interpret/provider';

/** The same patience the coder has with its own request, for the same reason. */
export const READ_TIMEOUT_MS = 30_000;

const MESSAGES: Readonly<Record<NoAnswer, string>> = {
  offline: 'the service could not be reached',
  key: 'the key was refused',
  credit: 'the account has no credit',
  busy: 'the service asked to slow down',
  failed: 'the service did not answer with a reading',
  abandoned: 'the request was given up',
};

export class InterpreterError extends Error {
  readonly kind: NoAnswer;
  /** The status the service sent, or 0 when it sent none. Branch on `kind`, never on this. */
  readonly status: number;

  constructor(kind: NoAnswer, status: number) {
    super(MESSAGES[kind]);
    this.name = 'InterpreterError';
    this.kind = kind;
    this.status = status;
  }
}

/**
 * Send one request and resolve with the reply as it arrived. Makes one request
 * and never a second. Rejects with an `InterpreterError` and nothing else.
 */
export async function askRelay(
  address: string,
  key: string,
  request: InterpretationRequest,
  signal?: AbortSignal
): Promise<unknown> {
  if (signal?.aborted) throw new InterpreterError('abandoned', 0);
  const control = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    control.abort();
  }, READ_TIMEOUT_MS);
  const giveUp = () => control.abort();
  signal?.addEventListener('abort', giveUp, { once: true });
  try {
    const response = await fetch(`${address}${INTERPRETATIONS_PATH}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(request),
      // No cookies, no cache and no following it anywhere else: the key and
      // the words go to the one address they were meant for.
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: control.signal,
    });
    if (!response.ok) throw new InterpreterError(noAnswerFor(response.status), response.status);
    // Inside the limit as well: headers can come at once and the rest never.
    const body = await response.text();
    if (body.length > MAX_REPLY_CHARS) throw new InterpreterError('failed', response.status);
    try {
      return JSON.parse(body) as unknown;
    } catch {
      throw new InterpreterError('failed', response.status);
    }
  } catch (error) {
    if (error instanceof InterpreterError) throw error;
    // What was thrown is not looked at: a failed request can describe itself
    // with the address it was sent to.
    if (timedOut) throw new InterpreterError('failed', 0);
    throw new InterpreterError(signal?.aborted ? 'abandoned' : 'offline', 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', giveUp);
  }
}

/** The same, as a provider answers: never a rejection, and the reason when there is no reply. */
export async function answerFrom(
  address: string,
  key: string,
  request: InterpretationRequest,
  signal: AbortSignal
): Promise<Answer> {
  // Known to be offline: nothing is sent, so nothing can be half-sent.
  if (navigator.onLine === false) return { answered: false, why: 'offline' };
  try {
    return { answered: true, reply: await askRelay(address, key, request, signal) };
  } catch (error) {
    return { answered: false, why: error instanceof InterpreterError ? error.kind : 'failed' };
  }
}
