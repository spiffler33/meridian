/**
 * The capture machine, driven by hand: no clock, no microphone, no store.
 *
 * Most of what is pinned is what must NOT happen. Every event about the
 * microphone or the store arrives late, and the sheet it was for may have been
 * closed, cancelled or started again in the meantime.
 */

import { describe, expect, it } from 'vitest';

import {
  canAskForWords,
  canRecord,
  canSave,
  INITIAL,
  isListening,
  isWriting,
  offersRecording,
  reduce,
  showsRecorder,
} from './machine';
import type { CaptureEvent, CaptureState } from './machine';
import type { Unheard } from './transcription';

const A = { id: 'capture-a', at: '2027-01-12T06:15:00.000Z' };
const B = { id: 'capture-b', at: '2027-01-12T06:20:00.000Z' };
const CLIP = { durationMs: 12_000, kept: true };

function run(...events: CaptureEvent[]): CaptureState {
  return events.reduce(reduce, INITIAL);
}

const ask: CaptureEvent = { type: 'ask', capture: A };
const granted: CaptureEvent = { type: 'granted', id: A.id };
const stop: CaptureEvent = { type: 'stop', id: A.id };
const ended: CaptureEvent = { type: 'ended', id: A.id, clip: CLIP, why: 'stopped' };
const typed = (text: string, capture = A): CaptureEvent => ({ type: 'type', text, capture });

describe('typing', () => {
  it('is available from the first moment and begins the capture itself', () => {
    expect(isWriting(INITIAL)).toBe(true);
    const state = run(typed('the'));
    expect(state).toMatchObject({ phase: 'ready', text: 'the', capture: A });
  });

  it('keeps the instant of the first word however long the rest takes', () => {
    expect(run(typed('the'), typed('the gate is open', B)).capture).toEqual(A);
  });

  it('has not begun while there is nothing but space', () => {
    const state = run(typed('   '));
    expect(state.capture).toBeNull();
    expect(canSave(state)).toBe(false);
  });

  it('forgets a capture whose words were all taken back, and begins the next one afresh', () => {
    const emptied = run(typed('the'), typed(''));
    expect(emptied.capture).toBeNull();
    expect(reduce(emptied, typed('something else', B)).capture).toEqual(B);
  });

  it('keeps a recording\'s own instant when its words are typed out later', () => {
    const state = run(ask, granted, stop, ended, typed('the gate is open', B));
    expect(state).toMatchObject({ phase: 'recorded', capture: A, text: 'the gate is open', clip: CLIP });
  });

  it('cannot change the words of a save already under way', () => {
    const saving = run(typed('the gate is open'), { type: 'save' });
    expect(reduce(saving, typed('the gate is shut'))).toBe(saving);
  });
});

