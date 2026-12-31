/**
 * The handoff: what leaves, and what the app says about it leaving.
 *
 * The first half plants a private word in every field of the input that holds
 * one, and looks for them in everything that comes out. The second is about
 * honesty after the tap: a closed share sheet is not a failure, a copy is not a
 * share, and nothing here is ever "sent".
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Evidence, ProjectionInput } from '../direction/types';
import { parseEnvelope } from './envelope';
import { browserSharePort, buildHandoff, buildRequest, SHARE_WORDS, shareText } from './handoff';

const SGT = 'Asia/Singapore';
/** Tuesday 12 January 2027, 14:15 in Singapore. */
const NOW = Date.parse('2027-01-12T06:15:00.000Z');

const fact = (ref: string, day: string, areas: Evidence['areas'], extra: Partial<Evidence> = {}): Evidence => ({
  ref,
  areas,
  observedAt: Date.parse(`${day}T04:00:00.000Z`),
  kind: 'reported',
  label: 'PRIVATE note text',
  tags: { activity: 'PRIVATE-activity', domain: 'PRIVATE-domain' },
  ...extra,
});

/** Every free-text field an input can hold carries the word PRIVATE. */
function input(extra: Partial<ProjectionInput> = {}): ProjectionInput {
  return {
    nowMs: NOW,
    profile: {
      preferences: {
        timeZone: SGT,
        labels: { health: 'PRIVATE a', work: 'PRIVATE employer', family: 'PRIVATE c', build: 'PRIVATE d', self: 'PRIVATE e' },
        mappings: { domains: { 'PRIVATE-domain': ['work'] }, activities: {}, calendars: {}, habits: {} },
        workMorning: { enabled: true, window: { startMin: 480, endMin: 840 }, parts: [{ id: 'p', label: 'PRIVATE part' }] },
        openContextFadeDays: 7,
      },
      goals: [
        { id: 'g', area: 'health', kind: 'wish', text: 'PRIVATE goal', active: true, scope: 'device', provenance: { source: 'direction', atMs: 0 } },
      ],
      contexts: [
        {
          id: 'c', label: 'PRIVATE context', heading: 'PRIVATE heading', startMs: 0, zone: SGT, startDay: '2027-01-01', areas: ['family'],
          effect: 'protect', strength: 'soft', pinned: false, affirmedAtMs: 0, scope: 'device', provenance: { source: 'direction', atMs: 0 },
        },
      ],
    },
    evidence: [
      fact('pulse:a', '2027-01-12', ['health']),
      fact('pulse:b', '2027-01-12', ['health', 'family']),
      fact('pulse:c', '2027-01-10', ['health'], { stance: 'strain' }),
      fact('pulse:d', '2027-01-03', ['build']),
      fact('cal:e', '2027-01-11', ['self'], { kind: 'planned' }),
    ],
    commitments: [
      { ref: 'tower:signoff', title: 'PRIVATE sign-off for PRIVATE person', areas: ['work'], status: 'open', dueMs: Date.parse('2027-01-12T09:00:00Z'), estimateMin: 20, pinned: true, isEvent: false, rev: 'r' },
      { ref: 'tower:late', title: 'PRIVATE overdue', areas: [], status: 'open', dueMs: Date.parse('2027-01-11T09:00:00Z'), pinned: false, isEvent: false, rev: 'r' },
      { ref: 'tower:hoped', title: 'PRIVATE hoped', areas: ['build'], status: 'open', dueDay: '2027-01-15', pinned: false, isEvent: false, rev: 'r' },
      { ref: 'tower:undated', title: 'PRIVATE undated', areas: [], status: 'open', pinned: false, isEvent: false, rev: 'r' },
      { ref: 'tower:held', title: 'PRIVATE held', areas: [], status: 'held', dueMs: NOW, pinned: false, isEvent: false, rev: 'r' },
      { ref: 'tower:done', title: 'PRIVATE done', areas: [], status: 'done', dueMs: NOW, pinned: false, isEvent: false, rev: 'r' },
    ],
    calendar: {
      status: 'current',
      events: [
        { ref: 'cal:past', title: 'PRIVATE past', startMs: NOW - 7_200_000, endMs: NOW - 3_600_000, areas: [], calendar: 'PRIVATE-cal' },
        { ref: 'cal:gym', title: 'PRIVATE gym', startMs: Date.parse('2027-01-12T08:00:00Z'), endMs: Date.parse('2027-01-12T09:00:00Z'), areas: ['health'], calendar: 'PRIVATE-cal' },
        { ref: 'cal:tomorrow', title: 'PRIVATE call', startMs: Date.parse('2027-01-13T02:00:00Z'), endMs: Date.parse('2027-01-13T03:00:00Z'), areas: ['work'], calendar: 'PRIVATE-cal' },
      ],
      allDay: [{ ref: 'cal:all', title: 'PRIVATE all day', calendar: 'PRIVATE-cal' }],
    },
    lastCommand: null,
    ...extra,
  };
}

