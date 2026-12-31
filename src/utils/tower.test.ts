/**
 * Tower's date words, in the owner's own day.
 *
 * The defect: `dueLabel` compared a local date with the UTC one, so in
 * Singapore something expected today read "tomorrow" every morning until 08:00.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { dueLabel } from './tower';

const ZONE = process.env.TZ;

function at(zone: string, iso: string): void {
  process.env.TZ = zone;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

afterEach(() => {
  vi.useRealTimers();
  if (ZONE === undefined) delete process.env.TZ;
  else process.env.TZ = ZONE;
});

describe('what Tower calls a date', () => {
  it('says today at seven in the morning in Singapore, when it is still yesterday in UTC', () => {
    at('Asia/Singapore', '2027-01-12T07:00:00+08:00');
    expect(dueLabel('2027-01-12')).toBe('today');
    expect(dueLabel('2027-01-13')).toBe('tomorrow');
    expect(dueLabel('2027-01-11')).not.toBe('today');
  });

  it('says today late in the evening west of Greenwich, when it is already tomorrow in UTC', () => {
    at('America/Los_Angeles', '2027-01-12T21:30:00-08:00');
    expect(dueLabel('2027-01-12')).toBe('today');
    expect(dueLabel('2027-01-13')).toBe('tomorrow');
  });

  it('names the weekday of the local day, on either side of Greenwich', () => {
    // 15 January 2027 is a Friday wherever it is read.
    at('America/Los_Angeles', '2027-01-12T09:00:00-08:00');
    expect(dueLabel('2027-01-15')).toBe('fri');
    at('Asia/Singapore', '2027-01-12T09:00:00+08:00');
    expect(dueLabel('2027-01-15')).toBe('fri');
    expect(dueLabel('2027-01-15', true)).toBe('fri 15 jan');
  });
});
