/**
 * Refs as an explanation shows them: a label, the local day it belongs to, and
 * how it is known. Every one is a route back to the record it came from.
 */

import { contextRef, nameOf } from './contexts';
import { goalRef } from './goals';
import type { DatedFact, DatedReport, Moment } from './moment';
import { titleOf } from './text';
import { localDay } from './time';
import type { Anchor, Commitment, Context, EvidenceKind, ExplainedRef, Goal, Stance } from './types';

/** An explicit report in words, when the owner added none of their own. */
export const STANCE_WORDS: Readonly<Record<Stance, string>> = {
  ease: 'Reported ease',
  strain: 'Reported strain',
  attention: 'Asked for attention',
  enough: 'Reported enough',
  rest: 'Reported rest',
};

const KIND_WORDS: Readonly<Record<EvidenceKind, string>> = {
  confirmed: 'Marked done',
  reported: 'Noted',
  planned: 'Planned',
  estimated: 'Estimated',
  corrected: 'Corrected',
};

/** A ref from a direction or a light, resolved, or null when nothing in the input answers to it. */
export function explainRef(moment: Moment, ref: string): ExplainedRef | null {
  const open = moment.commitments.find(item => item.ref === ref && item.status !== 'done');
  if (open !== undefined) return fromCommitment(moment, open);
  const anchor = moment.horizon.later.find(item => item.ref === ref);
  if (anchor !== undefined) return fromAnchor(moment, anchor);
  const report = moment.reports.find(item => item.ref === ref);
  if (report !== undefined) return fromReport(moment, report);
  const fact = moment.facts.find(item => item.ref === ref);
  if (fact !== undefined) return fromFact(moment, fact);
  const context = moment.profile.contexts.find(item => contextRef(item.id) === ref);
  if (context !== undefined) return fromContext(context);
  const goal = moment.profile.goals.find(item => goalRef(item.id) === ref);
  return goal === undefined ? null : fromGoal(moment, goal);
}

export function fromFact(moment: Moment, fact: DatedFact): ExplainedRef {
  const report = moment.reports.find(item => item.ref === fact.ref);
  if (report !== undefined) return { ...fromReport(moment, report), kind: fact.kind };
  return { ref: fact.ref, label: spoken(fact.label) ?? KIND_WORDS[fact.kind], day: fact.day, kind: fact.kind };
}

function fromReport(moment: Moment, report: DatedReport): ExplainedRef {
  return { ref: report.ref, label: spoken(report.label) ?? reportWords(moment, report), day: report.day, kind: report.kind };
}

/** What an explicit report says when the owner added no words of their own. */
function reportWords(moment: Moment, report: DatedReport): string {
  if (report.stance !== undefined) return STANCE_WORDS[report.stance];
  const part = moment.preferences.workMorning?.parts.find(item => item.id === report.morningPart);
  return part === undefined ? 'Work morning covered' : `${part.label.trim()} covered`;
}

/** A commitment belongs to the day it is due, or to today when it has no date. */
export function fromCommitment(moment: Moment, item: Commitment): ExplainedRef {
  const day = item.dueMs !== undefined ? localDay(item.dueMs, moment.zone) : (item.dueDay ?? moment.today);
  return { ref: item.ref, label: titleOf(item), day, kind: 'commitment' };
}

function fromAnchor(moment: Moment, anchor: Anchor): ExplainedRef {
  return { ref: anchor.ref, label: titleOf(anchor), day: localDay(anchor.startMs, moment.zone), kind: 'anchor' };
}

function fromContext(context: Context): ExplainedRef {
  return { ref: contextRef(context.id), label: nameOf(context), day: context.startDay, kind: 'context' };
}

function fromGoal(moment: Moment, goal: Goal): ExplainedRef {
  const { atMs } = goal.provenance;
  const day = Number.isFinite(atMs) ? localDay(atMs, moment.zone) : moment.today;
  return { ref: goalRef(goal.id), label: goal.text.trim(), day, kind: 'goal' };
}

function spoken(label: string | undefined): string | undefined {
  const text = label?.trim() ?? '';
  return text.length > 0 ? text : undefined;
}
