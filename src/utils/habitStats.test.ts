import { describe, expect, it } from 'vitest';

import { tickedOfList } from './habitStats';

/**
 * A share is said only where there is something for it to be a share of. The
 * list is the one there is now, and the day may be from years ago.
 */
describe("a day's ticks beside the list", () => {
  it.each([
    [0, 3, '0/3'],
    [2, 3, '2/3'],
    [3, 3, '3/3'],
    // Habits put away since. Three of one is not true of anything.
    [3, 1, '3'],
    // No list at all.
    [3, 0, '3'],
    // And nothing ticked either: nothing to say, which is not a zero.
    [0, 0, null],
  ])('%i ticked, %i on the list: %s', (ticked, listed, said) => {
    expect(tickedOfList(ticked, listed)).toBe(said);
  });
});