describe('recording', () => {
  it('asks, records, stops and ends with a clip and no words', () => {
    expect(run(ask).phase).toBe('asking');
    expect(run(ask, granted).phase).toBe('recording');
    expect(run(ask, granted, stop).phase).toBe('stopping');

    const state = run(ask, granted, stop, ended);
    expect(state).toMatchObject({ phase: 'recorded', capture: A, clip: CLIP, text: '', notice: null });
    // A recording is not a transcript: there is nothing to save yet.
    expect(canSave(state)).toBe(false);
  });

  it('does not begin over words already in the field, or beside a clip', () => {
    const writing = run(typed('the gate'));
    expect(canRecord(writing)).toBe(false);
    expect(reduce(writing, { type: 'ask', capture: B })).toBe(writing);

    const recorded = run(ask, granted, stop, ended);
    expect(canRecord(recorded)).toBe(false);
    expect(reduce(recorded, { type: 'ask', capture: B })).toBe(recorded);
  });

  it('lands every refusal in an empty field with one reason, never a dead end', () => {
    for (const reason of ['insecure', 'unsupported', 'blocked', 'dismissed', 'no-device', 'full'] as const) {
      const state = run(ask, { type: 'refused', id: A.id, reason });
      expect(state).toEqual({ ...INITIAL, notice: reason });
      expect(isWriting(state)).toBe(true);
      expect(canRecord(state)).toBe(true);
    }
  });

  it('offers the microphone again where that could end differently, and not where it could not', () => {
    const after = (reason: 'blocked' | 'dismissed' | 'busy' | 'unsupported' | 'insecure' | 'full') =>
      offersRecording(run(ask, { type: 'refused', id: A.id, reason }));
    expect([after('blocked'), after('dismissed'), after('busy')]).toEqual([true, true, true]);
    expect([after('unsupported'), after('insecure'), after('full')]).toEqual([false, false, false]);
  });

  it('reports an empty clip as nothing, and keeps nothing', () => {
    const state = run(ask, granted, stop, { type: 'ended', id: A.id, clip: null, why: 'stopped' });
    expect(state).toEqual({ ...INITIAL, notice: 'empty' });
  });

  it('says why it stopped when that was not the owner', () => {
    for (const why of ['interrupted', 'hidden', 'too-long', 'too-big', 'recorder-failed'] as const) {
      const state = run(ask, granted, { type: 'ended', id: A.id, clip: CLIP, why });
      expect(state).toMatchObject({ phase: 'recorded', clip: CLIP, notice: why });
    }
  });

  it('says a recording could not be stored before it says anything else about it', () => {
    const state = run(ask, granted, {
      type: 'ended',
      id: A.id,
      clip: { durationMs: 4_000, kept: false },
      why: 'interrupted',
    });
    expect(state.notice).toBe('not-kept');
  });

  it('gives way to the keyboard at once, and keeps what was said beside what is typed', () => {
    const turned = run(ask, granted, { type: 'stop', id: A.id, toType: true });
    expect(turned).toMatchObject({ phase: 'stopping', typing: true });
    expect(showsRecorder(turned)).toBe(false);

    // Words typed before the recorder has finished are not lost to its answer.
    const state = [typed('the gate', B), ended, typed('the gate is open', B)].reduce(reduce, turned);
    expect(state).toMatchObject({ phase: 'recorded', capture: A, text: 'the gate is open', clip: CLIP, typing: false });
  });

  it('has nothing to report about a recording abandoned for the keyboard before a word was said', () => {
    const turned = run(ask, granted, { type: 'stop', id: A.id, toType: true });
    const none: CaptureEvent = { type: 'ended', id: A.id, clip: null, why: 'stopped' };
    expect(reduce(turned, none)).toEqual(INITIAL);

    const state = [typed('the gate', B), none].reduce(reduce, turned);
    expect(state).toMatchObject({ phase: 'ready', capture: A, text: 'the gate', clip: null, notice: null });
  });

  it('can be thrown away while asking, while recording, and after', () => {
    for (const state of [run(ask), run(ask, granted), run(ask, granted, stop), run(ask, granted, stop, ended)]) {
      expect(reduce(state, { type: 'discard' })).toEqual(INITIAL);
    }
  });
});

describe('answers that arrive late', () => {
  it('ignores a permission granted after the owner chose to type instead', () => {
    const typing = run(ask, { type: 'discard' }, typed('typed it', B));
    expect(reduce(typing, granted)).toBe(typing);
    expect(isListening(typing)).toBe(false);
  });

  it('ignores a recorder finishing for a capture that was thrown away or replaced', () => {
    expect(run(ask, granted, { type: 'discard' }, ended)).toEqual(INITIAL);

    const next = run(ask, granted, { type: 'discard' }, { type: 'ask', capture: B });
    expect(reduce(next, ended)).toBe(next);
  });

  it('ignores a save that lands for a sheet since reopened', () => {
    const reopened = run(typed('first'), { type: 'save' }, { type: 'opened' }, typed('second', B));
    const note = { id: A.id, at: A.at, text: 'first' };
    expect(reduce(reopened, { type: 'saved', id: A.id, note })).toBe(reopened);
    expect(reduce(reopened, { type: 'saveFailed', id: A.id })).toBe(reopened);
  });

  it('offers something back only into a sheet nobody has touched', () => {
    const restored: CaptureEvent = { type: 'restored', capture: A, text: 'from before', heardBy: null, clip: null };
    expect(reduce(INITIAL, restored)).toMatchObject({ phase: 'ready', capture: A, text: 'from before', notice: 'restored' });

    const typing = run(typed('already typing', B));
    expect(reduce(typing, restored)).toBe(typing);
    const recording = run({ type: 'ask', capture: B });
    expect(reduce(recording, restored)).toBe(recording);
  });
});

