/**
 * Every address the app has ever given out, and where it lands now.
 *
 * The table is the promise. A link somebody kept — on a home screen, in a note,
 * in a message to themselves — has to open what it named, on the day it named,
 * and a citation has to open the one item it cites. So each address is asked
 * in the spelling it was written in at the time, and the ones that were never
 * addresses at all are asked too.
 */

import { describe, expect, it } from 'vitest';

import { HOME, READ_SURFACES, parseAddress, readAddress, viewAddress } from './routes';

describe('where an address lands', () => {
  it.each([
    // Nothing in it is the lake.
    ['', { view: 'now', date: null, year: null }],
    ['#', { view: 'now', date: null, year: null }],
    ['#view=now', { view: 'now', date: null, year: null }],
    ['#view=direction', { view: 'direction', date: null, year: null }],
    ['#view=settings', { view: 'settings', date: null, year: null }],
    ['#view=pulse', { view: 'pulse', date: null, year: null }],
    // The long form, which is what the address bar was left showing.
    ['#view=pulse&date=2027-01-12&year=2027', { view: 'pulse', date: '2027-01-12', year: 2027 }],
    ['#view=records', { view: 'records', date: null, year: null }],
    // The checklist without a day is a record of itself.
    ['#view=habits', { view: 'records', date: null, year: null }],
    ['#view=year&date=2027-01-12&year=2026', { view: 'year', date: '2027-01-12', year: 2026 }],
    ['#view=year&year=2026', { view: 'year', date: null, year: 2026 }],
    // A day says which year it is in.
    ['#view=year&date=2026-03-04', { view: 'year', date: '2026-03-04', year: 2026 }],
  ])('%s', (address, lands) => {
    expect(parseAddress(address)).toEqual({ ...lands, read: null, opens: null });
  });

  // A day was a page of its own in two builds, under two names. It is a sheet
  // over its year now, and the address says which day's to open.
  it.each(['#view=today&date=2026-01-10&year=2026', '#view=habits&date=2026-01-10&year=2026', '#view=habits&date=2026-01-10', '#view=habits&date=2026-01-10&year=2025'])(
    '%s is that day, over its own year',
    address => {
      expect(parseAddress(address)).toEqual({ view: 'year', date: '2026-01-10', year: 2026, read: null, opens: { day: '2026-01-10' } });
    }
  );

  it.each(['#view=tower', '#view=tower&date=2026-03-04&year=2025'])('%s is the commitments, over the lake as it is today', address => {
    expect(parseAddress(address)).toEqual({ view: 'now', date: null, year: null, read: null, opens: 'commitments' });
  });

  it('a week from when the week was a page is its year, on its day', () => {
    // `year` there was the Year page's, left over from the last visit to it.
    expect(parseAddress('#view=week&date=2026-03-04&year=2025')).toEqual({
      view: 'year',
      date: '2026-03-04',
      year: 2026,
      read: null,
      opens: null,
    });
  });

  it.each(['#view=attic', '#view=', '#view', '#readings', '#/readings', '#view=constructor', '#view=Tower', '#%'])(
    '%s was never an address, and is the lake',
    address => {
      expect(parseAddress(address).view).toBe(HOME);
    }
  );
});

describe('a day in an address', () => {
  // It becomes the key a record is written under, so a day that is not one is
  // left out rather than passed along.
  it.each(['yesterday', '2026-02-30', '2026-1-5', '2026-13-01', '', '2026-01-05T00:00', '0026-01-05'])(
    'that is not a day is not there: %s',
    day => {
      expect(parseAddress(`#view=habits&date=${encodeURIComponent(day)}`)).toMatchObject({ view: 'records', date: null, opens: null });
    }
  );

  it('keeps the last of February in the year that has one', () => {
    expect(parseAddress('#view=habits&date=2028-02-29').opens).toEqual({ day: '2028-02-29' });
  });

  it.each(['next', '26', '2026.5', '-2026', '99999', 'NaN', 'Infinity'])('nor is a year that is not one: %s', year => {
    expect(parseAddress(`#view=year&year=${year}`).year).toBeNull();
  });
});

describe('a Read address', () => {
  it('opens exactly the item it names, on every surface', () => {
    for (const surface of READ_SURFACES) {
      expect(parseAddress(`#/read/${surface}/a-made-up-entry/4`)).toEqual({
        view: 'read',
        date: null,
        year: null,
        read: { surface, item: ['a-made-up-entry', '4'] },
        opens: null,
      });
    }
  });

  it('carries a cited span there and back, whatever is in it', () => {
    const item = ['2025-12-18--a-made-up-buildout', 'prose', 'by 1890, 40% was "water" | 1/4th of it — § née'];
    const address = readAddress({ surface: 'raw', item });
    expect(parseAddress(address).read).toEqual({ surface: 'raw', item });
    // And as an address bar hands it back, which spells some of it its own way.
    expect(parseAddress(new URL(address, 'https://meridian.test/').hash).read).toEqual({ surface: 'raw', item });
  });

  it('leaves a segment that is not valid encoding as itself', () => {
    expect(parseAddress('#/read/raw/100%-broken').read?.item).toEqual(['100%-broken']);
  });

  it('with no surface is where Read opens', () => {
    expect(parseAddress('#/read').read).toEqual({ surface: 'tape', item: [] });
    expect(parseAddress('#/read/').read).toEqual({ surface: 'tape', item: [] });
  });

  it('never takes an item to a surface it was not named on', () => {
    // It used to: the surface fell back and the item came along, so a link to
    // something this build has never had asked another surface for it.
    expect(parseAddress('#/read/onepager/2026-08-18--sample-macro').read).toEqual({ surface: 'tape', item: [] });
    expect(parseAddress('#/read/raws/2026-08-18--sample-macro').read).toEqual({ surface: 'tape', item: [] });
  });

  it('in the other grammar says only that it is Read', () => {
    // Which surface is the session's to say: Read reopens where it was left.
    expect(parseAddress('#view=read&date=2027-01-12&year=2027')).toEqual({
      view: 'read',
      date: '2027-01-12',
      year: 2027,
      read: null,
      opens: null,
    });
  });
});

describe('an address the app writes', () => {
  it('is one it reads back to the same place', () => {
    for (const view of ['now', 'direction', 'pulse', 'records', 'year', 'settings'] as const) {
      const address = viewAddress(view, '2026-12-24', 2026);
      expect(address).toBe(`#view=${view}&date=2026-12-24&year=2026`);
      expect(parseAddress(address)).toEqual({ view, date: '2026-12-24', year: 2026, read: null, opens: null });
    }
  });
});
