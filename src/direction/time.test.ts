/**
 * Local days, where they are not 24 hours long.
 *
 * Every rule in this module stands on "today", "seven days ago" and "until
 * midnight", and all three are wrong by an hour twice a year if any of them is
 * a subtraction. The cases that matter are the days a clock changes on, the
 * zones that change it at midnight itself — where the day has no 00:00 — and
 * the boundary between one year and the next.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { sgt, SINGAPORE } from './fixtures';
import {
  addDays,
  clockLabel,
  daysBetween,
  endOfThroughDay,
  instantAtMinute,
  isoWeekday,
  localDay,
  minuteOfDay,
  nextMidnightMs,
  startOfDayMs,
  usableZone,
  windowCovers,
  windowMinutesPerWeek,
} from './time';

const LONDON = 'Europe/London';
const NEW_YORK = 'America/New_York';
const HOUR = 3_600_000;

describe('days', () => {
  it('reads one instant as the day it is in each zone', () => {
    const midnight = sgt('2027-01-01 00:00');
    expect(localDay(midnight, SINGAPORE)).toBe('2027-01-01');
    expect(localDay(midnight - 1, SINGAPORE)).toBe('2026-12-31');
    expect(localDay(midnight, LONDON)).toBe('2026-12-31');
  });

  it('counts by the calendar, across months, years and a leap day', () => {
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-13', 1)).toBe('2027-03-14');
    expect(daysBetween('2026-12-31', '2027-01-04')).toBe(4);
    expect(daysBetween('2027-01-04', '2026-12-31')).toBe(-4);
  });

  it('numbers weekdays from Monday', () => {
    expect(isoWeekday('2027-01-04')).toBe(1);
    expect(isoWeekday('2027-01-01')).toBe(5);
    expect(isoWeekday('2027-01-03')).toBe(7);
  });

  it('gives a day its real length when the clock changes inside it', () => {
    const length = (day: string) => startOfDayMs(addDays(day, 1), NEW_YORK) - startOfDayMs(day, NEW_YORK);
    expect(length('2027-03-13')).toBe(24 * HOUR);
    expect(length('2027-03-14')).toBe(23 * HOUR);
    expect(length('2027-11-07')).toBe(25 * HOUR);
  });

  it('opens a day that has no midnight when its clock jumps', () => {
    // São Paulo went from 23:59 on the 3rd straight to 01:00 on the 4th.
    const zone = 'America/Sao_Paulo';
    const opening = startOfDayMs('2018-11-04', zone);
    expect(localDay(opening, zone)).toBe('2018-11-04');
    expect(localDay(opening - 1, zone)).toBe('2018-11-03');
    expect(clockLabel(opening, zone)).toBe('01:00');
  });

  it('ends "through Monday" at the first instant of Tuesday, in the zone it was chosen in', () => {
    const end = endOfThroughDay('2027-01-04', SINGAPORE);
    expect(end).toBe(sgt('2027-01-05 00:00'));
    expect(localDay(end - 1, SINGAPORE)).toBe('2027-01-04');
    expect(endOfThroughDay('2027-03-14', NEW_YORK) - startOfDayMs('2027-03-14', NEW_YORK)).toBe(23 * HOUR);
  });

  it('finds the next midnight from anywhere in the day', () => {
    expect(nextMidnightMs(sgt('2026-12-31 23:59'), SINGAPORE)).toBe(sgt('2027-01-01 00:00'));
    expect(nextMidnightMs(sgt('2027-01-01 00:00'), SINGAPORE)).toBe(sgt('2027-01-02 00:00'));
  });

  it('falls back to UTC for a zone that is not one, rather than throwing on the way to first paint', () => {
    expect(usableZone('Nowhere/Lakeside')).toBe('UTC');
    expect(usableZone(SINGAPORE)).toBe(SINGAPORE);
    expect(endOfThroughDay('2027-01-04', 'Nowhere/Lakeside')).toBe(Date.parse('2027-01-05T00:00:00Z'));
  });
});

describe('times of day', () => {
  it('reads the wall clock', () => {
    expect(minuteOfDay(sgt('2027-01-12 14:15'), SINGAPORE)).toBe(855);
    expect(minuteOfDay(sgt('2027-01-12 00:00'), SINGAPORE)).toBe(0);
    expect(clockLabel(sgt('2027-01-12 00:05'), SINGAPORE)).toBe('00:05');
  });

  it('finds the instant of a wall time on either side of a clock change', () => {
    expect(clockLabel(instantAtMinute('2027-03-14', 8 * 60, NEW_YORK), NEW_YORK)).toBe('08:00');
    expect(clockLabel(instantAtMinute('2027-11-07', 8 * 60, NEW_YORK), NEW_YORK)).toBe('08:00');
    expect(instantAtMinute('2027-01-12', 1440, SINGAPORE)).toBe(sgt('2027-01-13 00:00'));
  });

  it('answers a time the clock jumped over with the moment it jumped', () => {
    expect(clockLabel(instantAtMinute('2027-03-14', 2 * 60 + 30, NEW_YORK), NEW_YORK)).toBe('03:00');
  });

  it('answers a time that happens twice with the first', () => {
    const first = instantAtMinute('2027-11-07', 90, NEW_YORK);
    expect(first - startOfDayMs('2027-11-07', NEW_YORK)).toBe(90 * 60_000);
  });
});

describe('windows', () => {
  const morning = { startMin: 480, endMin: 840, days: [1, 2, 3, 4, 5] };

  it('includes its start and excludes its end', () => {
    expect(windowCovers(morning, 2, 479)).toBe(false);
    expect(windowCovers(morning, 2, 480)).toBe(true);
    expect(windowCovers(morning, 2, 839)).toBe(true);
    expect(windowCovers(morning, 2, 840)).toBe(false);
  });

  it('applies on its days only, and on every day when it names none', () => {
    expect(windowCovers(morning, 6, 600)).toBe(false);
    expect(windowCovers({ startMin: 480, endMin: 840 }, 6, 600)).toBe(true);
    expect(windowCovers({ startMin: 480, endMin: 840, days: [] }, 6, 600)).toBe(true);
    expect(windowCovers(undefined, 6, 600)).toBe(true);
  });

  it('covers nothing when its end is not after its start', () => {
    expect(windowCovers({ startMin: 1320, endMin: 120 }, 2, 1380)).toBe(false);
    expect(windowCovers({ startMin: 600, endMin: 600 }, 2, 600)).toBe(false);
  });

  it('measures how narrow it is by the week', () => {
    expect(windowMinutesPerWeek(undefined)).toBe(7 * 1440);
    expect(windowMinutesPerWeek(morning)).toBe(5 * 360);
    expect(windowMinutesPerWeek({ startMin: 1320, endMin: 120 })).toBe(0);
  });
});
