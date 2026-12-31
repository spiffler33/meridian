import { describe, expect, it } from 'vitest';

import { paperNeed } from './usePaperFit';
import { dayInitial, dayWords, sentenceCase } from './words';

describe('a local day', () => {
  it('is written the way it is spoken', () => {
    expect(dayWords('2027-01-12')).toBe('Tue 12 Jan');
    expect(dayWords('2026-12-31')).toBe('Thu 31 Dec');
    expect(dayInitial('2027-01-12')).toBe('T');
  });

  it('that is already words is left as it is', () => {
    for (const words of ['Monday', '18 January', 'end-of-term', '', 'a-b-c']) expect(dayWords(words)).toBe(words);
    expect(dayInitial('Monday')).toBe('');
  });
});

describe('a state inside a sentence', () => {
  it('can begin one', () => {
    expect(sentenceCase('enough for now')).toBe('Enough for now');
    expect(sentenceCase('')).toBe('');
  });
});

describe('the paper', () => {
  it('needs no more than it has when three rows are in view', () => {
    expect(paperNeed(252.75, 263.7, false)).toBe(0);
    expect(paperNeed(259.7, 263.7, false)).toBe(0);
  });

  it('needs exactly what the third row lacks, and a glimpse of a fourth when there is one', () => {
    expect(paperNeed(280, 263.7, false)).toBe(21);
    expect(paperNeed(280, 263.7, true)).toBe(39);
  });
});
