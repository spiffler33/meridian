/**
 * What the receipt of a read note says, in one place, like `copy.ts` for the
 * rest of the sheet.
 *
 * Every line is made from structured values: a goal's own name, days, a count,
 * a mark. None is made by looking at what the note says, and the only words of
 * the note that appear are the ones it is quoted in. A miss is stated and not
 * commented on, and nothing here is pleased about anything.
 */

import { joinWords } from '../direction/text';
import { daysFrom, weekdayOf } from '../interpret/days';
import type { Aside, HabitEffect, Proposal, Question } from '../interpret/effects';
import type { When } from '../interpret/contract';
import type { Contradiction, Mark, Understood, Unread } from './contract';
import type { Line } from './understood';

// ============================================================================
// Days
// ============================================================================

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const DAYS_IN_WEEK = 7;

/** `today`, `yesterday`, `tomorrow`, `Monday` within the week either side, else `3 January`. */
export function dayWords(day: string, today: string): string {
  const away = daysFrom(today, day);
  if (away === 0) return 'today';
  if (away === -1) return 'yesterday';
  if (away === 1) return 'tomorrow';
  if (Math.abs(away) < DAYS_IN_WEEK) return weekdayOf(day);
  return `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
}

/** `Monday to today`, `28 to 30 December`. */
function stretchWords(first: string, last: string, today: string): string {
  const isDate = (day: string) => Math.abs(daysFrom(today, day)) >= DAYS_IN_WEEK;
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  const from = isDate(first) && isDate(last) && sameMonth ? String(Number(first.slice(8))) : dayWords(first, today);
  return `${from} to ${dayWords(last, today)}`;
}

/** The most separate days that are still easier read one by one. */
const FEW = 3;

/** `today`, `Monday to today`, `Monday, yesterday and today`, `5 days, Monday to today`. Days in order. */
export function daysWords(days: readonly string[], today: string): string {
  const [first] = days;
  const last = days[days.length - 1];
  if (first === undefined) return '';
  if (days.length === 1) return dayWords(first, today);
  const unbroken = days.length === daysFrom(first, last) + 1;
  const stretch = stretchWords(first, last, today);
  // Two days side by side are "yesterday and today", not a stretch.
  if (unbroken && days.length > 2) return stretch;
  return days.length <= FEW ? joinWords(days.map((day) => dayWords(day, today))) : `${days.length} days, ${stretch}`;
}

/** The same, where a sentence needs "on Monday" and not "on today". */
function onDay(day: string, today: string): string {
  const said = dayWords(day, today);
  return Math.abs(daysFrom(today, day)) <= 1 ? said : `on ${said}`;
}

const two = (count: number): string => String(count).padStart(2, '0');

/** `Monday`, `tomorrow 17:00`. */
function dueWords(day: string, minute: number | null, today: string): string {
  const said = dayWords(day, today);
  return minute === null ? said : `${said} ${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
}

// ============================================================================
// A habit
// ============================================================================

const NUMBER = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });

/** One of them, for the units that have a name for it. Any other is the owner's own word, printed as they wrote it. */
const ONE: Readonly<Record<string, string>> = { hours: 'hour', minutes: 'minute' };

function amountWords({ value, unit, quality }: NonNullable<HabitEffect['facts'][number]['amount']>): string {
  const noun = value === 1 && Object.hasOwn(ONE, unit) ? ONE[unit] : unit;
  return `${quality === 'estimated' ? 'about ' : ''}${NUMBER.format(value)} ${noun}`;
}

function timesWords(count: number): string {
  return count === 2 ? 'twice' : `${count} times`;
}

/** What one line says under its habit's name: `8 hours · today`, `not done · yesterday`, `none · Monday to today`. */
export function detailWords(effect: HabitEffect, today: string): string {
  const { counted, state, facts, days, already } = effect;
  const [{ amount, times }] = facts;
  const parts: string[] = [];
  if (state === 'missed') {
    parts.push(counted === 'ceiling' ? 'none' : 'not done');
  } else {
    if (amount !== undefined) parts.push(amountWords(amount));
    if (times !== undefined && times > 1) parts.push(timesWords(times));
    if (counted === 'ceiling' && parts.length === 0) parts.push('it happened');
  }
  parts.push(daysWords(days, today));
  // Not beside a figure: that can be another one than the day was checked off with.
  if (already && amount === undefined) parts.push('already checked, counted once');
  return parts.join(' · ');
}

