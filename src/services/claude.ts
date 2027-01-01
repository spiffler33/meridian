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

// Local cache to avoid repeated reads
let cachedApiKey: string | null = null;

export async function saveApiKey(key: string): Promise<void> {
  await setMeta('claudeApiKey', key);
  cachedApiKey = key.length > 0 ? key : null;
}

export async function loadApiKey(): Promise<string> {
  if (cachedApiKey !== null) return cachedApiKey;

  const stored = await getMeta<string>('claudeApiKey', '');
  // Only a real key is cached. Caching the empty string turned "no key yet"
  // into a permanent answer: one saved in another tab would never be read.
  if (stored.length > 0) cachedApiKey = stored;
  return stored;
}

export async function clearApiKey(): Promise<void> {
  await deleteMeta('claudeApiKey');
  cachedApiKey = null;
}

// Drop the cached key so the next read goes back to the store
export function clearApiKeyCache(): void {
  cachedApiKey = null;
}