describe('a transcript', () => {
  const heard: CaptureEvent = { type: 'heard', id: A.id, text: 'the gate is open', by: 'a recogniser', complete: true };
  const listening: CaptureEvent = { type: 'ended', id: A.id, clip: CLIP, why: 'stopped', expecting: true };
  const unheard: CaptureEvent = { type: 'unheard', id: A.id };

  it('keeps partial text out of the draft and ignores stale previews after a correction or failure', () => {
    const preview: CaptureEvent = { type: 'preview', id: A.id, text: 'I did' };
    const waiting = run(ask, granted, stop, listening, preview);
    expect(waiting).toMatchObject({ preview: 'I did', text: '', expecting: true });
    expect(canSave(waiting)).toBe(false);
    expect(reduce(waiting, { ...preview, id: B.id })).toBe(waiting);
    expect(reduce(waiting, { ...heard, text: 'I did not swim' })).toMatchObject({
      text: 'I did not swim', preview: undefined, expecting: false,
    });
    for (const outcome of [typed('my correction'), unheard]) {
      const after = reduce(waiting, outcome);
      expect(after.preview).toBeUndefined();
      expect(reduce(after, preview)).toBe(after);
    }
  });

  it('is a draft beside its recording, labelled with where it came from', () => {
    const state = run(ask, granted, stop, ended, heard);
    expect(state).toMatchObject({ phase: 'recorded', text: 'the gate is open', heardBy: 'a recogniser', clip: CLIP });
    expect(canSave(state)).toBe(true);
  });

  it('keeps its label through a correction', () => {
    const state = run(ask, granted, stop, ended, heard, typed('the gate is shut'));
    expect(state).toMatchObject({ text: 'the gate is shut', heardBy: 'a recogniser' });
  });

  it('never replaces words the owner has already typed', () => {
    const state = run(ask, granted, stop, ended, typed('my own words'));
    expect(reduce(state, heard)).toBe(state);
  });

  it('is not made out of nothing', () => {
    const state = run(ask, granted, stop, ended);
    expect(reduce(state, { ...heard, text: '  ' })).toBe(state);
  });

  it('is waited for only until it comes, says it is not coming, or the owner types', () => {
    const waiting = run(ask, granted, stop, listening);
    expect(waiting.expecting).toBe(true);
    expect(reduce(waiting, heard).expecting).toBe(false);
    expect(reduce(waiting, typed('my own words')).expecting).toBe(false);
    expect(reduce(waiting, unheard)).toMatchObject({ expecting: false, text: '', clip: CLIP, notice: 'no-words' });
  });

  it('says when it may be missing the end', () => {
    const state = run(ask, granted, stop, listening, { ...heard, complete: false });
    expect(state).toMatchObject({ text: 'the gate is open', notice: 'part-heard' });
  });

  it('does not hide that the recording was cut short', () => {
    const cut: CaptureEvent = { type: 'ended', id: A.id, clip: CLIP, why: 'interrupted', expecting: true };
    expect(run(ask, granted, cut, unheard).notice).toBe('interrupted');
    expect(run(ask, granted, cut, { ...heard, complete: false }).notice).toBe('interrupted');
  });

  it('loses its label when its words are cleared away', () => {
    const state = run(ask, granted, stop, listening, heard, typed(''), typed('my own words'));
    expect(state).toMatchObject({ text: 'my own words', heardBy: null, clip: CLIP });
  });
});

describe('saving', () => {
  const note = { id: A.id, at: A.at, text: 'the gate is open' };

  it('is saved only when the write says so', () => {
    const saving = run(typed('the gate is open'), { type: 'save' });
    expect(saving).toMatchObject({ phase: 'saving', note: null });
    expect(reduce(saving, { type: 'saved', id: A.id, note })).toMatchObject({ phase: 'saved', note });
  });

  it('will not start twice', () => {
    const saving = run(typed('the gate is open'), { type: 'save' });
    expect(canSave(saving)).toBe(false);
    expect(reduce(saving, { type: 'save' })).toBe(saving);
  });

  it('puts the words back, under the same id, when the write failed', () => {
    const state = run(typed('the gate is open'), { type: 'save' }, { type: 'saveFailed', id: A.id });
    expect(state).toMatchObject({ phase: 'ready', capture: A, text: 'the gate is open', notice: 'not-saved' });
    expect(canSave(state)).toBe(true);
  });

  it('puts them back beside the recording they came from', () => {
    const state = run(ask, granted, stop, ended, typed('the gate is open'), { type: 'save' }, { type: 'saveFailed', id: A.id });
    expect(state).toMatchObject({ phase: 'recorded', capture: A, clip: CLIP });
  });

  it('cannot be thrown away once it has started', () => {
    const saving = run(typed('the gate is open'), { type: 'save' });
    expect(reduce(saving, { type: 'discard' })).toBe(saving);
  });
});