/** The mark in words, for whoever does not see it. Where the line already says it, nothing. */
export const MARK_WORDS: Readonly<Record<Mark, string | null>> = {
  check: 'Checked off',
  noted: 'On record',
  miss: null,
};

/** What a line that is only offered would do. A day something was not done is not checked off, it is recorded. */
export function offerWords({ counted, state }: HabitEffect): string {
  return state === 'done' && counted !== 'ceiling' ? 'Check off' : 'Record';
}

// ============================================================================
// The one question
// ============================================================================

const titles = (effects: readonly HabitEffect[]): string => joinWords([...new Set(effects.map((one) => one.title))]);

/** What is being asked. */
export function questionWords(question: Question, today: string): string {
  if (question.kind === 'contradiction') return contradictionWords(question, today);
  if (question.choices.length > 1) return 'Which was it?';
  const [only] = question.choices;
  return only.state === 'done' ? `Was that ${only.title}?` : `${only.title}: ${detailWords(only, today)}?`;
}

function contradictionWords({ claims }: Contradiction, today: string): string {
  const days = [...new Set(claims.flatMap((one) => one.days))].sort();
  const many = claims.length > 1;
  const standing = claims.some((one) => one.counted === 'ceiling') ? 'on record' : 'checked off';
  return `${titles(claims)} ${many ? 'are' : 'is'} already ${standing} for ${daysWords(days, today)}. The note says ${many ? 'they' : 'it'} did not happen.`;
}

/** The answers that change something, each with the id it is given by. */
export function answersTo(question: Question, today: string): { id: string; label: string }[] {
  if (question.kind === 'contradiction') {
    return [{ id: MISSED, label: question.claims.length > 1 ? 'They did not happen' : 'It did not happen' }];
  }
  const [only, ...others] = question.choices;
  // With its figure, where there is one: a yes is to that as well.
  if (others.length === 0) return [{ id: only.id, label: `Yes, ${only.state === 'done' ? detailWords(only, today) : daysWords(only.days, today)}` }];
  const sameDays = question.choices.every((one) => one.days.join() === only.days.join());
  return question.choices.map((one) => ({ id: one.id, label: sameDays ? one.title : `${one.title}, ${daysWords(one.days, today)}` }));
}

/** The answer that the note is right and the record is not. */
export const MISSED = 'missed';

/** The answer that changes nothing. */
export function leaveWords(question: Question): string {
  if (question.kind === 'contradiction') return question.claims.length > 1 ? 'Leave them' : 'Leave it';
  return question.choices.length > 1 ? 'None of these' : 'No';
}

/** The answer, as the line it became. */
export function answeredWords(question: Question, chose: string | null, today: string): { title: string; detail: string } {
  if (question.kind === 'contradiction') {
    const days = [...new Set(question.claims.flatMap((one) => one.days))].sort();
    const none = question.claims.every((one) => one.counted === 'ceiling');
    return { title: titles(question.claims), detail: `${none ? 'none' : 'not done'} · ${daysWords(days, today)}` };
  }
  const picked = question.choices.find((one) => one.id === chose) ?? question.choices[0];
  return { title: picked.title, detail: detailWords(picked, today) };
}

// ============================================================================
// What is not a habit check
// ============================================================================

export type ProposalWords = {
  title: string;
  detail: string;
  /** The control that does it, or null where it is done by choosing one of several. */
  act: string | null;
};

const EFFECTS: Readonly<Record<Extract<Proposal, { kind: 'context' }>['context']['effect'], string>> = {
  protect: 'keep the time for it',
  emphasise: 'lean toward it',
  ease: 'expect less for a while',
};

