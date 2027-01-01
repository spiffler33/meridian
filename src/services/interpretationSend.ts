/**
 * One request about one note, for whatever reader is switched on.
 *
 * Like `lib/openai.ts`, this is handed keys and keeps none. It asks once and
 * never a second time, gives up after a while, and a failure is a `kind` with
 * fixed words: nothing that was sent or that came back is ever in one. Nothing
 * here decides WHEN to ask; see `interpret/provider.ts`.
 */

import type { Answer, NoAnswer } from '../interpret/provider';
import { MAX_REPLY_CHARS } from '../interpret/wire';

/** The same patience the coder has with its own request, for the same reason. */
export const READ_TIMEOUT_MS = 30_000;
/** Somebody is standing at Settings waiting for a check. */
const CHECK_TIMEOUT_MS = 10_000;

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

/** What every request here has in common: no cookies, no cache and no following it anywhere else. */
const PRIVATELY: RequestInit = { credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' };

/**
 * Send one request and resolve with the JSON that came back, unchecked.
 * Rejects with an `InterpreterError` and nothing else.
 */
export async function askOnce(
  url: string,
  init: { headers: Record<string, string>; body: unknown },
  whyOf: (status: number) => NoAnswer,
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
    const response = await fetch(url, {
      ...PRIVATELY,
      method: 'POST',
      headers: { ...init.headers, 'content-type': 'application/json' },
      body: JSON.stringify(init.body),
      signal: control.signal,
    });
    if (!response.ok) throw new InterpreterError(whyOf(response.status), response.status);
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
export async function asAnswer(ask: () => Promise<unknown>): Promise<Answer> {
  // Known to be offline: nothing is sent, so nothing can be half-sent.
  if (navigator.onLine === false) return { answered: false, why: 'offline' };
  try {
    return { answered: true, reply: await ask() };
  } catch (error) {
    return { answered: false, why: error instanceof InterpreterError ? error.kind : 'failed' };
  }
}

/** A look that reads no note: the status that came back and its JSON, or null when nothing did. */
export async function look(url: string, headers: Record<string, string>): Promise<{ status: number; body: unknown } | null> {
  try {
    const response = await fetch(url, { ...PRIVATELY, method: 'GET', headers, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // A page, or nothing. The caller goes by there being no answer in it.
    }
    return { status: response.status, body };
  } catch {
    return null;
  }
}