describe('a recording sent for its words', () => {
  const expecting: CaptureEvent = { ...ended, expecting: true };
  const expect_: CaptureEvent = { type: 'expect', id: A.id };
  const unheard = (why?: Unheard): CaptureEvent => ({ type: 'unheard', id: A.id, why });

  it('can be asked for only where there is a recording with nothing typed beside it', () => {
    expect(canAskForWords(INITIAL)).toBe(false);
    expect(canAskForWords(run(ask, granted))).toBe(false);
    expect(canAskForWords(run(ask, granted, stop, ended))).toBe(true);
    expect(canAskForWords(run(ask, granted, stop, ended, typed('my own words')))).toBe(false);
    expect(canAskForWords(run(typed('only ever typed')))).toBe(false);
  });

  it('is asked for once: not again while the first is on its way', () => {
    const asked = run(ask, granted, stop, ended, expect_);
    expect(asked.expecting).toBe(true);
    expect(canAskForWords(asked)).toBe(false);
    expect(reduce(asked, expect_)).toBe(asked);
  });

  it('is not asked for on behalf of another capture', () => {
    const resting = run(ask, granted, stop, ended);
    expect(reduce(resting, { type: 'expect', id: B.id })).toBe(resting);
  });

  const reasons = [
    ['offline', 'words-offline'],
    ['key', 'words-key'],
    ['credit', 'words-credit'],
    ['busy', 'words-busy'],
    ['failed', 'words-failed'],
    ['silent', 'no-words'],
  ] as const;
  for (const [why, notice] of reasons) {
    it(`says "${notice}" when it comes back "${why}", and can be asked again`, () => {
      const state = run(ask, granted, stop, expecting, unheard(why));
      expect(state).toMatchObject({ phase: 'recorded', expecting: false, notice, text: '', clip: CLIP });
      expect(canAskForWords(state)).toBe(true);
    });
  }

  it('says nothing about one the owner threw away while it was out', () => {
    const state = run(ask, granted, stop, expecting, unheard('abandoned'));
    expect(state).toMatchObject({ expecting: false, notice: null });
  });

  it('lets the reason for this attempt replace what was said about the last', () => {
    const tooLong: CaptureEvent = { ...expecting, why: 'too-long' };
    expect(run(ask, granted, tooLong).notice).toBe('too-long');
    expect(run(ask, granted, tooLong, unheard('credit')).notice).toBe('words-credit');
  });

  it('still says first that the recording is not stored, whatever happened to its words', () => {
    const unkept: CaptureEvent = { ...expecting, clip: { durationMs: 12_000, kept: false } };
    expect(run(ask, granted, stop, unkept, unheard('offline')).notice).toBe('not-kept');
    const again = run(ask, granted, stop, unkept, unheard('offline'), expect_);
    expect(again).toMatchObject({ expecting: true, notice: 'not-kept' });
  });

  it('moves past the last failure when it is asked for again, and takes the words when they come', () => {
    const failed = run(ask, granted, stop, expecting, unheard('offline'));
    const again = reduce(failed, expect_);
    expect(again).toMatchObject({ expecting: true, notice: null });
    const heard = reduce(again, { type: 'heard', id: A.id, text: 'the gate was left open', by: 'OpenAI', complete: true });
    expect(heard).toMatchObject({ text: 'the gate was left open', heardBy: 'OpenAI', expecting: false, notice: null });
    expect(canSave(heard)).toBe(true);
    // Words are there now: there is nothing left to ask for.
    expect(canAskForWords(heard)).toBe(false);
  });

  it('never replaces what the owner typed while it was out', () => {
    const typing = run(ask, granted, stop, expecting, typed('my own words'));
    expect(typing.expecting).toBe(false);
    const late = reduce(typing, { type: 'heard', id: A.id, text: 'something else', by: 'OpenAI', complete: true });
    expect(late.text).toBe('my own words');
    expect(late.heardBy).toBeNull();
  });

  it('ignores a reason that arrives for a recording nobody is waiting on', () => {
    const resting = run(ask, granted, stop, ended);
    expect(reduce(resting, unheard('credit'))).toBe(resting);
  });
});
