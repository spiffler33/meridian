/**
 * The few words the detail sheets own: names for the kinds of thing a fact can
 * be, and a local day written the way it is spoken.
 *
 * Everything else on these sheets is the model's own text. Nothing here reads
 * that text, and nothing here decides anything: each function is a table from
 * one closed set of values to a phrase.
 */

import type { DayCell, ExplainedRef, Explanation, Provenance } from '../direction/types';
import { formatShortDate, getDayOfWeek } from '../utils/dates';

const KIND: Readonly<Record<ExplainedRef['kind'], string>> = {
  confirmed: 'confirmed',
  reported: 'reported',
  planned: 'planned',
  estimated: 'estimated',
  corrected: 'corrected',
  commitment: 'commitment',
  context: 'context',
  goal: 'goal',
  anchor: 'on the calendar',
};

export function kindWords(kind: ExplainedRef['kind']): string {
  return KIND[kind];
}

const CONFIDENCE: Readonly<Record<Explanation['confidence'], string>> = {
  verified: 'This rests on something confirmed.',
  reported: 'This rests on what you reported.',
  broad: 'A broad direction, not a specific commitment.',
  none: 'Not enough is recorded to say more.',
};

export function confidenceWords(confidence: Explanation['confidence']): string {
  return CONFIDENCE[confidence];
}

const SOURCE: Readonly<Record<Provenance['source'], string>> = {
  direction: 'set in Direction',
  pulse: 'from a Pulse',
  import: 'imported',
  exchange: 'from your assistant',
  demo: 'sample',
};

export function sourceWords(source: Provenance['source']): string {
  return SOURCE[source];
}

const CELL: Readonly<Record<DayCell['state'], string>> = {
  none: 'nothing recorded',
  some: 'something recorded',
  planned: 'planned',
};

export function cellWords(state: DayCell['state']): string {
  return CELL[state];
}

/** `2027-01-12` — the one shape a local day has. Anything else is already words. */
function isLocalDay(value: string): boolean {
  const parts = value.split('-');
  if (parts.length !== 3) return false;
  const [year, month, day] = parts;
  if (year.length !== 4 || month.length !== 2 || day.length !== 2) return false;
  return parts.every(part => Number.isInteger(Number(part)));
}

/** `Tue 12 Jan`. Given something that is not a local day, gives it back unchanged. */
export function dayWords(value: string): string {
  return isLocalDay(value) ? `${getDayOfWeek(value)} ${formatShortDate(value)}` : value;
}

/** The day's initial, under its ring. */
export function dayInitial(value: string): string {
  return isLocalDay(value) ? getDayOfWeek(value).charAt(0) : '';
}

/** First letter up: the model's state words are written to sit inside a sentence. */
export function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
