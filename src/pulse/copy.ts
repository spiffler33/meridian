/**
 * What the sheet says, in one place, so it can be read in one sitting.
 *
 * Each line states what happened and what can be done about it. None of them
 * apologises, congratulates, or claims a state the app has not reached: a
 * recording is called a recording and never a note, and nothing is "saved"
 * until the write has resolved.
 */

import { isBlank, showsRecorder, UNHEARD_NOTICE } from './machine';
import type { CaptureState, Notice } from './machine';
import type { Unheard } from './transcription';

export const NOTICE_TEXT: Readonly<Record<Notice, string>> = {
  // The microphone did not start.
  insecure: 'The microphone only works on a secure address. Type it here.',
  unsupported: 'This browser cannot record. Type it here.',
  blocked: 'The microphone is blocked for Meridian in this browser’s settings. Type it here.',
  dismissed: 'The microphone was not allowed this time. Type it here, or try it again.',
  'not-allowed': 'The microphone was not allowed. Type it here, or try it again.',
  'no-device': 'No microphone was found. Type it here.',
  busy: 'The microphone is in use elsewhere. Type it here, or try it again.',
  'mic-failed': 'The microphone could not be started. Type it here, or try it again.',
  full: 'This device is holding as many recordings as it keeps. Type one out or discard one before recording again.',
  'no-store': 'This device cannot store a recording right now. Type it here.',

  // It stopped, and not because the owner asked.
  incomplete: 'The ending may be missing. Play the recording before using it.',
  interrupted: 'The recording was interrupted. What was said up to then is kept on this device.',
  hidden: 'The recording stopped when Meridian left the screen. What was said up to then is kept on this device.',
  'too-long': 'Recordings stop at three minutes. This one is kept on this device.',
  'too-big': 'The recording reached the largest size this device keeps. What was said up to then is kept.',
  'recorder-failed': 'The recorder stopped by itself. What was said up to then is kept on this device.',

  empty: 'Nothing was recorded, so nothing was kept.',
  'not-kept': 'This device could not store the whole recording. Play it and type it here now: what is not stored is gone when this closes.',
  'no-words': 'OpenAI returned no words. Play the recording to check the sound.',
  'part-heard': 'The recogniser stopped before you did, so the end may be missing.',

  // The recording was to be sent for its words, and they did not come back.
  'words-offline': 'There is no connection, so the recording was not sent. It is kept here: turn it into words when you are online, or type it.',
  'words-key': 'The API key was refused. Check it in Settings. The recording is still here to type out.',
  'words-credit': 'The account behind the API key has no credit left. The recording is still here to type out.',
  'words-busy': 'The service is turning requests away for the moment. The recording is still here: try again shortly, or type it.',
  'words-model': 'This key cannot access OpenAI transcription. Check the key in Settings → Pulse.',
  'words-timeout': 'OpenAI took too long. Your recording is here. Try again when you’re ready.',
  'words-failed': 'The words did not come back. The recording is still here: try again, or type it.',
  restored: 'Not saved last time. It is still here.',
  'not-saved': 'Not saved. The words are still here. Try again.',
};

/**
 * The line for a recording that was sent and came back without words. Null for
 * the one case with nothing to say: the owner threw it away while it was out.
 */
export function noticeForUnheard(why: Unheard): Notice | null {
  return UNHEARD_NOTICE[why];
}

/** Notices that send the owner to the kept recordings rather than to the field. */
export function leadsToKept(notice: Notice | null): boolean {
  return notice === 'full';
}

export function titleFor(state: CaptureState): string {
  if (showsRecorder(state)) return state.phase === 'asking' ? 'Opening the microphone' : 'Recording';
  if (state.phase === 'saved') return 'Saved';
  return state.clip === null ? 'A quick note' : 'Recorded';
}

/** What a recording amounts to so far. The one place the difference between sound and words is spelled out. */
function wordsLine(state: CaptureState): string | null {
  if (state.heardBy !== null) return `Transcribed by ${state.heardBy}. Tap the text to edit.`;
  if (state.expecting) return 'Transcribing with OpenAI…';
  return isBlank(state.text) ? 'There is no transcript. Type it to make it a note.' : null;
}

/** The lines under the title: what has happened, then what it means for the note. */
export function linesFor(state: CaptureState): string[] {
  if (showsRecorder(state)) {
    return [
      state.phase === 'asking'
        ? 'Allow it if this browser asks, or type instead.'
        : 'It stops by itself at three minutes.',
    ];
  }
  const lines: string[] = [];
  if (state.notice !== null) lines.push(NOTICE_TEXT[state.notice]);
  if (state.clip !== null && state.notice === null && !state.expecting && !state.heardBy) lines.push('Kept on this device.');
  if (state.clip !== null || state.heardBy !== null) {
    const words = wordsLine(state);
    if (words !== null) lines.push(words);
  }
  return lines;
}
