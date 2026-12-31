/**
 * "Why now?" — one sentence of real ground, and the records under it.
 *
 * It describes; it never encourages. The sentence is written from the
 * projection it was handed, so what it explains is always what is on the
 * screen, and every number in it is one somebody recorded or the difference
 * between two of them.
 */

import { dueLabel, fitOf, isDue, isPast, needMs, timeWords } from './commitments';
import { contextRef, nameOf, openContextLastDay, throughDay } from './contexts';
import { goalRef } from './goals';
import { calendarNote, roomMs } from './horizon';
import { morningCoverage } from './lights';
import { labelOf, readMoment } from './moment';
import type { Moment } from './moment';
import { explainRef } from './refs';
import { capitalise, dayLabel, joinWords, midSentence, spokenMinutes, titleOf } from './text';
import { MINUTE_MS, clockLabel, minuteLabel } from './time';
import type { Commitment, Context, Direction, Explanation, Goal, NowProjection, ProjectionInput } from './types';

type Ground = { reason: string; confidence: Explanation['confidence']; restsOnCalendar: boolean };

export function explain(input: ProjectionInput, projection: NowProjection): Explanation {
  const moment = readMoment(input);
  const { reason, confidence, restsOnCalendar } = groundOf(moment, projection);
  const note = restsOnCalendar ? calendarNote(input.calendar, moment.nowMs, moment.today, moment.zone) : null;
  return {
    reason,
    confidence,
    refs: projection.direction.reasonRefs.flatMap(ref => explainRef(moment, ref) ?? []),
    influences: projection.influences.flatMap(id => {
      const context = input.profile.contexts.find(item => item.id === id);
      return context === undefined ? [] : [influenceOf(context)];
    }),
    ...(note === null ? {} : { calendarNote: note }),
  };
}

function influenceOf(context: Context): Explanation['influences'][number] {
  const through = throughDay(context);
  return {
    contextId: context.id,
    label: nameOf(context),
    ...(through === null ? {} : { through: dayLabel(through) }),
    source: context.provenance.source,
  };
}

// ============================================================================
// The ground
// ============================================================================

function groundOf(moment: Moment, projection: NowProjection): Ground {
  const { direction } = projection;
  switch (direction.kind) {
    case 'commitment':
      return {
        reason: commitmentReason(moment, commitmentOf(moment, direction)),
        confidence: 'verified',
        restsOnCalendar: true,
      };
    case 'conflict':
      return { reason: conflictReason(moment, direction), confidence: 'verified', restsOnCalendar: true };
    case 'intention':
      return intentionGround(moment, direction);
    case 'open':
      return openGround(moment, direction);
    case 'unknown':
      return unknownGround(moment);
  }
}

function commitmentOf(moment: Moment, direction: Direction): Commitment | undefined {
  return moment.commitments.find(item => item.ref === (direction.actionRef ?? direction.reasonRefs[0]));
}

function intentionGround(moment: Moment, direction: Direction): Ground {
  const [ref] = direction.reasonRefs;
  const context = moment.profile.contexts.find(item => contextRef(item.id) === ref);
  if (context !== undefined) return { reason: contextReason(moment, context), confidence: 'broad', restsOnCalendar: false };

  const goal = moment.profile.goals.find(item => goalRef(item.id) === ref);
  if (goal !== undefined) return { reason: goalReason(moment, goal, direction.reasonRefs), confidence: 'broad', restsOnCalendar: true };

  const anchor = moment.horizon.later.find(item => item.ref === ref);
  if (anchor !== undefined) {
    const until = anchor.endMs === undefined ? 'now' : `until ${clockLabel(anchor.endMs, moment.zone)}`;
    return { reason: `It is on the calendar ${until}.`, confidence: 'verified', restsOnCalendar: true };
  }
  return morningGround(moment);
}

// ============================================================================
// Commitments
// ============================================================================

function commitmentReason(moment: Moment, item: Commitment | undefined): string {
  if (item === undefined) return 'It is recorded as an open commitment.';
  const due = dueClause(moment, item);
  const clauses = item.pinned ? ['you pinned it', due] : [due, fitClause(moment, item)];
  const known = clauses.filter((clause): clause is string => clause !== undefined);
  return known.length === 0 ? 'It is recorded as an open commitment.' : `${capitalise(known.join(', and '))}.`;
}

function dueClause(moment: Moment, item: Commitment): string | undefined {
  const due = dueLabel(moment, item);
  if (due === undefined) return undefined;
  if (isPast(moment, item)) return `it ${midSentence(due)}${item.isEvent ? '' : ' and is still open'}`;
  if (item.isEvent || item.dueMs !== undefined) return `it is ${midSentence(due)}`;
  return `it is ${midSentence(due)}, with no time recorded`;
}

/** Whether the recorded minutes fit, said only where there is something to measure them against. */
function fitClause(moment: Moment, item: Commitment): string | undefined {
  const fit = fitOf(moment, item);
  if (fit === null || item.estimateMin === undefined) return undefined;
  const minutes = `its ${spokenMinutes(item.estimateMin)}`;
  const { anchor, ongoing, reliable } = moment.horizon;
  const ahead = item.dueMs !== undefined && !isPast(moment, item);
  switch (fit.kind) {
    case 'late':
      return `${minutes} would run past that`;
    case 'fits':
      if (anchor !== undefined) return `${minutes} fit before ${titleOf(anchor)} at ${clockLabel(anchor.startMs, moment.zone)}`;
      return ahead && reliable ? `${minutes} fit before then` : undefined;
    case 'before':
      return `${minutes} will not fit before ${titleOf(fit.anchor)}`;
    case 'after':
      return `${minutes} fit after ${titleOf(fit.anchor)}${ongoing ? '' : ', not before'}`;
    case 'missed':
      return `${minutes} will not fit after ${titleOf(fit.anchor)}`;
  }
}

