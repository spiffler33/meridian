/** What a day holds goes by the owner's zone, and a day with nothing on it is not in the book. */

import { describe, expect, it } from 'vitest';

import { indexDays } from './dayBook';
import type { DayRows } from './dayBook';

const NONE: DayRows = { entries: [], items: [], pulses: [], tasks: [], packs: [], sessions: [], reads: [] };
const entry = { id: 'e', date: '2026-11-24', focus: null, reflection: null, is_holiday: false, created_at: '', updated_at: '' };
const item = { id: 'i', text: 'Kite permit form', waiting_on: null, expects_by: null, effort: null, is_event: false, last_touched: null, created_at: null };

describe('the book of days', () => {
  it('puts what has a time on the local day it was, in the zone it is told', () => {
    const rows: DayRows = {
      ...NONE,
      // Half past five in the afternoon in London; the next morning in Singapore.
      pulses: [{ id: 'p', text: 'varnished the spar', at: '2026-11-24T17:30:00Z' }],
      items: [{ ...item, status: 'done', done_at: '2026-11-24T17:30:00Z' }],
    };
    expect([...indexDays(rows, 'Europe/London').keys()]).toEqual(['2026-11-24']);
    expect([...indexDays(rows, 'Asia/Singapore').keys()]).toEqual(['2026-11-25']);
  });

  it('has no page for a day whose entry says nothing', () => {
    expect(indexDays({ ...NONE, entries: [{ ...entry, reflection: '  ' }] }, 'UTC').size).toBe(0);
  });

  it('keeps the note and the old focus apart, because only one of them is edited', () => {
    const day = indexDays({ ...NONE, entries: [{ ...entry, focus: 'The spar', reflection: 'Quiet evening.' }] }, 'UTC').get('2026-11-24');
    expect(day).toMatchObject({ focus: 'The spar', note: 'Quiet evening.' });
  });

  it('counts only what was finished, and survives a stamp that is not one', () => {
    const book = indexDays(
      { ...NONE, items: [{ ...item, status: 'active', done_at: '2026-11-24T04:00:00Z' }, { ...item, id: 'j', status: 'done', done_at: 'whenever' }] },
      'UTC'
    );
    expect(book.size).toBe(0);
  });
});
