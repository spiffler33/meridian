/**
 * Capture's own settings, kept on this device and nowhere else.
 *
 * One so far: which recogniser, if any, the owner has switched on. It is about
 * this device's browser and what that browser does with a voice, so it is not a
 * fact to sync — a phone and a laptop can sensibly differ.
 */

import { getMeta, setMeta } from '../lib/db';
import { none, PROVIDERS } from './transcription';
import type { TranscriptionProvider } from './transcription';

const TRANSCRIPTION = 'pulse:transcription';

/** The recogniser the owner switched on here. None until they have, and none for a value this build does not know. */
export async function chosenProvider(): Promise<TranscriptionProvider> {
  const id = await getMeta<unknown>(TRANSCRIPTION);
  return PROVIDERS.find((provider) => provider.id === id) ?? none;
}

export function chooseProvider(provider: TranscriptionProvider): Promise<void> {
  return setMeta(TRANSCRIPTION, provider.id);
}