describe('a day', () => {
  it('says what is due, what is fixed and what is not known, and none of the owner\'s words', () => {
    const { lines, text, envelope } = buildHandoff(input(), { span: 'day' });
    expect(text.split('\n')).toEqual([
      'My day, Tue 12 Jan 2027',
      'Health: something recorded today',
      'Family: something recorded today',
      'Something was due Mon 11 Jan 2027, 17:00',
      'Something (Work) due Tue 12 Jan 2027, 17:00, takes 20 min',
      'A fixed time, Tue 12 Jan 2027, 16:00–17:00',
      'Nothing recorded for Work, Build, Self. That is not known, rather than none.',
    ]);
    expect(text).not.toContain('PRIVATE');
    expect(JSON.stringify(envelope)).not.toContain('PRIVATE');
    // The owner is shown what is missing; the reader is not.
    expect(lines.find((line) => line.id === 'fixed:cal:gym')?.withheld).toBe('PRIVATE gym');
  });

  it('sends an envelope our own validator accepts, with the same facts and no words', () => {
    const { envelope } = buildHandoff(input(), { span: 'day' });
    expect(parseEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual({ ok: true, envelope });
    expect(envelope).toMatchObject({ origin: 'meridian', originId: 'summary:day:2027-01-12', expiresAt: '2027-01-12T16:00:00.000Z' });
    expect(envelope.payload).toEqual({
      span: 'day',
      fromDay: '2027-01-12',
      toDay: '2027-01-12',
      areas: [{ area: 'health', days: 1 }, { area: 'work', days: 0 }, { area: 'family', days: 1 }, { area: 'build', days: 0 }, { area: 'self', days: 0 }],
      commitments: [
        { areas: [], dueAt: '2027-01-11T09:00:00.000Z', dueDay: null, estimateMin: null },
        { areas: ['work'], dueAt: '2027-01-12T09:00:00.000Z', dueDay: null, estimateMin: 20 },
      ],
      fixed: [{ startAt: '2027-01-12T08:00:00.000Z', endAt: '2027-01-12T09:00:00.000Z' }],
      uncertain: [],
      question: null,
    });
  });
});

describe('a week', () => {
  it('counts days with something on them, and calls the rest unknown', () => {
    const { text, envelope } = buildHandoff(input(), { span: 'week', question: '  Could Friday\n\tmove?  ' });
    expect(text.split('\n')).toEqual([
      'My week, Wed 6 Jan 2027 to Tue 12 Jan 2027',
      'Health: something recorded on 2 of 7 days',
      'Family: something recorded on 1 of 7 days',
      'Something was due Mon 11 Jan 2027, 17:00',
      'Something (Work) due Tue 12 Jan 2027, 17:00, takes 20 min',
      'Something (Build) hoped for by Fri 15 Jan 2027',
      'A fixed time, Tue 12 Jan 2027, 16:00–17:00',
      'A fixed time, Wed 13 Jan 2027, 10:00–11:00',
      'Nothing recorded for Work, Build, Self. That is not known, rather than none.',
      'Nothing at all recorded on 5 of these 7 days.',
      'Question: Could Friday move?',
    ]);
    expect(envelope.payload).toMatchObject({ uncertain: ['days-unrecorded'], question: 'Could Friday move?' });
    expect(parseEnvelope(envelope).ok).toBe(true);
  });

  it('admits what it knows about the calendar', () => {
    const blind = buildHandoff(input({ calendar: { status: 'unavailable', reason: 'not-connected', events: [], allDay: [] } }), { span: 'day' });
    expect(blind.text).toContain('The calendar could not be read, so free time is not known.');
    expect(blind.envelope.payload.uncertain).toEqual(['calendar-unavailable']);
    const old = buildHandoff(input({ calendar: { status: 'stale', events: [], allDay: [] } }), { span: 'day' });
    expect(old.envelope.payload.uncertain).toEqual(['calendar-stale']);
  });
});

describe('the owner\'s edits', () => {
  it('takes a line out of the text and out of the envelope', () => {
    const removed = ['area:health', 'commitment:tower:signoff', 'fixed:cal:gym', 'uncertain:areas', 'range'];
    const { lines, text, envelope } = buildHandoff(input(), { span: 'day', removed });
    expect(text.split('\n')).toEqual(['Family: something recorded today', 'Something was due Mon 11 Jan 2027, 17:00']);
    // Still listed, so that it can be put back.
    expect(lines.filter((line) => !line.included).map((line) => line.id).sort()).toEqual([...removed].sort());
    expect(envelope.payload).toMatchObject({ areas: [{ area: 'family', days: 1 }], commitments: [{ areas: [] }], fixed: [] });
    expect(parseEnvelope(envelope).ok).toBe(true);
  });

  it('puts one line\'s words back in that line, and never in the envelope', () => {
    const { text, envelope } = buildHandoff(input(), { span: 'day', revealed: ['fixed:cal:gym'] });
    expect(text).toContain('PRIVATE gym, Tue 12 Jan 2027, 16:00–17:00');
    expect(text).not.toContain('sign-off');
    expect(JSON.stringify(envelope)).not.toContain('PRIVATE');
  });

  it('has nothing to share once everything is out', () => {
    const all = buildHandoff(input(), { span: 'day' }).lines.map((line) => line.id);
    expect(buildHandoff(input(), { span: 'day', removed: all }).text).toBe('');
  });
});

describe('a request', () => {
  it('is a question, what it is about, and when it stops mattering', () => {
    const { text, envelope } = buildRequest({
      id: 'demo-1',
      question: 'Is the ferry running on Friday?',
      areas: ['self', 'family'],
      neededBy: '2027-01-14',
      nowMs: NOW,
      timeZone: SGT,
    });
    expect(text).toBe('Is the ferry running on Friday?\nAbout: Family, Self\nUseful until: Thu 14 Jan 2027');
    expect(envelope).toMatchObject({ correlationId: 'request:demo-1', expiresAt: '2027-01-14T16:00:00.000Z' });
    expect(parseEnvelope(envelope)).toEqual({ ok: true, envelope });
  });

  it('cuts a very long question to what an envelope can hold, without splitting a character', () => {
    const { envelope } = buildRequest({ id: 'x', question: '🌊'.repeat(400), nowMs: NOW, timeZone: SGT });
    expect(parseEnvelope(envelope).ok).toBe(true);
    expect(envelope.payload.question.endsWith('🌊…')).toBe(true);
  });
});

describe('sharing', () => {
  const abort = () => Promise.reject(new DOMException('closed', 'AbortError'));
  const broken = () => Promise.reject(new DOMException('no', 'NotAllowedError'));

  afterEach(() => vi.unstubAllGlobals());

  it('says what happened, and stops when the owner closes the sheet', async () => {
    const copy = vi.fn(() => Promise.resolve());
    expect(await shareText('hello', { share: () => Promise.resolve(), copy })).toBe('shared');
    // Closing it was an answer. Copying anyway would overrule it.
    expect(await shareText('hello', { share: abort, copy })).toBe('cancelled');
    expect(copy).not.toHaveBeenCalled();
    expect(await shareText('hello', { share: broken, copy })).toBe('copied');
    expect(await shareText('hello', { copy })).toBe('copied');
    expect(await shareText('hello', { share: broken, copy: broken })).toBe('failed');
    expect(await shareText('hello', {})).toBe('failed');
    expect(await shareText('', { copy })).toBe('failed');
    expect(copy).toHaveBeenCalledTimes(2);
  });

  it('never claims more than it knows', () => {
    expect(Object.values(SHARE_WORDS).join(' ').toLowerCase()).not.toContain('sent');
  });

  it('works on a device with no share sheet, and on one with neither', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(await shareText('hello')).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('hello');
    vi.stubGlobal('navigator', {});
    expect(browserSharePort()).toEqual({});
    expect(await shareText('hello')).toBe('failed');
  });

  it('copies where the share sheet exists but will not take text', async () => {
    const share = vi.fn();
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { share, canShare: () => false, clipboard: { writeText } });
    expect(await shareText('hello')).toBe('copied');
    expect(share).not.toHaveBeenCalled();
  });
});
