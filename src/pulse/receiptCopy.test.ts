/**
 * The words on a receipt, from the values they are made of.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { DEFAULT_AREA_LABELS } from '../direction/types';
import type { HabitEffect, Proposal, Question } from '../interpret/effects';
import { dayAfter } from '../interpret/days';
import {
  answeredWords,
  answersTo,
  asideWords,
  canReadAgain,
  carriedOutWords,
  daysWords,
  dayWords,
  detailWords,
  leaveWords,
  MISSED,
  offerWords,
  proposalWords,
  questionWords,
  readWords,
  UNREAD_TEXT,
} from './receiptCopy';
import type { Line } from './understood';

/** A Thursday. */
const TODAY = '2027-01-14';
const YESTERDAY = '2027-01-13';
const MONDAY = '2027-01-11';
const labels = { labels: { ...DEFAULT_AREA_LABELS, work: 'Boatyard' } };

function effect(over: Partial<HabitEffect> = {}, fact: Partial<HabitEffect['facts'][number]> = {}): HabitEffect {
  const { goalId = 'swim', state = 'done', days = [TODAY] } = over;
  return {
    id: `habit:${goalId}:${days[0]}`,
    goalId,
    area: 'health',
    title: 'Swim',
    counted: 'target',
    state,
    days,
    facts: days.map((day) => ({ goalId, day, state, ...fact })),
    already: false,
    wording: 'swam',
    ...over,
  };
}

describe('days', () => {
  it.each([
    [TODAY, 'today'],
    [YESTERDAY, 'yesterday'],
    ['2027-01-15', 'tomorrow'],
    [MONDAY, 'Monday'],
    ['2027-01-08', 'Friday'],
    ['2027-01-20', 'Wednesday'],
    ['2027-01-07', '7 January'],
    ['2026-12-28', '28 December'],
  ])('%s is %s', (day, words) => {
    expect(dayWords(day, TODAY)).toBe(words);
  });

  it('are a stretch when none is missing, a list when a few are, and a count when many are', () => {
    expect(daysWords([TODAY], TODAY)).toBe('today');
    expect(daysWords([YESTERDAY, TODAY], TODAY)).toBe('yesterday and today');
    expect(daysWords([MONDAY, '2027-01-12', YESTERDAY, TODAY], TODAY)).toBe('Monday to today');
    expect(daysWords([MONDAY, YESTERDAY, TODAY], TODAY)).toBe('Monday, yesterday and today');
    expect(daysWords([MONDAY, '2027-01-12', YESTERDAY, '2027-01-15'], TODAY)).toBe('4 days, Monday to tomorrow');
    expect(daysWords(['2026-12-28', '2026-12-29', '2026-12-30'], TODAY)).toBe('28 to 30 December');
    expect(daysWords(['2026-12-31', '2027-01-01', '2027-01-02'], TODAY)).toBe('31 December to 2 January');
  });
});

describe('a line', () => {
  it('says how much, how often and when, and only what was said', () => {
    expect(detailWords(effect(), TODAY)).toBe('today');
    expect(detailWords(effect({}, { times: 1 }), TODAY)).toBe('today');
    expect(detailWords(effect({}, { times: 2 }), TODAY)).toBe('twice · today');
    expect(detailWords(effect({}, { times: 3 }), TODAY)).toBe('3 times · today');
    expect(detailWords(effect({}, { amount: { value: 8, unit: 'hours', quality: 'stated' } }), TODAY)).toBe('8 hours · today');
    expect(detailWords(effect({}, { amount: { value: 1, unit: 'hours', quality: 'stated' } }), TODAY)).toBe('1 hour · today');
    expect(detailWords(effect({}, { amount: { value: 2150.25, unit: 'fathoms', quality: 'estimated' } }), TODAY)).toBe('about 2,150.3 fathoms · today');
    expect(detailWords(effect({ already: true }), TODAY)).toBe('today · already checked, counted once');
  });

  it('says a miss as a miss, and a ceiling’s clear days as none', () => {
    expect(detailWords(effect({ state: 'missed' }), TODAY)).toBe('not done · today');
    const ceiling = { counted: 'ceiling' as const, title: 'Sweets' };
    expect(detailWords(effect({ ...ceiling, state: 'missed', days: [MONDAY, '2027-01-12', YESTERDAY, TODAY] }), TODAY)).toBe('none · Monday to today');
    expect(detailWords(effect(ceiling), TODAY)).toBe('it happened · today');
    expect(detailWords(effect(ceiling, { times: 2 }), TODAY)).toBe('twice · today');
  });

  it('offers to check off what was done, and to record everything else', () => {
    expect(offerWords(effect())).toBe('Check off');
    expect(offerWords(effect({ state: 'missed' }))).toBe('Record');
    expect(offerWords(effect({ counted: 'ceiling' }))).toBe('Record');
    expect(offerWords(effect({ counted: 'ceiling', state: 'missed' }))).toBe('Record');
  });
});

