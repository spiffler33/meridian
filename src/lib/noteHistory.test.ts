/** Invented notes on invented days, and the ways the app used to lose one. */

import { describe, expect, it } from 'vitest';

import { fold } from './journal';
import type { JournalEvent } from './journal';
import { dayNoteHistory, replacedNotes } from './noteHistory';

const DAY = '2027-01-05';
const at = (day: string, time: string) => Date.parse(`${day}T${time}Z`);
const LONG = 'The ferry was late.\nWe mended the sail in the meantime.';

let seq = 0;
function wrote(day: string, text: string | null, atMs: number, device = 'phone', entityId = day): JournalEvent {
  seq += 1;
  return { id: `e${seq}`, device, seq, ts: atMs, type: 'upsert', entity: 'dailyEntry', entityId, fields: { date: day, reflection: text } };
}

const standingIn = (events: JournalEvent[]) => {
  const notes = Object.values(fold(events).state.dailyEntry ?? {});
  return (day: string) => String(notes.find((note) => note.date === day)?.reflection ?? '');
};
const replaced = (events: JournalEvent[]) => replacedNotes(events, standingIn(events));
const versions = (events: JournalEvent[], day = DAY) => dayNoteHistory(events, day, standingIn(events)(day)).versions;

describe('a note that was lost', () => {
  const old = wrote(DAY, LONG, at(DAY, '20:00'));

  it('to a blank, written as soon as the day was opened', () => {
    const events = [old, wrote(DAY, '', at('2027-01-20', '09:00'), 'laptop')];
    expect(replaced(events)).toEqual([
      {
        day: DAY,
        lost: [{ text: LONG, atMs: at(DAY, '20:00'), device: 'phone' }],
        replacedAtMs: at('2027-01-20', '09:00'),
        replacedBy: 'laptop',
        standing: '',
      },
    ]);
    expect(versions(events)).toEqual([{ text: LONG, atMs: at(DAY, '20:00'), device: 'phone', stands: false }]);
    // Even seconds after it was written, and from the same hand.
    expect(replaced([old, wrote(DAY, null, at(DAY, '20:00') + 2000)])).toHaveLength(1);
  });

  it('to a single letter, and whatever was typed after it', () => {
    const late = at('2027-01-20', '09:00');
    const events = [old, wrote(DAY, 'T', late), wrote(DAY, 'Tar on', late + 900), wrote(DAY, 'Tar on the quay', late + 2000)];
    expect(replaced(events)).toMatchObject([{ day: DAY, lost: [{ text: LONG }], standing: 'Tar on the quay' }]);
    expect(versions(events).map(({ text, stands }) => [text, stands])).toEqual([
      [LONG, false], ['T', false], ['Tar on', false], ['Tar on the quay', true],
    ]);
  });

  it('to another day\'s words', () => {
    const next = '2027-01-06';
    const events = [old, wrote(next, 'Oiled the loom.', at(next, '20:00')), wrote(next, LONG, at('2027-01-20', '09:00'))];
    expect(replaced(events)).toMatchObject([{ day: next, lost: [{ text: 'Oiled the loom.' }], standing: LONG }]);
  });

  it('is not lost once it is there again, alone or under something new', () => {
    const wiped = [old, wrote(DAY, '', at('2027-01-20', '09:00'))];
    for (const back of [LONG, `Found this again.\n${LONG}`]) {
      const events = [...wiped, wrote(DAY, back, at('2027-01-21', '09:00'))];
      expect(replaced(events)).toEqual([]);
      expect(versions(events).at(-1)?.text === LONG || versions(events).length === 2).toBe(true);
    }
    // And wiped a second time, it is lost a second time.
    expect(replaced([...wiped, wrote(DAY, LONG, at('2027-01-21', '09:00')), wrote(DAY, ' ', at('2027-01-22', '09:00'))])).toMatchObject([{ lost: [{ text: LONG }] }]);
  });

  it('put back over the words that displaced it, does not leave those on the list in its place', () => {
    const day = (n: number) => at(`2027-01-${20 + n}`, '09:00');
    const other = 'Oiled the loom and swept the boat shed.';
    const back = [old, wrote(DAY, other, day(0)), wrote(DAY, LONG, day(1))];
    expect(replaced(back)).toEqual([]);
    expect(versions(back).map(({ text, stands }) => [text, stands])).toEqual([[LONG, true], [other, false]]);
    // From a device that may never have seen them, they may be lost in earnest.
    expect(replaced([old, wrote(DAY, other, day(0)), wrote(DAY, LONG, day(1), 'laptop')])).toMatchObject([{ lost: [{ text: other }] }]);
    // An old text over an honest later one is not a putting back: nothing had been lost.
    const grown = `${LONG} And then it rained until supper.`;
    const quite = 'Not a word of the above, and a good deal more besides, about the harbour and who was in it.';
    expect(replaced([old, wrote(DAY, grown, day(0)), wrote(DAY, quite, day(1))])).toMatchObject([{ lost: [{ text: grown }] }]);
  });

  it('with its whole entry deleted, or filed under an id from before the journal', () => {
    const seeded = wrote(DAY, LONG, at(DAY, '20:00'), 'seed', 'b7e0-old-id');
    const gone: JournalEvent = { id: 'd1', device: 'phone', seq: 9000, ts: at('2027-01-20', '09:00'), type: 'delete', entity: 'dailyEntry', entityId: 'b7e0-old-id' };
    expect(replaced([seeded, gone])).toMatchObject([{ day: DAY, lost: [{ text: LONG, device: 'seed' }] }]);
  });
});

