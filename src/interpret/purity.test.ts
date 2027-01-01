/**
 * The fence around this folder, checked rather than remembered.
 *
 * What a note says is read by a provider and by nothing else, and what is done
 * with the answer does not depend on a clock, a store or a network. One
 * convenient import, or one helpful pattern over somebody's words, would end
 * that without failing any other test. So the source is read here as text.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>(['./*.ts', '!./*.test.ts', '!./fixtures.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const files = Object.entries(sources);

/** What a module here may be built from, besides its neighbours. */
const ALLOWED = [
  '../direction/goals',
  '../direction/habits',
  '../direction/habitTypes',
  '../direction/time',
  '../direction/types',
  '../exchange/reading',
  '../now/habitPorts',
];

/** The ones a service outside the app would have to carry too, so they bring as little as they can. */
const PORTABLE = [
  './accept.ts',
  './contract.ts',
  './days.ts',
  './fits.ts',
  './instructions.ts',
  './revision.ts',
  './schema.ts',
  './validate.ts',
];
const PORTABLE_IMPORTS = ['../direction/types', '../exchange/reading'];

/** The module names in a file's import and export statements. */
function importsOf(source: string): string[] {
  return source
    .split('\n')
    .filter((line) => line.includes(" from '") && line.endsWith("';"))
    .map((line) => line.slice(line.lastIndexOf(" from '") + 7, -2));
}

describe('the reading of notes', () => {
  it('is all here to be read', () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const name of PORTABLE) expect(Object.keys(sources)).toContain(name);
  });

  it('imports its neighbours and a short list of pure helpers, and nothing else', () => {
    for (const [file, source] of files) {
      for (const name of importsOf(source)) {
        expect(name.startsWith('./') || ALLOWED.includes(name), `${file} imports ${name}`).toBe(true);
        if (!PORTABLE.includes(file)) continue;
        const near = PORTABLE.includes(`${name}.ts`) || PORTABLE_IMPORTS.includes(name);
        expect(near, `${file} has to run outside the app, and imports ${name}`).toBe(true);
      }
    }
  });

  it.each([
    ['a clock of its own', ['Date.now(', 'new Date()', 'performance.now(']],
    ['a page, a store or a network', ['document.', 'window.', 'globalThis', 'indexedDB', 'fetch(', 'navigator.']],
    ['chance', ['Math.random(', 'crypto.getRandomValues', 'randomUUID']],
    ['a pattern to match words with', ['RegExp', '.match(', '.matchAll(', '.search(', '.test(', '.replace(', 'toLowerCase', 'toUpperCase']],
    ['an order that depends on the machine', ['localeCompare', 'Intl.Collator']],
  ])('has no %s', (_, names) => {
    for (const [file, source] of files) {
      for (const name of names) expect(source.includes(name), `${file} contains ${name}`).toBe(false);
    }
  });

  it('looks inside a note nowhere: its text is measured and passed on', () => {
    for (const [file, source] of files) {
      for (const use of ['text.includes(', 'text.indexOf(', 'text.split(', 'text.startsWith(', 'wording.includes(', 'wording.split(']) {
        expect(source.includes(use), `${file} contains ${use}`).toBe(false);
      }
    }
  });
});
