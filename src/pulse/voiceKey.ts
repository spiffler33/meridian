/**
 * The key for the service that turns recordings into words.
 *
 * It lives in the `meta` store on this device and nowhere else, beside the
 * Claude key and for the same reason: `meta` is the one store that is never
 * journalled, so a key in it cannot reach the data repository, a backup or
 * another device. Nothing here logs it, and nothing reads it but the one module
 * that sends it as a request's credential.
 */

import { deleteMeta, getMeta, setMeta } from '../lib/db';

const KEY = 'openaiApiKey';

/** The saved key, or an empty string when there is none. Read at use, never cached: another tab may have changed it. */
export async function loadVoiceKey(): Promise<string> {
  const stored = await getMeta<unknown>(KEY);
  return typeof stored === 'string' ? stored.trim() : '';
}

export function saveVoiceKey(key: string): Promise<void> {
  return setMeta(KEY, key.trim());
}

export function clearVoiceKey(): Promise<void> {
  return deleteMeta(KEY);
}
