/**
 * Which wording of a note something was read from.
 *
 * A token that is the same for the same words, on every device and on every
 * retry, and different the moment a word is. It is computed and never stored
 * beside the note, so there is nothing to keep in step: a fact carries the
 * token of the words it came from, and whether they still stand is one
 * comparison away.
 *
 * It says "different", never "older". There is no order between two of them.
 *
 * Plain arithmetic rather than `crypto.subtle`, which answers later and is not
 * there at all when the app is opened over plain http. Nobody is being kept
 * out by this. Sixty-four bits is ample for telling apart the wordings of one
 * note.
 *
 * Imports nothing, so anything that keeps facts from notes can use it.
 */

/** Names how the rest was worked out. Changing the arithmetic means changing this, and every fact's source then reads as reworded. */
const DERIVATION = 'r1-';

function hex(lane: number): string {
  return (lane >>> 0).toString(16).padStart(8, '0');
}

/**
 * The revision of a note with this text.
 *
 * Trimmed first, because that is how a note is stored: what the owner typed and
 * what the journal gives back are the same words.
 */
export function revisionOf(text: string): string {
  const words = text.trim();
  // Two lanes over the same units. Each step is reversible, so two texts that
  // differ in a single character can never meet again further along.
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let at = 0; at < words.length; at += 1) {
    const unit = words.charCodeAt(at);
    a = Math.imul(a ^ unit, 0x9e3779b1);
    b = Math.imul(b ^ unit, 0x5f356495);
  }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) ^ Math.imul(b ^ (b >>> 13), 0xc2b2ae35);
  b = Math.imul(b ^ (b >>> 16), 0x85ebca6b) ^ Math.imul(a ^ (a >>> 13), 0xc2b2ae35);
  return `${DERIVATION}${hex(b)}${hex(a)}`;
}
