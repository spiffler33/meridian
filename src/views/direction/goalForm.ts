/**
 * What the goal editor holds, and what it asks to be written.
 *
 * A goal can say a great deal and is nearly always asked one short thing: its
 * name, and what enough is. This is the translation between the two, both ways.
 * It is pure, and it works on structured values: nobody's words are read here.
 *
 * Two rules:
 *
 *  - **Only what was changed is asked for.** A part left alone is left out of
 *    the draft, so a goal that was looked at is a goal that was not touched, and
 *    one from before habits stays exactly the goal it was.
 *  - **What this form cannot say, it keeps.** A settings file can ask for three
 *    sessions of half an hour, or for seven to nine hours. There is no control
 *    for those, so they are shown as they are ("as it is") until the owner
 *    chooses something else.
 */

import { askedWeekdays, askOf, isHabit, sourcesOf } from '../../direction/habits';
import { cadenceWords } from '../../direction/habitText';
import { DEFAULT_IMPORTANCE, DEFAULT_SOURCES, UNIT_DAYS, UNIT_TIMES, isQuantity } from '../../direction/habitTypes';
import type { HabitSources, Importance, Per, Unit } from '../../direction/habitTypes';
import type { Area, Goal } from '../../direction/types';
import { MAX_ALIASES, MAX_AMOUNT, MAX_NAME, MAX_RATE, MAX_UNIT } from '../../lib/directionRows';
import { isDay } from './days';
import type { GoalDraft } from './gateway';

/**
 * What enough is.
 *
 *  - `happens` — nothing to reach: it is counted when it happens;
 *  - `often`   — so many times, or on so many days;
 *  - `amount`  — so much of something, in the owner's own unit;
 *  - `limit`   — a boundary: no more than so many;
 *  - `once`    — an outcome: it is done, and that is the whole of it;
 *  - `words`   — not a habit at all: a sentence, and nothing is counted;
 *  - `asIs`    — something only a settings file can say.
 */
export type Enough = 'happens' | 'often' | 'amount' | 'limit' | 'once' | 'words' | 'asIs';

export interface GoalForm {
  name: string;
  /** The owner's own sentence, where it is not simply the name. */
  words: string;
  enough: Enough;
  count: string;
  counted: 'times' | 'days';
  /** The unit of an amount, as the owner writes it. */
  unit: string;
  bound: 'least' | 'most';
  per: Per;
  /** Of a boundary: while it is known to be broken, its light is held down. Off unless the owner says so. */
  holds: boolean;
  importance: Importance;
  /** ISO weekdays. None is every day. */
  days: number[];
  manual: boolean;
  notes: HabitSources['pulse'];
  /** One to a line. */
  aliases: string;
  startDay: string;
  /** Ids of old checklist habits whose ticks count here. */
  oldHabits: string[];
  intention: boolean;
}

export const NEW_FORM: GoalForm = {
  name: '',
  words: '',
  enough: 'happens',
  count: '',
  counted: 'times',
  unit: '',
  bound: 'least',
  per: 'week',
  holds: false,
  importance: DEFAULT_IMPORTANCE,
  days: [],
  manual: DEFAULT_SOURCES.manual,
  notes: DEFAULT_SOURCES.pulse,
  aliases: '',
  startDay: '',
  oldHabits: [],
  intention: false,
};

// ============================================================================
// From a goal
// ============================================================================

type EnoughPart = Pick<GoalForm, 'enough' | 'count' | 'counted' | 'unit' | 'bound' | 'per' | 'holds'>;

const NO_NUMBER: Omit<EnoughPart, 'enough'> = { count: '', counted: 'times', unit: '', bound: 'least', per: 'week', holds: false };

function rate(count: number, per: Per, unit: Unit | undefined, bound: 'least' | 'most'): EnoughPart {
  const number = { ...NO_NUMBER, count: String(count), per, bound };
  if (isQuantity(unit)) return { ...number, enough: 'amount', unit };
  return { ...number, enough: bound === 'most' ? 'limit' : 'often', counted: unit === UNIT_DAYS ? 'days' : 'times' };
}

function enoughOf(goal: Goal): EnoughPart {
  if (!isHabit(goal)) return { ...NO_NUMBER, enough: 'words' };
  const { cadence, limit, measure } = goal;
  const counted = goal.kind === 'limit' ? limit : cadence;
  // A number of sessions that each have to come to something.
  if (counted !== undefined && measure !== undefined) return { ...NO_NUMBER, enough: 'asIs' };
  if (goal.kind === 'limit' && limit !== undefined) {
    return { ...rate(limit.max, limit.per, limit.unit, 'most'), holds: limit.cap !== undefined };
  }
  if (goal.kind !== 'limit' && cadence !== undefined) return rate(cadence.count, cadence.per, cadence.unit, 'least');
  if (measure !== undefined) {
    const { atLeast, atMost, unit } = measure;
    if (atLeast !== undefined && atMost === undefined && goal.kind !== 'limit') return rate(atLeast, 'day', unit, 'least');
    if (atMost !== undefined && atLeast === undefined && goal.kind === 'limit') return rate(atMost, 'day', unit, 'most');
    return { ...NO_NUMBER, enough: 'asIs' };
  }
  return { ...NO_NUMBER, enough: goal.outcome === true ? 'once' : 'happens' };
}