function conflictReason(moment: Moment, direction: Direction): string {
  const refs = (direction.choices ?? []).map(choice => choice.ref);
  const items = moment.commitments.filter(item => refs.includes(item.ref));
  const contexts = moment.profile.contexts.filter(item => refs.includes(contextRef(item.id)));

  if (items.length === 2) {
    const later = Math.max(...items.map(item => item.dueMs ?? 0));
    const need = items.reduce((sum, item) => sum + needMs(item), 0);
    const room = Math.floor(roomMs(moment.nowMs, later, moment.horizon.taken) / MINUTE_MS);
    // Without a calendar to go by, what is left is a ceiling and is called one.
    const left = `${moment.horizon.reliable ? '' : 'at most '}${spokenMinutes(room)}`;
    return `Together they need ${spokenMinutes(need / MINUTE_MS)}, with ${left} left before ${timeWords(moment, later)}.`;
  }
  if (items.length === 1 && contexts.length === 1) {
    const due = midSentence(dueLabel(moment, items[0]) ?? '');
    return `One is ${due}, and this time is fixed for the other.`;
  }
  return 'You fixed this time for both.';
}

// ============================================================================
// What the owner asked for
// ============================================================================

const ASKED: Readonly<Record<Context['effect'], string>> = {
  protect: 'You set this time aside',
  emphasise: 'You asked to lean this way',
  ease: 'You asked for less here',
};

function contextReason(moment: Moment, context: Context): string {
  const { window } = context;
  const hours = window === undefined ? '' : ` from ${minuteLabel(window.startMin)} to ${minuteLabel(window.endMin)}`;
  const asked = `${ASKED[context.effect]}${hours}`;
  const through = throughDay(context);
  if (through !== null) return `${asked}${hours.length > 0 ? ',' : ''} through ${dayLabel(through)}.`;
  const last = openContextLastDay(context, moment.preferences, moment.zone);
  return last === null ? `${asked}, until you end it.` : `${asked}, with no end date; it fades after ${dayLabel(last)}.`;
}

/** Whose words these are, and what else they said that points at them now. */
function goalReason(moment: Moment, goal: Goal, refs: readonly string[]): string {
  const area = labelOf(moment.preferences, goal.area);
  if (moment.reports.some(report => refs.includes(report.ref))) return `You asked for attention to ${area}, and named this for it.`;
  const leaning = moment.contexts.find(active => refs.includes(active.ref));
  if (leaning !== undefined) return `${nameOf(leaning.context)} leans toward ${area}, and you named this for it.`;

  const { window } = goal;
  if (window !== undefined) return `You named this for ${area}, from ${minuteLabel(window.startMin)} to ${minuteLabel(window.endMin)}.`;
  const room = roomClause(moment);
  return `You named this for ${area}${room === undefined ? '' : `, and ${room}`}.`;
}

function morningGround(moment: Moment): Ground {
  const lens = moment.preferences.workMorning;
  const { done } = morningCoverage(moment);
  const until = lens === null ? '' : ` until ${minuteLabel(lens.window.endMin)}`;
  const covered = done.length === 0 ? '' : `, with ${joinWords(done.map(part => part.label.trim()))} already covered`;
  return {
    reason: `Your work morning runs${until}${covered}.`,
    confidence: done.length === 0 ? 'broad' : 'reported',
    restsOnCalendar: false,
  };
}

// ============================================================================
// Room, or not knowing
// ============================================================================

function openGround(moment: Moment, direction: Direction): Ground {
  // A date that has gone by does not take the sky, but "nothing is due" would
  // not be true beside a light that says otherwise.
  const nothingDue = !moment.commitments.some(item => item.status === 'open' && isDue(moment, item));
  const clauses = [nothingDue ? 'nothing is due' : undefined, roomClause(moment)].filter(clause => clause !== undefined);
  // What released the time counts too: a morning is covered because the owner said so.
  const reported = moment.reports.some(report => direction.reasonRefs.includes(report.ref));
  return {
    reason: clauses.length === 0 ? 'Nothing is fixed for this time.' : `${capitalise(clauses.join(', and '))}.`,
    confidence: reported ? 'reported' : 'verified',
    restsOnCalendar: true,
  };
}

/** What a current calendar says about the time ahead. An empty one is left to the note beside the reason. */
function roomClause(moment: Moment): string | undefined {
  const { anchor, empty } = moment.horizon;
  if (anchor !== undefined) return `nothing is on the calendar before ${titleOf(anchor)} at ${clockLabel(anchor.startMs, moment.zone)}`;
  return empty ? undefined : 'nothing else is on the calendar today';
}

/**
 * Not knowing, said plainly — and never in the same breath as its opposite.
 *
 * A context that only leans or eases can be in force while the direction is
 * still unknown: with no calendar to rest on it steers nothing. It is listed
 * under the reason all the same, so "Nothing is recorded for this moment."
 * directly above it read as a contradiction. The sentence names what is in
 * force first, and then says what is true of everything else.
 */
function unknownGround(moment: Moment): Ground {
  const { covering, ongoing, reliable } = moment.horizon;
  const names = moment.contexts.map(active => nameOf(active.context));
  const nothing =
    names.length === 0
      ? 'Nothing is recorded for this moment.'
      : `${joinWords(names)} ${names.length === 1 ? 'is' : 'are'} in force, and nothing else is recorded for this moment.`;
  return {
    reason:
      covering !== undefined && !ongoing && reliable ? `${titleOf({ title: covering })} is on the calendar all day.` : nothing,
    confidence: 'none',
    restsOnCalendar: true,
  };
}
