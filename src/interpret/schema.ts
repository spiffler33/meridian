/**
 * The shape a reading has to come back in, as JSON Schema.
 *
 * For a provider that can hold its model to a schema while it writes. Built for
 * one request at a time, so that the only goals and the only parts of a morning
 * that can be named at all are the ones that were asked about: an id made up on
 * the spot stops being a mistake to catch and becomes one that cannot be made.
 * Ids are all it carries. What the owner calls things is in the request, and is
 * not repeated here: a service that compiles a schema may keep it on its own.
 *
 * It is held to what every service that takes a schema accepts: every field
 * required, nothing beside what is listed, null where a thing was not said, and
 * no limits written as keywords, which some refuse outright. The limits are
 * `validate.ts`'s, and it checks everything again. A schema says what a reply
 * looks like. It does not say that it is true.
 */

import { AREAS } from '../direction/types';
import type { InterpretationRequest } from './contract';

export type JsonSchema = { readonly [key: string]: unknown };

const described = (schema: JsonSchema, description?: string): JsonSchema =>
  description === undefined ? schema : { ...schema, description };

const text = (description?: string): JsonSchema => described({ type: 'string' }, description);
const textOrNull = (description: string): JsonSchema => described({ type: ['string', 'null'] }, description);

function one(options: readonly string[], description?: string): JsonSchema {
  return described({ type: 'string', enum: options }, description);
}

function many(items: JsonSchema, description: string): JsonSchema {
  return described({ type: 'array', items }, description);
}

/** A choice, or null. Written as two whole alternatives: not every service takes a null among the choices. */
function orNull(schema: JsonSchema, description: string): JsonSchema {
  return { anyOf: [schema, { type: 'null' }], description };
}

function object(properties: { readonly [key: string]: JsonSchema }, description?: string): JsonSchema {
  return described(
    { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
    description
  );
}

/** One of these ids. With none to name there is nothing to choose from, and an empty choice is not a schema. */
function idOf(ids: readonly string[]): JsonSchema {
  return ids.length === 0 ? text() : one(ids);
}

const WORDING = text('The few words of the note this rests on, copied exactly.');

const WHEN = object({
  extent: one(
    ['day', 'every-day', 'unstated'],
    'day: one day the words name or plainly mean. every-day: each day of a stretch, because the words say every day of it. ' +
      'unstated: no day was said, or the days were counted without being named.'
  ),
  from: textOrNull('YYYY-MM-DD. The day, or the first day of the stretch. Null when unstated.'),
  to: textOrNull('YYYY-MM-DD. The last day of the stretch, included. Null for a single day and when unstated.'),
});

/** The schema a provider asks for when it reads the note in this request. */
export function readingSchema({ goals, morning }: Pick<InterpretationRequest, 'goals' | 'morning'>): JsonSchema {
  const goalId = idOf(goals.map((goal) => goal.id));

  const amount = object({
    value: { type: 'number' },
    unit: text("The goal's own unit, exactly as given."),
    quality: one(
      ['stated', 'estimated', 'corrected'],
      "stated: the owner's own number. estimated: yours. corrected: the owner putting an earlier number right."
    ),
    total: { type: 'boolean', description: "True only when the words give the whole day's total." },
  });

  return object({
    observations: many(
      object({
        goalId,
        alsoPossible: many(goalId, 'Other goals the same words could just as well be about. Empty when it is clear.'),
        state: one(['done', 'not-done'], 'not-done only when the words expressly say it did not happen.'),
        basis: one(
          ['stated', 'implied', 'mentioned'],
          'stated: the words say so. implied: likely, and not said. mentioned: named, with nothing claimed.'
        ),
        when: WHEN,
        times: { type: ['integer', 'null'], description: 'How many times on each of those days, when a number was said.' },
        amount: orNull(amount, 'How much on each of those days. Null unless the goal has a unit.'),
        wording: WORDING,
      }),
      'What the note says was done, or was not. One entry for each goal and day or stretch.'
    ),
    intentions: many(
      object({
        goalId: orNull(goalId, 'The goal it is about, if one of them.'),
        when: WHEN,
        wording: WORDING,
      }),
      'What is only planned, hoped for or still to come.'
    ),
    morning: many(
      object({
        partIds: many(idOf(morning.map((part) => part.id)), 'Every part these words say is finished.'),
        day: text('YYYY-MM-DD.'),
        wording: WORDING,
      }),
      'Parts of the work morning said to be finished.'
    ),
    contexts: many(
      object({
        label: text('What to call it, in a few plain words of the owner’s.'),
        from: text('YYYY-MM-DD.'),
        to: textOrNull('YYYY-MM-DD, the last day included. Null when no end was said.'),
        areas: many(one(AREAS), 'The areas it touches. Empty when it is about the whole day.'),
        effect: one(
          ['protect', 'emphasise', 'ease'],
          'protect: keep the time for it. emphasise: lean toward it. ease: expect less for a while.'
        ),
        wording: WORDING,
      }),
      'A stretch of days the note says will be different from usual.'
    ),
    commitments: many(
      object({
        change: one(['finished', 'new', 'moved'], 'What the words say became of something the owner has undertaken to do.'),
        title: text('What the words call it, in a few of them.'),
        dueDay: textOrNull('YYYY-MM-DD, when a day was said.'),
        dueTime: textOrNull('HH:MM, 24-hour, when a time was said.'),
        wording: WORDING,
      }),
      'Something undertaken that is finished, newly taken on, or moved to another day.'
    ),
  });
}