/** The form as a goal fills it in. `year` is the one an intention here would be for. */
export function formOf(goal: Goal, year: number): GoalForm {
  const sources = isHabit(goal) ? sourcesOf(goal) : DEFAULT_SOURCES;
  const name = goal.name ?? '';
  return {
    name,
    words: goal.text === name ? '' : goal.text,
    ...enoughOf(goal),
    importance: goal.importance ?? DEFAULT_IMPORTANCE,
    days: goal.days ?? [],
    manual: sources.manual,
    notes: sources.pulse,
    aliases: (goal.aliases ?? []).join('\n'),
    startDay: goal.startDay ?? '',
    oldHabits: goal.counts?.habits ?? [],
    intention: goal.intentionYear === year,
  };
}

// ============================================================================
// What is not right yet
// ============================================================================

export type Problems = Partial<Record<'name' | 'count' | 'unit' | 'sources' | 'aliases' | 'startDay', string>>;

/** Whether there is a number to give, and so a period to give it in. */
export function hasNumber(enough: Enough): boolean {
  return enough === 'often' || enough === 'amount' || enough === 'limit';
}

function linesOf(text: string): string[] {
  return [...new Set(text.split('\n').map(line => line.trim()))].filter(line => line !== '');
}

/** As it is typed: a number, or NaN for anything else, an empty field among them. */
function numberOf(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

function countProblem({ enough, count, bound }: GoalForm): string | null {
  const number = numberOf(count);
  if (enough === 'amount') {
    const floor = bound === 'most' ? number >= 0 : number > 0;
    return Number.isFinite(number) && floor && number <= MAX_AMOUNT ? null : 'How much, as a number.';
  }
  const least = enough === 'limit' ? 0 : 1;
  return Number.isInteger(number) && number >= least && number <= MAX_RATE ? null : `A whole number, ${least} to ${MAX_RATE}.`;
}

/** Everything that stands in the way of saving, each in the words its own field will show. */
export function problemsIn(form: GoalForm): Problems {
  const found: Problems = {};
  if (form.name.trim() === '' && form.words.trim() === '') found.name = 'Give it a name first.';
  if (hasNumber(form.enough)) {
    const count = countProblem(form);
    if (count !== null) found.count = count;
    const unit = form.unit.trim();
    // The two the app counts for itself are the other choice, and would not be an amount of anything.
    if (form.enough === 'amount' && (!isQuantity(unit) || unit === '' || unit.length > MAX_UNIT)) {
      found.unit = 'What it is measured in, like minutes or pages.';
    }
  }
  if (form.enough !== 'words') {
    if (!form.manual && form.notes === 'off') found.sources = 'Leave one of them on, or nothing can be recorded.';
    const names = linesOf(form.aliases);
    if (names.length > MAX_ALIASES) found.aliases = `Up to ${MAX_ALIASES} of them.`;
    else if (names.some(name => name.length > MAX_NAME)) found.aliases = `Each can be up to ${MAX_NAME} letters.`;
    if (form.startDay !== '' && !isDay(form.startDay)) found.startDay = 'Choose a day, or leave it empty.';
  }
  return found;
}

// ============================================================================
// To a draft
// ============================================================================

/**
 * How far down a broken boundary holds its light when it is switched on here. A
 * settings file can ask for another brightness, and that one is kept.
 */
const HELD_DOWN = 0.7;

type EnoughFields = Pick<GoalDraft, 'cadence' | 'limit' | 'measure' | 'outcome'>;

const NOTHING_ASKED: Required<EnoughFields> = { cadence: null, limit: null, measure: null, outcome: null };

function enoughFields(form: GoalForm, held: number | undefined): EnoughFields {
  const cap = form.holds ? (held ?? HELD_DOWN) : null;
  const { enough, per, bound } = form;
  const number = numberOf(form.count);
  switch (enough) {
    case 'asIs':
      return {};
    case 'words':
    case 'happens':
      return NOTHING_ASKED;
    case 'once':
      return { ...NOTHING_ASKED, outcome: true };
    case 'often':
    case 'limit': {
      // `null` for times: it is what a goal with no unit has always meant. Days
      // stay days, whatever else is changed: two evenings a week is not two
      // suppers. Only more than one of them in a day is no number of days.
      const unit = form.counted === 'days' && (per !== 'day' || number <= 1) ? UNIT_DAYS : null;
      return enough === 'limit'
        ? { ...NOTHING_ASKED, limit: { max: number, per, unit, cap } }
        : { ...NOTHING_ASKED, cadence: { count: number, per, unit } };
    }
    case 'amount': {
      const unit = form.unit.trim();
      if (bound === 'most') return { ...NOTHING_ASKED, limit: { max: number, per, unit, cap } };
      if (per === 'day') return { ...NOTHING_ASKED, measure: { unit, atLeast: number } };
      return { ...NOTHING_ASKED, cadence: { count: number, per, unit } };
    }
  }
}

function isBoundary({ enough, bound }: GoalForm): boolean {
  return enough === 'limit' || (enough === 'amount' && bound === 'most');
}

/**
 * Something essential is protected, and anything else is hoped for: the same
 * thing said in the words the rest of the app was built on. A boundary is a
 * limit whatever it matters.
 */
function kindOf(form: GoalForm, was: GoalForm, goal: Goal | undefined): Goal['kind'] {
  if (form.enough === 'asIs' && goal !== undefined) return goal.kind;
  if (isBoundary(form)) return 'limit';
  if (goal !== undefined && goal.kind !== 'limit' && form.importance === was.importance) return goal.kind;
  return form.importance === 'essential' ? 'commitment' : 'wish';
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (days: readonly number[]) => [...days].sort((a, b) => a - b);

export interface DraftOf {
  form: GoalForm;
  /** Absent for a new one. */
  goal?: Goal;
  area: Area;
  year: number;
  scope: GoalDraft['scope'];
}

/** The draft a form asks for, with nothing in it that was not changed. */
export function draftOf({ form, goal, area, year, scope }: DraftOf): GoalDraft {
  const was = goal === undefined ? NEW_FORM : formOf(goal, year);
  const part = (key: (keyof GoalForm)[]) => goal === undefined || key.some(one => !same(form[one], was[one]));
  const name = form.name.trim();
  const words = form.words.trim();
  const counted = form.enough !== 'words';

  const draft: GoalDraft = {
    ...(goal === undefined ? {} : { id: goal.id }),
    area,
    kind: kindOf(form, was, goal),
    text: words === '' ? name : words,
    scope,
  };
  if (part(['enough', 'count', 'counted', 'unit', 'bound', 'per', 'holds'])) Object.assign(draft, enoughFields(form, goal?.limit?.cap));
  if (part(['name'])) draft.name = name === '' ? null : name;
  if (form.importance !== was.importance) draft.importance = form.importance;
  if (!same(sorted(form.days), sorted(was.days))) {
    draft.days = counted && form.days.length > 0 && form.days.length < 7 ? sorted(form.days) : null;
  }
  // With no number, how it is fed is what makes it a habit, so that is always
  // said; and a sentence is fed by nothing.
  const said = part(['manual', 'notes', 'enough']) || (form.enough === 'happens' && goal?.sources === undefined);
  if (counted && said) draft.sources = { manual: form.manual, pulse: form.notes };
  if (!counted) {
    if (goal?.sources !== undefined) draft.sources = null;
    if (goal?.days !== undefined) draft.days = null;
  }
  if (form.aliases !== was.aliases) draft.aliases = linesOf(form.aliases);
  if (form.startDay !== was.startDay) draft.startDay = form.startDay === '' ? null : form.startDay;
  if (!same(form.oldHabits, was.oldHabits)) draft.oldHabits = form.oldHabits;
  // Another year's intention is not this form's to clear.
  if (form.intention !== was.intention) draft.intentionYear = form.intention ? year : null;
  return draft;
}

/** Whether a draft asks for anything that the goal is not already. One that does not is not worth a write. */
export function changesAnything(draft: GoalDraft, goal: Goal): boolean {
  const same: Record<string, unknown> = { id: goal.id, area: goal.area, kind: goal.kind, text: goal.text, scope: goal.scope };
  return Object.entries(draft).some(([key, value]) => !Object.hasOwn(same, key) || same[key] !== value);
}

// ============================================================================
// Read back
// ============================================================================

const ENOUGH_WORDS: Readonly<Record<Enough, string>> = {
  happens: 'When it happens',
  often: 'So often',
  amount: 'So much',
  limit: 'A limit',
  once: 'Doing it',
  words: 'Only words',
  asIs: 'As it is',
};

/** What a goal asks, as its row says it, or null for a sentence and for something with no number. */
export function asksWords(goal: Goal): string | null {
  return isHabit(goal) ? cadenceWords(askOf(goal), askedWeekdays(goal)) : null;
}

/** What enough is now, in a few words: what it will say on its row, as far as the form has got. */
export function enoughWords(form: GoalForm, goal: Goal | undefined): string {
  if (form.enough === 'asIs' && goal !== undefined) return asksWords(goal) ?? ENOUGH_WORDS.asIs;
  if (!hasNumber(form.enough) || problemsIn(form).count !== undefined || problemsIn(form).unit !== undefined) {
    return ENOUGH_WORDS[form.enough];
  }
  const { cadence, limit, measure } = enoughFields(form, undefined);
  const asked: Goal = {
    id: '',
    area: 'self',
    text: '',
    active: true,
    scope: 'device',
    provenance: { source: 'direction', atMs: 0 },
    kind: isBoundary(form) ? 'limit' : 'wish',
    ...(cadence ? { cadence: { ...cadence, unit: cadence.unit ?? UNIT_TIMES } } : {}),
    ...(limit ? { limit: { max: limit.max, per: limit.per, unit: limit.unit ?? UNIT_TIMES } } : {}),
    ...(measure ? { measure } : {}),
  };
  return asksWords(asked) ?? ENOUGH_WORDS[form.enough];
}