describe('an honest edit', () => {
  it('keeps its versions and is on no list', () => {
    const later = at('2027-01-06', '08:00');
    const edits = [
      LONG,
      LONG.replace('late', 'very late'),
      `${LONG}\nBread after.`,
      'We mended the sail in the meantime.\nThe ferry was very late.',
    ];
    for (const text of edits.slice(1)) {
      const events = [wrote(DAY, LONG, at(DAY, '20:00')), wrote(DAY, text, later)];
      expect(replaced(events)).toEqual([]);
      expect(versions(events).map((version) => version.stands)).toEqual([false, true]);
    }
  });

  it('is not made a loss by finding the words while typing', () => {
    const start = at(DAY, '20:00');
    expect(replaced(['Hte', 'The fery', 'A ferry came'].map((text, turn) => wrote(DAY, text, start + turn * 2000)))).toEqual([]);
  });
});

describe('two devices', () => {
  it('give one history, in the order the journal has, whichever came first and however often', () => {
    const events = [
      wrote(DAY, LONG, at(DAY, '20:00'), 'phone'),
      wrote(DAY, 'Rope, 12 metres', at('2027-01-06', '07:00'), 'laptop'),
      wrote(DAY, LONG, at('2027-01-06', '09:00'), 'phone'),
    ];
    const expected = versions(events);
    expect(expected.map(({ text, device, stands }) => [text, device, stands])).toEqual([[LONG, 'phone', true], ['Rope, 12 metres', 'laptop', false]]);
    for (const order of [[...events].reverse(), [...events, ...events]]) {
      expect(versions(order)).toEqual(expected);
      expect(replaced(order)).toMatchObject([{ lost: [{ text: 'Rope, 12 metres', device: 'laptop' }], replacedBy: 'phone' }]);
    }
  });

  it('says nothing of other fields, other days, or a journal with no notes', () => {
    const focus: JournalEvent = { id: 'f', device: 'phone', seq: 1, ts: 5, type: 'upsert', entity: 'dailyEntry', entityId: DAY, fields: { date: DAY, focus: 'x' } };
    expect(versions([focus])).toEqual([]);
    expect(replaced([focus])).toEqual([]);
    expect(replaced([])).toEqual([]);
  });
});
