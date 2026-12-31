/**
 * How much capture will hold, and for how long. In one place because the
 * recorder enforces them, the store counts against them, and Settings tells the
 * owner what they are — and those three must be saying the same thing.
 */

/** Three minutes. A longer thought is several notes, and this is what stops a forgotten recording. */
export const MAX_RECORDING_MS = 3 * 60_000;

/** Well above three minutes of speech at the rate asked for, for a browser that ignores the rate. */
export const MAX_RECORDING_BYTES = 6 * 1024 * 1024;

/**
 * How many recordings may wait at once. At the limit a new one is refused with
 * the reason; an old one is never dropped to make room.
 */
export const MAX_KEPT_RECORDINGS = 10;

/** Shorter than this is a control tapped twice, not something said. */
export const MIN_RECORDING_MS = 400;

/**
 * How often a recording hands over a piece to be stored. What a crash can cost
 * is the piece being made and, in some browsers, the one before it: measured in
 * Chromium, the first piece of an MP4 is its header and the sound follows in
 * the second. So this is short, and about two of these is the most to lose.
 */
export const PIECE_MS = 1_000;

/**
 * How long the microphone may go quiet under a recording before that is taken
 * for an interruption. A call keeps it; a headset connecting, or a phone
 * changing its mind about where sound goes, gives it back.
 */
export const MUTE_GRACE_MS = 1_000;

/**
 * How far behind the keyboard the device may be. Counted from the first thing
 * not yet written down and not from the last, or someone typing steadily would
 * have nothing written at all until they paused.
 */
export const WORDS_DELAY_MS = 300;
