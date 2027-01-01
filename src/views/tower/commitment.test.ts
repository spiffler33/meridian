/** What was recorded about when something is due, read back. */

import { describe, expect, it } from 'vitest';

import { commitmentWords } from './commitment';

const SGT = 'Asia/Singapore';

describe('the words', () => {
  const say = (dueAt: string | null, estimateMin: number | null, zone = SGT) =>
    commitmentWords({ dueAt, estimateMin }, zone, '2027-01-12');

  it('read back a due time as a person would say it from here', () => {
    expect(say('2027-01-12T09:00:00.000Z', 20)).toBe('due 17:00 · 20 min');
    expect(say('2027-01-14T01:00:00.000Z', null)).toBe('due Thu 14 Jan, 09:00');
    expect(say('2028-01-14T01:00:00.000Z', null)).toBe('due Fri 14 Jan 2028, 09:00');
    expect(say(null, 20)).toBe('20 min');
    expect(say(null, null)).toBe('when?');
    expect(commitmentWords(undefined, SGT, '2027-01-12')).toBe('when?');
  });

  it('are in the zone they are asked for, not the machine’s', () => {
    expect(say('2027-01-12T14:00:00.000Z', null)).toBe('due 22:00');
    expect(say('2027-01-12T14:00:00.000Z', null, 'Pacific/Auckland')).toBe('due Wed 13 Jan, 03:00');
  });

  it('never say late', () => {
    expect(say('2027-01-11T09:00:00.000Z', 20)).toBe('due Mon 11 Jan, 17:00 · 20 min');
    expect(say('2027-01-12T01:00:00.000Z', null)).toBe('due 09:00');
  });
});
