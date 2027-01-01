/**
 * The token that says which wording a fact came from.
 *
 * It is written into the journal beside every fact read from a note, so the
 * answers for a few fixed texts are pinned here. Changing the arithmetic would
 * make every one of those facts look as if its note had been reworded.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { revisionOf } from './revision';

describe('the revision of a note', () => {
  it.each([
    ['', 'r1-488bdcb81aee8d83'],
    ['the kettle is on', 'r1-e82422cad228960a'],
    ['Swam twice — “cold”, 11° · très froid 🛶', 'r1-de70168ec01ee285'],
  ])('of %j is what it has always been', (text, token) => {
    expect(revisionOf(text)).toBe(token);
  });

  it('is the same for the same words, as typed and as stored', () => {
    expect(revisionOf('  the kettle is on \n')).toBe(revisionOf('the kettle is on'));
    expect(revisionOf('the kettle is on')).toBe(revisionOf(JSON.parse(JSON.stringify('the kettle is on')) as string));
  });

  it('changes with any single character, anywhere in the note', () => {
    const words = 'I swam yesterday, walked today and might swim tomorrow';
    const seen = new Set([revisionOf(words)]);
    for (let at = 0; at < words.length; at += 1) {
      seen.add(revisionOf(`${words.slice(0, at)}#${words.slice(at + 1)}`));
      seen.add(revisionOf(words.slice(0, at) + words.slice(at + 1)));
      seen.add(revisionOf(`${words.slice(0, at)}#${words.slice(at)}`));
    }
    // One for the note itself, one for each replacement and each insertion, and
    // one for each removal — except that taking either of two equal neighbours
    // leaves the same words.
    const removals = new Set(Array.from(words, (_, at) => (words.slice(0, at) + words.slice(at + 1)).trim()));
    expect(seen.size).toBe(1 + words.length * 2 + removals.size);
  });

  it('tells swapped words and repeated words apart', () => {
    const texts = ['walked then swam', 'swam then walked', 'swam swam then walked', 'swamthen walked', 'Swam then walked'];
    expect(new Set(texts.map(revisionOf)).size).toBe(texts.length);
  });

  it('is short, and says how it was worked out', () => {
    const token = revisionOf('a'.repeat(8_000));
    expect(token.startsWith('r1-')).toBe(true);
    expect(token).toHaveLength(19);
  });
});