describe('the one question', () => {
  const walk = effect({ goalId: 'walk', title: 'Walk' });
  const which = (...choices: HabitEffect[]): Question => ({ kind: 'which', choices, wording: 'out on the water' });

  it('is yes or no about one habit, and says which day a yes is for', () => {
    expect(questionWords(which(effect()), TODAY)).toBe('Was that Swim?');
    expect(answersTo(which(effect({ days: [YESTERDAY] })), TODAY)).toEqual([{ id: `habit:swim:${YESTERDAY}`, label: 'Yes, yesterday' }]);
    expect(leaveWords(which(effect()))).toBe('No');
    expect(questionWords(which(effect({ counted: 'ceiling', title: 'Sweets', state: 'missed' })), TODAY)).toBe('Sweets: none · today?');
  });

  it('is a choice between several, with their days where those differ', () => {
    expect(questionWords(which(effect(), walk), TODAY)).toBe('Which was it?');
    expect(answersTo(which(effect(), walk), TODAY).map((one) => one.label)).toEqual(['Swim', 'Walk']);
    expect(answersTo(which(effect({ days: [YESTERDAY, TODAY] }), walk), TODAY).map((one) => one.label)).toEqual(['Swim, yesterday and today', 'Walk, today']);
    expect(leaveWords(which(effect(), walk))).toBe('None of these');
    expect(answeredWords(which(effect(), walk), walk.id, TODAY)).toEqual({ title: 'Walk', detail: 'today' });
  });

  it('puts the record and the note side by side when they disagree, and takes neither side', () => {
    const missed = (over: Partial<HabitEffect>) => effect({ state: 'missed', ...over });
    const one: Question = { kind: 'contradiction', claims: [missed({})], against: [], wording: 'no swim' };
    expect(questionWords(one, TODAY)).toBe('Swim is already checked off for today. The note says it did not happen.');
    expect(answersTo(one, TODAY)).toEqual([{ id: MISSED, label: 'It did not happen' }]);
    expect(leaveWords(one)).toBe('Leave it');
    const both: Question = { ...one, claims: [missed({}), missed({ goalId: 'walk', title: 'Walk', days: [YESTERDAY] })] };
    expect(questionWords(both, TODAY)).toBe('Swim and Walk are already checked off for yesterday and today. The note says they did not happen.');
    expect(answeredWords(both, MISSED, TODAY)).toEqual({ title: 'Swim and Walk', detail: 'not done · yesterday and today' });
    const ceiling: Question = { ...one, claims: [missed({ counted: 'ceiling', title: 'Sweets' })] };
    expect(questionWords(ceiling, TODAY)).toBe('Sweets is already on record for today. The note says it did not happen.');
  });
});

