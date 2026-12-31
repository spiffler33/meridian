/**
 * The fence around this folder, checked rather than remembered.
 *
 * Everything the direction logic promises — a test at 23:59 on 31 December, one
 * answer on every device, a first paint that waits for nothing — depends on it
 * having no clock, no storage, no network and no opinion about language. One
 * convenient import would undo that without failing any other test, so the
 * source is read here as text.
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
  '../lib/calendar',
  '../lib/intlParts',
  '../lib/ledger',
  '../lib/order',
  '../now/viewModel',
];

/** The module names in a file's import and export statements. */
function importsOf(source: string): string[] {
  return source
    .split('\n')
    .filter(line => line.includes(" from '") && line.endsWith("';"))
    .map(line => line.slice(line.lastIndexOf(" from '") + 7, -2));
}

describe('the direction logic', () => {
  it('is all here to be read', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it('imports its neighbours and a short list of pure helpers, and nothing else', () => {
    for (const [file, source] of files) {
      for (const name of importsOf(source)) {
        expect(name.startsWith('./') || ALLOWED.includes(name), `${file} imports ${name}`).toBe(true);
      }
    }
    expect(files.flatMap(([, source]) => importsOf(source))).toEqual(expect.arrayContaining(ALLOWED));
  });

  it.each([
    ['a clock of its own', ['Date.now(', 'new Date()', 'performance.now(']],
    ['a page, a store or a network', ['document.', 'globalThis', 'indexedDB', 'fetch(', 'navigator.']],
    ['chance', ['Math.random(', 'crypto.']],
    ['a pattern to match words with', ['RegExp', '.match(', '.matchAll(', '.search(', '.test(']],
    ['an order that depends on the machine', ['localeCompare', 'Intl.Collator']],
  ])('has no %s', (_, names) => {
    for (const [file, source] of files) {
      for (const name of names) expect(source.includes(name), `${file} contains ${name}`).toBe(false);
    }
  });
});
