/**
 * Whether something is a request this app could have made: what a service looks
 * at before it spends anything on it.
 *
 * Exactly the contract's fields and nothing beside them, inside the contract's
 * own limits. One that is not is refused whole. Nothing is trimmed to fit, and
 * nothing extra is carried along unread.
 */

import { isArea } from '../direction/types';
import { isFields, isLocalDay } from '../exchange/reading';
import type { Fields } from '../exchange/reading';
import { INTERPRETATION_FORMAT, INTERPRETATION_VERSION, MAX_GOALS, MAX_NOTE_CHARS } from './contract';
import type { InterpretationRequest } from './contract';
import { revisionOf } from './revision';

const MAX_ID_CHARS = 200;
/** An owner's own sentence can stand as a goal's title. */
const MAX_NAME_CHARS = 1_000;
const MAX_ALIASES = 50;
const MAX_PARTS = 50;

function hasExactly(value: unknown, names: readonly string[]): value is Fields {
  return isFields(value) && Object.keys(value).length === names.length && names.every((name) => Object.hasOwn(value, name));
}

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

const isList = (value: unknown, max: number, one: (item: unknown) => boolean): boolean =>
  Array.isArray(value) && value.length <= max && value.every(one);

function isZone(value: unknown): boolean {
  if (!isText(value, MAX_ID_CHARS)) return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function isGoal(value: unknown): boolean {
  if (!hasExactly(value, ['id', 'area', 'title', 'aliases', 'counted', 'unit'])) return false;
  const { id, area, title, aliases, counted, unit } = value;
  return (
    isText(id, MAX_ID_CHARS) &&
    isArea(area) &&
    isText(title, MAX_NAME_CHARS) &&
    isList(aliases, MAX_ALIASES, (one) => isText(one, MAX_NAME_CHARS)) &&
    (counted === 'target' || counted === 'ceiling' || counted === 'plain') &&
    (unit === null || isText(unit, MAX_ID_CHARS))
  );
}

const isPart = (value: unknown): boolean =>
  hasExactly(value, ['id', 'label']) && isText(value.id, MAX_ID_CHARS) && isText(value.label, MAX_NAME_CHARS);

const NAMES = ['format', 'version', 'noteId', 'revision', 'text', 'at', 'zone', 'day', 'goals', 'morning'];

/** The request, or null for anything else. */
export function acceptRequest(value: unknown): InterpretationRequest | null {
  if (!hasExactly(value, NAMES)) return null;
  const { format, version, noteId, revision, text, at, zone, day, goals, morning } = value;
  const good =
    format === INTERPRETATION_FORMAT &&
    version === INTERPRETATION_VERSION &&
    isText(noteId, MAX_ID_CHARS) &&
    isText(text, MAX_NOTE_CHARS) &&
    revision === revisionOf(text) &&
    isText(at, MAX_ID_CHARS) &&
    Number.isFinite(Date.parse(at)) &&
    isZone(zone) &&
    isLocalDay(day) &&
    isList(goals, MAX_GOALS, isGoal) &&
    isList(morning, MAX_PARTS, isPart);
  return good ? (value as unknown as InterpretationRequest) : null;
}
