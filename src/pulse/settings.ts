import { pulseSetup } from './provider';
import { none, openaiSpeech } from './transcription';
import type { TranscriptionProvider } from './transcription';

/** A saved browser recogniser flag cannot override the single Pulse setting. */
export async function chosenProvider(): Promise<TranscriptionProvider> {
  return (await pulseSetup()).active === 'openai' ? openaiSpeech : none;
}
