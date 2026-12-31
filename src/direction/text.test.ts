/**
 * The shapes the scene prints: intervals, estimates, dates, and what is left of
 * a title that does not fit.
 *
 * Two of these can mislead quietly. An interval that disagrees with the clock
 * beside it by a minute reads as a bug in the clock; and a title cut inside a
 * character renders as a broken glyph on the largest type in the app.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import {
  capitalise,
  dayLabel,
  estimateLabel,
  graphemes,
  intervalLabel,
  intervalSpoken,
  joinFacts,
  joinWords,
  shorten,
} from './text';

const MINUTE = 60_000;

describe('intervals', () => {
  it.each([
    [-5 * MINUTE, 'now', 'now'],
    [-1, 'now', 'now'],
    [0, 'now', 'now'],
    [1, 'in 1m', 'in 1 minute'],
    [30_000, 'in 1m', 'in 1 minute'],
    [59_999, 'in 1m', 'in 1 minute'],
    [1 * MINUTE, 'in 1m', 'in 1 minute'],
    [1 * MINUTE + 1, 'in 2m', 'in 2 minutes'],
    [45 * MINUTE, 'in 45m', 'in 45 minutes'],
    [59 * MINUTE, 'in 59m', 'in 59 minutes'],
    [59 * MINUTE + 1, 'in 1h', 'in 1 hour'],
    [60 * MINUTE, 'in 1h', 'in 1 hour'],
    [61 * MINUTE, 'in 1h 1m', 'in 1 hour 1 minute'],
    [105 * MINUTE, 'in 1h 45m', 'in 1 hour 45 minutes'],
    [120 * MINUTE, 'in 2h', 'in 2 hours'],
  ])('%i ms ahead is "%s"', (ahead, label, spoken) => {
    expect(intervalLabel(0, ahead)).toBe(label);
    expect(intervalSpoken(0, ahead)).toBe(spoken);
  });

  it('agrees with the clock for the whole of a minute', () => {
    // At 14:15:00 and at 14:15:59 the screen says 14:15, and 16:00 is 1h 45m from both.
    expect(intervalLabel(0, 105 * MINUTE)).toBe('in 1h 45m');
    expect(intervalLabel(59_000, 105 * MINUTE)).toBe('in 1h 45m');
    expect(intervalLabel(60_000, 105 * MINUTE)).toBe('in 1h 44m');
  });
});

describe('dates and estimates', () => {
  it('writes the weekday, a comma, the day and the month', () => {
    expect(dayLabel('2027-01-12')).toBe('Tuesday, 12 January');
    expect(dayLabel('2027-01-01')).toBe('Friday, 1 January');
  });

  it('keeps an estimate as it was recorded until minutes stop reading as a length', () => {
    expect(estimateLabel(20)).toBe('20 min');
    expect(estimateLabel(90)).toBe('90 min');
    expect(estimateLabel(120)).toBe('2h');
    expect(estimateLabel(150)).toBe('2h 30m');
  });
});

describe('joining', () => {
  it('leaves out what is not known, and is nothing when nothing is', () => {
    expect(joinFacts(['20 min', undefined, 'Due by 17:00'])).toBe('20 min · Due by 17:00');
    expect(joinFacts([undefined, ''])).toBeUndefined();
  });

  it('reads as a list', () => {
    expect(joinWords(['a'])).toBe('a');
    expect(joinWords(['a', 'b', 'c'])).toBe('a, b and c');
  });

  it('capitalises the first character and nothing else', () => {
    expect(capitalise('in 1h 45m')).toBe('In 1h 45m');
    expect(capitalise('')).toBe('');
  });
});

describe('shorten', () => {
  it('leaves what fits alone', () => {
    expect(shorten('Team call', 9)).toBe('Team call');
    expect(shorten('  Gym  ', 9)).toBe('Gym');
  });

  it('cuts at a gap between words and stays within the limit', () => {
    const cut = shorten('Greenhouse committee annual meeting', 24);
    expect(cut).toBe('Greenhouse committee…');
    expect(graphemes(cut).length).toBeLessThanOrEqual(24);
  });

  it('keeps a word whole when it ends exactly where the room does', () => {
    expect(shorten('Seed swap table', 10)).toBe('Seed swap…');
  });

  it('cuts inside one long word rather than showing almost none of it', () => {
    expect(shorten('Lighthousekeeping rota', 12)).toBe('Lighthousek…');
  });

  it('still cuts by whole characters on an engine without a segmenter', () => {
    const { Segmenter } = Intl;
    try {
      Object.assign(Intl, { Segmenter: undefined });
      expect(shorten('Team call with the harbour', 12)).toBe('Team call…');
      expect(shorten('🌲🌲🌲🌲', 3)).toBe('🌲🌲…');
    } finally {
      Object.assign(Intl, { Segmenter });
    }
  });

  it('never cuts through a character made of several code points', () => {
    const family = '👨‍👩‍👧‍👦';
    expect(shorten(`${family}${family}${family}`, 2)).toBe(`${family}…`);
    expect(graphemes('e\u0301')).toHaveLength(1);
  });
});
