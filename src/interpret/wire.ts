/**
 * The interpreter's HTTP shape: what crosses between the app and a service that
 * reads notes for it. Both ends use this file, so they cannot drift apart.
 *
 *     POST <address>/v1/interpretations
 *     authorization: Bearer <the app's own key for that service>
 *     content-type: application/json
 *
 *     an `InterpretationRequest`, exactly (contract.ts)
 *
 *     200  { "noteId": …, "revision": …, "reading": … }
 *     4xx/5xx  { "error": "<one word from REFUSALS>" }
 *
 *     GET <the same>, with the same key
 *     200  { "ready": true }   it is there, switched on, and this is its key
 *
 * The second reads no note and costs nothing. It is what the check in Settings
 * asks.
 *
 * One request, one answer, nothing kept by the service and nothing to poll. The
 * key is the app's key to that service and to nothing else. Whatever the
 * service itself uses to get a note read stays on its side.
 *
 * The note's id and revision come back as they were sent, written by the
 * service and never by whatever read the note.
 */

import type { NoAnswer } from './provider';

export const INTERPRETATIONS_PATH = '/v1/interpretations';

/** Every word a service may refuse with, and its status. A closed list, so nothing it was sent can be in there. */
export const REFUSALS = {
  disabled: 503,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  unsupported_media_type: 415,
  too_large: 413,
  unreadable: 400,
  rate_limited: 429,
  /** The account the service reads notes with has nothing left to spend. */
  no_credit: 402,
  /** Whatever reads the notes did not answer, or answered with something that is not a reading. */
  no_reading: 502,
  unavailable: 503,
} as const;

export type WireRefusal = keyof typeof REFUSALS;

/** What a status means to the owner. The word in the body is for whoever runs the service. */
export function noAnswerFor(status: number): Exclude<NoAnswer, 'offline' | 'abandoned'> {
  if (status === REFUSALS.unauthorized || status === REFUSALS.forbidden) return 'key';
  if (status === REFUSALS.no_credit) return 'credit';
  if (status === REFUSALS.rate_limited || status === REFUSALS.unavailable) return 'busy';
  return 'failed';
}

/** Larger than any request can be: a note, two hundred goals by name, and the parts of a morning. */
export const MAX_REQUEST_BYTES = 131_072;
/** Larger than any reading can be. What arrives past it is not one. */
export const MAX_REPLY_CHARS = 131_072;
