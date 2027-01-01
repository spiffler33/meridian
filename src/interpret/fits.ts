/**
 * Whether a value is exactly what one of our own schemas asks for.
 *
 * For a service that hands a reading on. It was promised this shape by whoever
 * read the note, and does not take their word: a field too many is as wrong as
 * one too few, because nothing may travel that nobody has looked at. It knows
 * the few keywords `schema.ts` uses and treats any other as not fitting.
 */

import type { JsonSchema } from './schema';

const KNOWN = ['type', 'enum', 'items', 'properties', 'required', 'additionalProperties', 'anyOf', 'description'];

function isType(type: unknown, value: unknown): boolean {
  switch (type) {
    case 'null':
      return value === null;
    case 'string':
    case 'boolean':
      return typeof value === type;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return Number.isInteger(value);
    case 'array':
      return Array.isArray(value);
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    default:
      return false;
  }
}

export function fits(schema: JsonSchema, value: unknown): boolean {
  if (!Object.keys(schema).every((key) => KNOWN.includes(key))) return false;
  if (Array.isArray(schema.anyOf)) return schema.anyOf.some((one: JsonSchema) => fits(one, value));
  const types: unknown[] = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (!types.some((type) => isType(type, value))) return false;
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false;
  if (Array.isArray(value)) return value.every((one) => fits(schema.items as JsonSchema, one));
  if (typeof value === 'object' && value !== null) {
    const properties = schema.properties as { [key: string]: JsonSchema };
    const names = Object.keys(properties);
    return (
      Object.keys(value).length === names.length &&
      names.every((name) => Object.hasOwn(value, name) && fits(properties[name], (value as Record<string, unknown>)[name]))
    );
  }
  return true;
}