export function proposalWords(proposal: Proposal, { labels }: Pick<Understood, 'labels'>, today: string): ProposalWords {
  switch (proposal.kind) {
    case 'morning': {
      const { day, whole, parts } = proposal;
      const what = whole ? 'all of it' : joinWords(parts.map((part) => part.label));
      return { title: `${labels.work} morning`, detail: `${what} · ${dayWords(day, today)}`, act: 'Mark covered' };
    }
    case 'context': {
      const { label, from, to, areas, effect } = proposal.context;
      const when = to === null ? `from ${dayWords(from, today)}` : from === to ? dayWords(from, today) : `${dayWords(from, today)} to ${dayWords(to, today)}`;
      const where = joinWords(areas.map((area) => labels[area]));
      return { title: label, detail: [when, where, EFFECTS[effect]].filter((part) => part.length > 0).join(' · '), act: 'Add' };
    }
    case 'commitment': {
      const { change, title, dueDay, dueMinute, wording } = proposal.commitment;
      const due = dueDay === null ? null : dueWords(dueDay, dueMinute, today);
      if (change === 'new') return { title, detail: due === null ? 'something to do' : `something to do, due ${due}`, act: 'Add' };
      const asked = change === 'finished' ? 'Something finished?' : `Something moved to ${due}?`;
      return { title: asked, detail: `“${wording}”`, act: null };
    }
  }
}

/** A proposal that has been carried out, as the line it became. */
export function carriedOutWords(
  proposal: Proposal,
  ref: string | null,
  understood: Pick<Understood, 'labels'>,
  today: string
): { title: string; detail: string } {
  if (proposal.kind === 'commitment' && proposal.commitment.change !== 'new') {
    const { change, title: called, dueDay, dueMinute } = proposal.commitment;
    const title = proposal.choices.find((choice) => choice.ref === ref)?.title ?? called;
    return { title, detail: change === 'finished' || dueDay === null ? 'done' : `moved to ${dueWords(dueDay, dueMinute, today)}` };
  }
  const { title, detail } = proposalWords(proposal, understood, today);
  return { title, detail };
}

// ============================================================================
// What was left alone, and why
// ============================================================================

function planWords(title: string, when: When, today: string): string {
  const day = when.extent === 'unstated' ? '' : ` ${onDay(when.extent === 'day' ? when.day : when.from, today)}`;
  return `${title}${day} is a plan, so it is not checked off.`;
}

export function asideWords(aside: Aside, today: string): string {
  switch (aside.kind) {
    case 'plan':
      return planWords(aside.title, aside.when, today);
    case 'no-day':
      return `No day was said for ${aside.title}, so nothing was recorded.`;
    case 'already':
      return `${aside.title} was already checked off for ${daysWords(aside.days, today)}.`;
    case 'unsure':
      return `“${aside.wording}” was not clear enough to record.`;
    case 'unusable':
      return aside.contradicted
        ? 'Part of it seemed to say two different things, so that part was left alone.'
        : 'Part of the answer could not be used, so nothing was recorded from that part.';
  }
}

// ============================================================================
// The line above it all
// ============================================================================

export const READING_TEXT = 'Reading the note.';

/**
 * How things stand once the answer is in: who read it, and what the owner can
 * do about it. It goes by what is recorded now, so it does not go on saying
 * "nothing yet" above something the owner has just checked off.
 */
export function readWords({ by, stored }: Pick<Understood, 'by' | 'stored'>, lines: readonly Line[]): string {
  const said = (rest: string): string => `Read by ${by}. ${rest}`;
  if (lines.length === 0) return said('Nothing in it to check off.');
  if (lines.some((line) => line.standing === 'done')) return said('Undo what is not right.');
  return said(
    stored
      ? 'Nothing is recorded yet.'
      : 'This device could not record it just now, so nothing was changed. Each line can be tried again.'
  );
}

const SAVED = 'The note is saved.';

/** Why it was not read. The note comes out of every one of them whole. */
export const UNREAD_TEXT: Readonly<Record<Exclude<Unread, 'off'>, string>> = {
  offline: `There is no connection, so the note was not read. ${SAVED}`,
  key: `The key was refused, so the note was not read. Check it in Settings. ${SAVED}`,
  credit: `The account behind the key has no credit left, so the note was not read. ${SAVED}`,
  busy: `The service is turning requests away for the moment. ${SAVED}`,
  failed: `The answer did not come back. ${SAVED}`,
  unusable: `What came back could not be used, so nothing was changed. ${SAVED}`,
  'too-long': `The note is longer than one that can be read for you. ${SAVED}`,
  changed: 'The note has changed since it was sent, so the answer was set aside.',
};

/** Whether asking again could end differently. The same words are still too long, and the old ones are still gone. */
export function canReadAgain(why: Unread): boolean {
  return why !== 'too-long' && why !== 'changed' && why !== 'off';
}

/** What a line says when it was not done. */
export const NOT_DONE_TEXT = 'Not done, and nothing was changed. Try again.';