describe('what needs a yes of its own', () => {
  const words = (proposal: Proposal) => proposalWords(proposal, labels, TODAY);

  it('says a morning by the area’s own name, whole or by its parts', () => {
    const parts = [{ id: 'orders', label: 'Answer the orders' }, { id: 'yard', label: 'Open the yard' }];
    const morning = { kind: 'morning' as const, id: 'm', day: TODAY, wording: 'x' };
    expect(words({ ...morning, parts: [], whole: true })).toEqual({ title: 'Boatyard morning', detail: 'all of it · today', act: 'Mark covered' });
    expect(words({ ...morning, day: YESTERDAY, parts, whole: false }).detail).toBe('Answer the orders and Open the yard · yesterday');
  });

  it('says a stretch of days with what it asks for', () => {
    const context = { label: 'Visitors', from: TODAY, to: '2027-01-18', areas: ['family' as const], effect: 'protect' as const, wording: 'x' };
    expect(words({ kind: 'context', id: 'c', context })).toEqual({ title: 'Visitors', detail: 'today to Monday · Family · keep the time for it', act: 'Add' });
    expect(words({ kind: 'context', id: 'c', context: { ...context, to: null, areas: [], effect: 'ease' } }).detail).toBe('from today · expect less for a while');
    expect(words({ kind: 'context', id: 'c', context: { ...context, to: TODAY } }).detail).toBe('today · Family · keep the time for it');
  });

  it('says what would happen to something undertaken, and what did', () => {
    const choices = [{ ref: 'tower:survey', title: 'Harbour survey', movable: true }];
    const about = (over: object, offered = choices): Proposal => ({
      kind: 'commitment',
      id: 'k',
      commitment: { change: 'finished', title: 'the survey', dueDay: null, dueMinute: null, wording: 'signed it off', ...over },
      choices: offered,
    });
    const added = about({ change: 'new', title: 'Return the oar', dueDay: '2027-01-18', dueMinute: 17 * 60 }, []);
    expect(words(added)).toEqual({ title: 'Return the oar', detail: 'something to do, due Monday 17:00', act: 'Add' });
    expect(words(about({ change: 'new' }, [])).detail).toBe('something to do');
    expect(words(about({}))).toEqual({ title: 'Something finished?', detail: '“signed it off”', act: null });
    const moved = about({ change: 'moved', dueDay: dayAfter(TODAY, 1), dueMinute: 9 * 60 + 5 });
    expect(words(moved).title).toBe('Something moved to tomorrow 09:05?');
    expect(carriedOutWords(about({}), 'tower:survey', labels, TODAY)).toEqual({ title: 'Harbour survey', detail: 'done' });
    expect(carriedOutWords(moved, 'tower:survey', labels, TODAY)).toEqual({ title: 'Harbour survey', detail: 'moved to tomorrow 09:05' });
    expect(carriedOutWords(added, null, labels, TODAY)).toEqual({ title: 'Return the oar', detail: 'something to do, due Monday 17:00' });
  });
});

describe('what was left alone', () => {
  it('says why, in one sentence each', () => {
    expect(asideWords({ kind: 'plan', title: 'Swim', when: { extent: 'day', day: '2027-01-15' } }, TODAY)).toBe('Swim tomorrow is a plan, so it is not checked off.');
    expect(asideWords({ kind: 'plan', title: 'Swim', when: { extent: 'day', day: '2027-01-18' } }, TODAY)).toBe('Swim on Monday is a plan, so it is not checked off.');
    expect(asideWords({ kind: 'plan', title: 'Swim', when: { extent: 'unstated' } }, TODAY)).toBe('Swim is a plan, so it is not checked off.');
    expect(asideWords({ kind: 'no-day', title: 'Swim' }, TODAY)).toBe('No day was said for Swim, so nothing was recorded.');
    expect(asideWords({ kind: 'already', title: 'Swim', days: [TODAY] }, TODAY)).toBe('Swim was already checked off for today.');
    expect(asideWords({ kind: 'unsure', wording: 'feel rested' }, TODAY)).toBe('“feel rested” was not clear enough to record.');
    for (const contradicted of [true, false]) expect(asideWords({ kind: 'unusable', contradicted }, TODAY)).toMatch(/^Part of/);
  });
});

describe('the line above it all', () => {
  const line = (standing: Line['standing']): Line => ({ standing, busy: false, failed: false, mark: null, chose: null, undoable: false });
  const words = (lines: Line[], stored = true) => readWords({ by: 'a stand-in', stored }, lines);

  it('goes by what is recorded now', () => {
    expect(words([])).toBe('Read by a stand-in. Nothing in it to check off.');
    expect(words([line('offered'), line('declined')])).toBe('Read by a stand-in. Nothing is recorded yet.');
    expect(words([line('offered'), line('done')])).toBe('Read by a stand-in. Undo what is not right.');
    expect(words([line('offered')], false)).toMatch(/could not record it/);
    expect(words([line('offered'), line('done')], false)).toBe('Read by a stand-in. Undo what is not right.');
  });

  it('says of every failure what became of the note', () => {
    for (const [why, text] of Object.entries(UNREAD_TEXT)) {
      if (why !== 'changed') expect(text).toContain('The note is saved.');
      expect(text).not.toMatch(/!|sorry|oops/i);
    }
  });

  it('offers to ask again only where that could end differently', () => {
    const again = (['offline', 'key', 'credit', 'busy', 'failed', 'unusable', 'too-long', 'changed', 'off'] as const).filter(canReadAgain);
    expect(again).toEqual(['offline', 'key', 'credit', 'busy', 'failed', 'unusable']);
  });
});
