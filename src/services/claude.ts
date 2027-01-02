/**
 * The owner's Claude API key, for the coder and the note reader.
 *
 * It lives in the IndexedDB `meta` store: device-local, and the one store that
 * is never journalled, so it cannot reach the data repo.
 *
 * This file used to write a daily insight too, out of completion rates and a
 * tone of voice. Neither is worked out or asked for any more.
 */

import { deleteMeta, getMeta, setMeta } from '../lib/db';

export async function saveApiKey(key: string): Promise<void> {
  await setMeta('claudeApiKey', key.trim());
}

export async function loadApiKey(): Promise<string> {
  const stored = await getMeta<unknown>('claudeApiKey');
  return typeof stored === 'string' ? stored.trim() : '';
}

export async function clearApiKey(): Promise<void> {
  await deleteMeta('claudeApiKey');
}

/** No credential is cached between calls. */
export function clearApiKeyCache(): void { /* always fresh */ }
