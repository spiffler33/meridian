// @vitest-environment node
/**
 * What the build that is live today makes of a journal this one wrote habits
 * into. The old code is taken from this repository's own history and run as it
 * was, so nobody's idea of what it does can stand in for what it does.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';

/** The live build this one replaces. */
const PREVIOUS = 'af06ec7';
const ROOT = resolve(__dirname, '../..');

type Journal = {
  parseJournalLines: (text: string, path: string) => { events: unknown[]; warnings: unknown[] };
  fold: (events: unknown[]) => { state: Record<string, Record<string, Record<string, unknown>>>; warnings: unknown[] };
  toGoalRow: (id: string, record: Record<string, unknown>) => Record<string, unknown> | null;
};

const dir = mkdtempSync(join(tmpdir(), 'previous-build-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function previousBuild(): Promise<Journal | null> {
  try {
    const archive = execFileSync('git', ['archive', PREVIOUS, 'src'], { cwd: ROOT, stdio: 'pipe', maxBuffer: 1 << 28 });
    execFileSync('tar', ['-x', '-C', dir], { input: archive });
  } catch {
    return null;
  }
  const { outputFiles } = await build({
    stdin: { contents: "export * from './src/lib/journal'; export { toGoalRow } from './src/lib/directionRows';", resolveDir: dir },
    bundle: true, format: 'esm', platform: 'node', write: false, nodePaths: [join(ROOT, 'node_modules')], logLevel: 'silent',
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`)) as Journal;
}

const previous = await previousBuild();

describe.skipIf(previous === null)('the previous build', () => {
  const at = '2027-01-12T00:00:00.000Z';
  const line = (seq: number, entity: string, entityId: string, fields: object) =>
    JSON.stringify({ id: `e${seq}`, device: 'a', seq, ts: 1_800_000_000_000 + seq, type: 'upsert', entity, entityId, fields });
  const known = [line(1, 'task', 't', { text: 'Post the parcel' }), line(2, 'goal', 'g', { area: 'health', kind: 'wish', text: 'Move', cadence: { count: 3, per: 'week' }, at })];
  const added = [
    line(3, 'observation', 'm:g:2027-01-12', { goalId: 'g', day: '2027-01-12', state: 'done', source: 'manual', at }),
    line(4, 'observation', 'n:p1', { sourceRef: 'pulse:p1', revision: 'r1' }),
    line(5, 'goal', 'g', { name: 'Gym', importance: 'essential', outcome: null, days: [1, 3], sources: { manual: true, pulse: 'direct' }, aliases: ['lifting'] }),
    line(6, 'goal', 'h', { area: 'self', kind: 'wish', text: 'Call', cadence: { count: 2, per: 'month', unit: 'days' }, at }),
  ];
  const read = (lines: string[]) => {
    const { events, warnings } = previous!.parseJournalLines(lines.join('\n'), 'journal/2027-01.a.jsonl');
    const folded = previous!.fold(events);
    return { state: folded.state, warnings: [...warnings, ...folded.warnings] };
  };

  it('folds the new records without complaint and everything it knew as before', () => {
    const before = read(known);
    const after = read([...known, ...added]);
    expect(after.warnings).toEqual([]);
    expect(after.state.task).toEqual(before.state.task);
    expect(previous!.toGoalRow('g', after.state.goal.g)).toEqual(previous!.toGoalRow('g', before.state.goal.g));
  });

  it('still shows a goal whose period it has no word for, as the owner’s sentence', () => {
    const { state } = read([...known, ...added]);
    expect(previous!.toGoalRow('h', state.goal.h)).toMatchObject({ text: 'Call', kind: 'wish', cadence: null });
  });
});
