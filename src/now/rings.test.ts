/**
 * Which rings may be seen: one for what the owner has just done, when the lake
 * can be seen, and none for anything else.
 */

import { describe, expect, it } from 'vitest';

import { confirmed, coveredNow, played, stillWater, takenBack } from './rings';
import type { Water } from './rings';

const seen = ({ rings }: Water) => rings.filter(ring => !ring.waiting).map(ring => ring.area);

describe('on open water', () => {
  it('a ring goes out at once, one for each thing', () => {
    let water = confirmed(stillWater(false), 'health', 'walk');
    water = confirmed(water, 'health', 'swim');
    expect(seen(water)).toEqual(['health', 'health']);
    expect(new Set(water.rings.map(ring => ring.id)).size).toBe(2);
  });

  it('it goes once, and is gone', () => {
    const water = confirmed(stillWater(false), 'family', 'supper');
    const [ring] = water.rings;
    expect(played(water, ring.id).rings).toEqual([]);
  });

  it('taking something back calls nothing off and makes nothing', () => {
    const water = confirmed(stillWater(false), 'health', 'walk');
    expect(takenBack(water, 'health', 'walk')).toBe(water);
    expect(takenBack(stillWater(false), 'health', 'walk').rings).toEqual([]);
  });
});

describe('under a sheet', () => {
  it('it waits, and several in one area are one', () => {
    let water = confirmed(stillWater(true), 'health', 'walk');
    water = confirmed(water, 'health', 'swim');
    water = confirmed(water, 'work', 'replies');
    expect(seen(water)).toEqual([]);

    water = coveredNow(water, false);
    expect(seen(water)).toEqual(['health', 'work']);
  });

  it('the same thing confirmed, taken back and confirmed again is still one', () => {
    let water = confirmed(stillWater(true), 'health', 'walk');
    water = takenBack(water, 'health', 'walk');
    water = confirmed(water, 'health', 'walk');
    water = confirmed(water, 'health', 'walk');
    expect(seen(coveredNow(water, false))).toEqual(['health']);
  });

  it('one taken back before it was seen does not go out, and takes no other with it', () => {
    const one = confirmed(stillWater(true), 'health', 'walk');
    expect(coveredNow(takenBack(one, 'health', 'walk'), false).rings).toEqual([]);

    const two = confirmed(one, 'health', 'swim');
    expect(seen(coveredNow(takenBack(two, 'health', 'walk'), false))).toEqual(['health']);
    expect(seen(coveredNow(takenBack(two, 'health', 'something from this morning'), false))).toEqual(['health']);
  });

  it('a sheet coming over one that is playing leaves it to finish and does not play it again', () => {
    let water = confirmed(stillWater(false), 'build', 'shed');
    const [ring] = water.rings;
    water = coveredNow(water, true);
    expect(seen(water)).toEqual(['build']);
    water = played(water, ring.id);
    expect(coveredNow(water, false).rings).toEqual([]);
  });
});
