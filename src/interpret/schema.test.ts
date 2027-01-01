/**
 * The shape asked for and the shape accepted are two files. These hold them to
 * being one thing, and hold the schema to what services that take one will take.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { READING_LISTS, WHOLE_MORNING } from './contract';
import { asked, didNeither, fiveFacts, MORNING_PARTS, reading, reply, swamWalkedMight } from './fixtures';
import { readingSchema } from './schema';
import type { JsonSchema } from './schema';
import { validateReply } from './validate';

const about = asked('something was said');
const schema = readingSchema(about.request);

/** Every schema inside a schema, itself included, with the way to it. */
function within(one: JsonSchema, path = '$'): { path: string; one: JsonSchema }[] {
  const inner: { path: string; one: JsonSchema }[] = [{ path, one }];
  const properties = (one.properties ?? {}) as Record<string, JsonSchema>;
  for (const [name, property] of Object.entries(properties)) inner.push(...within(property, `${path}.${name}`));
  if (one.items !== undefined) inner.push(...within(one.items as JsonSchema, `${path}[]`));
  for (const option of (one.anyOf ?? []) as JsonSchema[]) inner.push(...within(option, `${path}|`));
  return inner;
}

/** As much of a validator as this schema uses. */
function fits(value: unknown, one: JsonSchema): boolean {
  if (one.anyOf !== undefined) return (one.anyOf as JsonSchema[]).some((option) => fits(value, option));
  const types = Array.isArray(one.type) ? (one.type as string[]) : [one.type as string];
  const isA: Record<string, boolean> = {
    null: value === null,
    string: typeof value === 'string',
    boolean: typeof value === 'boolean',
    number: typeof value === 'number',
    integer: Number.isInteger(value),
    array: Array.isArray(value),
    object: typeof value === 'object' && value !== null && !Array.isArray(value),
  };
  if (!types.some((type) => isA[type])) return false;
  if (one.enum !== undefined && !(one.enum as unknown[]).includes(value)) return false;
  if (isA.array) return (value as unknown[]).every((item) => fits(item, one.items as JsonSchema));
  if (!isA.object) return true;
  const properties = one.properties as Record<string, JsonSchema>;
  const keys = Object.keys(value as object);
  return (
    keys.every((key) => Object.hasOwn(properties, key)) &&
    (one.required as string[]).every((key) => keys.includes(key) && fits((value as Record<string, unknown>)[key], properties[key]))
  );
}

describe('the schema a reader answers in', () => {
  it('is for exactly the lists that are read', () => {
    expect(Object.keys(schema.properties as object).sort()).toEqual([...READING_LISTS].sort());
  });

  it('asks for every field and allows no other, at every level', () => {
    for (const { path, one } of within(schema)) {
      if (one.type !== 'object') continue;
      expect(one.additionalProperties, path).toBe(false);
      expect(one.required, path).toEqual(Object.keys(one.properties as object));
    }
  });

  it('uses nothing a service is known to refuse', () => {
    const known = ['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'anyOf', 'description'];
    let unions = 0;
    for (const { path, one } of within(schema)) {
      for (const keyword of Object.keys(one)) expect(known, `${path} has ${keyword}`).toContain(keyword);
      // A choice beside other keywords, or an empty one, is an error to at least one of them.
      if (one.anyOf !== undefined) expect(Object.keys(one).sort(), path).toEqual(['anyOf', 'description']);
      if (one.enum !== undefined) expect((one.enum as unknown[]).length, path).toBeGreaterThan(0);
      if (one.anyOf !== undefined || Array.isArray(one.type)) unions += 1;
    }
    // Older models count these, and stop at sixteen.
    expect(unions).toBeLessThanOrEqual(16);
  });

  it('can only name goals and parts that were asked about', () => {
    const names = within(schema).filter(({ path }) => path.endsWith('.goalId') || path.endsWith('.alsoPossible[]') || path.endsWith('.goalId|'));
    const ids = about.request.goals.map((goal) => goal.id);
    for (const { one } of names.filter(({ one: found }) => found.enum !== undefined)) expect(one.enum).toEqual(ids);
    const parts = within(schema).find(({ path }) => path.endsWith('.partIds[]'));
    expect(parts?.one.enum).toEqual([WHOLE_MORNING, ...MORNING_PARTS.map((part) => part.id)]);
  });

  it('says nothing of what the owner calls things', () => {
    const text = JSON.stringify(schema);
    for (const goal of about.request.goals) {
      expect(text).not.toContain(`"${goal.title}"`);
      for (const alias of goal.aliases) expect(text).not.toContain(alias);
    }
    for (const part of MORNING_PARTS) expect(text).not.toContain(part.label);
    expect(text).not.toContain(about.request.text);
  });

  it('is still a schema for an owner with no goals and no morning', () => {
    const bare = readingSchema({ goals: [], morning: [] });
    for (const { one } of within(bare)) if (one.enum !== undefined) expect((one.enum as unknown[]).length).toBeGreaterThan(0);
    expect(fits(reading(), bare)).toBe(true);
  });
});

describe('what the tests stand in for', () => {
  it.each([
    ['one that swam and walked', swamWalkedMight],
    ['one that did neither', didNeither],
    ['five facts at once', fiveFacts],
    [
      'the rest of what can be said',
      {
        contexts: [{ label: 'Visitors', from: '2027-01-14', to: null, areas: ['family'], effect: 'protect', wording: 'visitors' }],
        commitments: [{ change: 'moved', title: 'The survey', dueDay: '2027-01-18', dueTime: null, wording: 'the survey is Monday now' }],
      },
    ],
  ])('is an answer the schema allows and the checks accept: %s', (_, said) => {
    expect(fits(reading(said), schema)).toBe(true);
    expect(validateReply(reply(about.request, said), about.request, about.request.revision)).toMatchObject({ ok: true, refused: [] });
  });

  it('and the schema does refuse what it should', () => {
    expect(fits(reading({ observations: [{ goalId: 'skydiving' }] }), schema)).toBe(false);
    expect(fits({ ...reading(), summary: 'a lovely day' }, schema)).toBe(false);
  });
});
