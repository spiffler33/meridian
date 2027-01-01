/**
 * What may follow what once a saved note has been sent to be read.
 *
 * Driven by hand, like the capture machine beside it: no clock, no network, no
 * store. Much of it is what must not happen, because every answer here is late.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { DEFAULT_AREA_LABELS } from '../direction/types';
import { planEffects } from '../interpret/effects';
import type { Effects } from '../interpret/effects';
import { asked, did, didNot, FIVE_FACTS, fiveFacts, on, reply, TODAY, ZONE } from '../interpret/fixtures';
import type { ReadingOnWire } from '../interpret/fixtures';
import { validateReply } from '../interpret/validate';
import type { Understood } from './contract';
import { INITIAL, reduce } from './machine';
import type { CaptureEvent, CaptureState } from './machine';
import { lineOf, QUESTION, reduceReading, showsByHand } from './understood';
import type { Reading, ReadingEvent } from './understood';

function effectsOf(text: string, said: Partial<ReadingOnWire>): Effects {
  const { request, goals } = asked(text);
  const answer = validateReply(reply(request, said), request, request.revision);
  if (!answer.ok) throw new Error(answer.why);
  const { interpretation, refused } = answer;
  return planEffects({ interpretation, refused, goals, parts: request.morning, standing: [], covered: [], commitments: [] });
}

const five = effectsOf(FIVE_FACTS, fiveFacts);

function understood(effects: Effects, over: Partial<Understood> = {}): Understood {
  return {
    read: true,
    by: 'a stand-in',
    zone: ZONE,
    labels: DEFAULT_AREA_LABELS,
    effects,
    stored: true,
    marks: Object.fromEntries(effects.recorded.map((one) => [one.id, 'check' as const])),
    ...over,
  };
}

const run = (...events: ReadingEvent[]): Reading | null => events.reduce(reduceReading, null as Reading | null);
const out: ReadingEvent = { type: 'reading' };
const back = (effects: Effects, over?: Partial<Understood>): ReadingEvent => ({ type: 'understood', came: understood(effects, over) });

const SLEEP = `habit:sleep:${TODAY}`;
const MORNING = `morning:${TODAY}`;

describe('a note being read', () => {
  it('is out, and then it is back with a line for everything that can be acted on', () => {
    expect(run(out)).toEqual({ phase: 'out' });
    const reading = run(out, back(five));
    expect(reading?.phase).toBe('back');
    expect(lineOf(reading, SLEEP)).toEqual({ standing: 'done', busy: false, failed: false, mark: 'check', chose: null, undoable: true });
    expect(lineOf(reading, MORNING)).toMatchObject({ standing: 'offered', mark: null, undoable: false });
    expect(lineOf(reading, QUESTION)).toBeNull();
    expect(lineOf(reading, 'constructor')).toBeNull();
  });

  it('has one line for its one question', () => {
    const reading = run(out, back(effectsOf('out on the water', { observations: [did('row', on(TODAY), 'out on the water', { alsoPossible: ['swim'] })] })));
    expect(lineOf(reading, QUESTION)).toMatchObject({ standing: 'offered' });
  });

  it('offers what this device would not store, instead of calling it recorded', () => {
    const reading = run(out, back(five, { stored: false, marks: {} }));
    expect(lineOf(reading, SLEEP)).toMatchObject({ standing: 'offered', mark: null, undoable: false });
  });

  it('comes back unread with its reason, and can be sent again', () => {
    expect(run(out, { type: 'unread', why: 'offline' })).toEqual({ phase: 'unread', why: 'offline' });
    expect(run(out, { type: 'unread', why: 'offline' }, out)).toEqual({ phase: 'out' });
  });

  it('is nothing at all once the owner has switched it off', () => {
    expect(run(out, { type: 'unread', why: 'off' })).toBeNull();
  });

  it('takes one answer, and only while it is out', () => {
    const answered = run(out, back(five));
    expect(reduceReading(answered, { type: 'unread', why: 'failed' })).toBe(answered);
    expect(reduceReading(answered, back(effectsOf('x', {})))).toBe(answered);
    expect(reduceReading(answered, out)).toBe(answered);
    expect(reduceReading(null, back(five))).toBeNull();
    const failed = run(out, { type: 'unread', why: 'busy' });
    expect(reduceReading(failed, back(five))).toBe(failed);
  });
});

describe('a line', () => {
  const start = run(out, back(five));
  const acting: ReadingEvent = { type: 'acting', line: MORNING };
  const after = (...events: ReadingEvent[]) => events.reduce(reduceReading, start);

  it('is busy from the tap until it is settled, and a second tap finds it so', () => {
    const busy = after(acting);
    expect(lineOf(busy, MORNING)).toMatchObject({ busy: true, standing: 'offered' });
    expect(reduceReading(busy, acting)).toBe(busy);
    expect(lineOf(busy, SLEEP)).toBe(lineOf(start, SLEEP));
  });

  it('ends where the work left it, with a way back or without one', () => {
    const done = after(acting, { type: 'acted', line: MORNING, change: { standing: 'done', undoable: true } });
    expect(lineOf(done, MORNING)).toMatchObject({ standing: 'done', busy: false, undoable: true });
    const undone = [acting, { type: 'acted' as const, line: MORNING, change: { standing: 'offered' as const } }].reduce(reduceReading, done);
    expect(lineOf(undone, MORNING)).toMatchObject({ standing: 'offered', undoable: false, mark: null });
  });

  it('stays as it was when nothing came of it, and says so until it is tried again', () => {
    const failed = after({ type: 'acting', line: SLEEP }, { type: 'notActed', line: SLEEP });
    expect(lineOf(failed, SLEEP)).toMatchObject({ standing: 'done', mark: 'check', undoable: true, failed: true, busy: false });
    expect(lineOf(reduceReading(failed, { type: 'acting', line: SLEEP }), SLEEP)?.failed).toBe(false);
  });

  it('is not changed by news about work nobody began, or about a line there is not', () => {
    expect(after({ type: 'acted', line: MORNING, change: { standing: 'done' } })).toBe(start);
    expect(after({ type: 'notActed', line: MORNING })).toBe(start);
    expect(after({ type: 'acting', line: 'habit:skydiving:2027-01-14' })).toBe(start);
  });
});

describe('what the app suggests without having read the note', () => {
  it('is on the sheet when nothing reads notes or nothing came back, and a tap away when something did', () => {
    expect(showsByHand(null)).toBe(true);
    expect(showsByHand(run(out, { type: 'unread', why: 'key' }))).toBe(true);
    expect(showsByHand(run(out))).toBe(false);
    expect(showsByHand(run(out, back(five)))).toBe(false);
  });
});

describe('beside the saved note', () => {
  const A = { id: 'capture-a', at: '2027-01-13T20:40:00.000Z' };
  const B = { id: 'capture-b', at: '2027-01-13T20:50:00.000Z' };
  const note = { ...A, text: 'swam' };
  const saving = ([{ type: 'type', text: 'swam', capture: A }, { type: 'save' }] satisfies CaptureEvent[]).reduce<CaptureState>(reduce, INITIAL);
  const about = (event: ReadingEvent, id = A.id): CaptureEvent => ({ type: 'reading', id, event });

  it('never begins on its own: a saved note is finished unless it was sent', () => {
    const saved = reduce(saving, { type: 'saved', id: A.id, note });
    expect(saved).toMatchObject({ phase: 'saved', reading: null });
    expect(reduce(saving, { type: 'saved', id: A.id, note, reading: true }).reading).toEqual({ phase: 'out' });
    expect(reduce(saved, about(out)).reading).toEqual({ phase: 'out' });
  });

  it('cannot begin before the note is safe, and cannot make it look unsafe after', () => {
    expect(reduce(saving, about(out))).toBe(saving);
    const sent = reduce(saving, { type: 'saved', id: A.id, note, reading: true });
    for (const why of ['offline', 'failed', 'unusable', 'changed'] as const) {
      expect(reduce(sent, about({ type: 'unread', why }))).toMatchObject({ phase: 'saved', note });
    }
  });

  it('ignores an answer about a note the sheet has moved on from', () => {
    const sent = reduce(saving, { type: 'saved', id: A.id, note, reading: true });
    expect(reduce(sent, about(back(five), B.id))).toBe(sent);
    const opened = reduce(sent, { type: 'opened' });
    expect(opened.reading).toBeNull();
    expect(reduce(opened, about(back(five)))).toBe(opened);
    const next = reduce(opened, { type: 'type', text: 'walked', capture: B });
    expect(reduce(next, about(back(effectsOf('x', { observations: [didNot('swim', on(TODAY), 'x')] }))))).toBe(next);
  });
});
