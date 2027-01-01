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

import { goalFieldsOf, toGoalRow } from './directionRows';
import type { GoalRow } from './directionRows';

/** The live build this one replaces. */
const PREVIOUS = '3cd21c2';
const ROOT = resolve(__dirname, '../..');

type Journal = {
  parseJournalLines: (text: string, path: string) => { events: unknown[]; warnings: unknown[] };
  fold: (events: unknown[]) => { state: Record<string, Record<string, Record<string, unknown>>>; warnings: unknown[] };
  toGoalRow: (id: string, record: Record<string, unknown>) => Record<string, unknown> | null;
  toAreaReportRow: (id: string, record: Record<string, unknown>) => unknown;
  nextGoalRow: (id: string, input: Record<string, unknown>, existing: unknown, now: string) => { id: string };
  changedFields: (next: unknown, had: unknown) => Record<string, unknown>;
  fieldsOf: (row: { id: string }) => unknown;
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
    stdin: { contents: "export * from './src/lib/journal'; export { toGoalRow, toAreaReportRow } from './src/lib/directionRows'; export { nextGoalRow, changedFields, fieldsOf } from './src/services/direction';", resolveDir: dir },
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
    line(5, 'goal', 'g', { name: 'Mast', importance: 'essential', outcome: null, days: [1, 3], sources: { manual: true, pulse: 'direct' }, aliases: ['rigging'] }),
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

  it('reads a morning ticked in the Work light as the report it always knew', () => {
    const fields = { areas: ['work'], stance: null, morningPart: 'all', day: '2027-01-12', at, note: null, sourceRef: null };
    const { state, warnings } = read([line(1, 'areaReport', 'morning:2027-01-12:all', fields)]);
    expect(warnings).toEqual([]);
    expect(previous!.toAreaReportRow('morning:2027-01-12:all', state.areaReport['morning:2027-01-12:all'])).toEqual({ id: 'morning:2027-01-12:all', ...fields });
  });

  it('wrote a plain goal field for field as this one does, so either can judge the other\'s import', () => {
    const plain = { id: 'g', area: 'health', kind: 'wish', text: 'Move', cadence: { count: 3, per: 'week' }, at };
    expect(goalFieldsOf(toGoalRow('g', plain)!)).toEqual(previous!.fieldsOf(previous!.toGoalRow('g', plain) as { id: string }));
  });

  it('still shows a goal whose period it has no word for, as the owner’s sentence', () => {
    const { state } = read([...known, ...added]);
    expect(previous!.toGoalRow('h', state.goal.h)).toMatchObject({ text: 'Call', kind: 'wish', cadence: null });
  });

  describe('editing a goal made here', () => {
    const base = { area: 'build' as const, kind: 'wish' as const, text: 'Deep work', window: null, counts: null, intentionYear: null, active: true, source: 'direction' as const, sourceRef: null, at, limit: null };
    const habit = { name: 'Deep', importance: 'essential' as const, days: [1, 2], sources: { manual: true, pulse: 'direct' as const } };
    const rows: GoalRow[] = [
      { id: 'hours', ...base, ...habit, cadence: { count: 7.5, per: 'week', unit: 'hours' } },
      { id: 'month', ...base, ...habit, cadence: { count: 2, per: 'month' } },
      { id: 'days', ...base, ...habit, cadence: { count: 3, per: 'week', unit: 'days' } },
      { id: 'late', ...base, kind: 'limit', cadence: null, limit: { max: 2, per: 'week', unit: 'days', cap: 0.4 } },
      { id: 'times', ...base, kind: 'limit', cadence: null, limit: { max: 2, per: 'week', unit: 'times', cap: 0.4 } },
      { id: 'monthly', ...base, kind: 'limit', cadence: null, limit: { max: 4, per: 'month' } },
    ];

    /** What its editor does: read the goal, show what it understood, and write back every field it holds that differs. */
    function editedThere(row: GoalRow, change: (draft: Record<string, unknown>) => Record<string, unknown>) {
      const stored = goalFieldsOf(row);
      const existing = previous!.toGoalRow(row.id, stored)!;
      const { area, kind, text, cadence, limit, intentionYear } = existing;
      const next = previous!.nextGoalRow(row.id, change({ area, kind, text, cadence, limit, intentionYear }), existing, at);
      // Every field it holds and not only what moved, which is the worst it could do.
      const write = { ...(previous!.fieldsOf(next) as object), ...previous!.changedFields(previous!.fieldsOf(next), existing) };
      return toGoalRow(row.id, { ...stored, ...write });
    }

    it.each(rows)('leaves everything new about "$id" standing', (row) => {
      expect(toGoalRow(row.id, goalFieldsOf(row))).toEqual(row);
      expect(editedThere(row, (draft) => ({ ...draft, text: 'Said otherwise' }))).toEqual({ ...row, text: 'Said otherwise' });
    });

    it('shows it nothing untrue: a rate it has no word for is none, and never ten times for ten hours', () => {
      const shown = rows.map((row) => previous!.toGoalRow(row.id, goalFieldsOf(row))).map((row) => row?.cadence ?? row?.limit);
      expect(shown).toEqual([null, null, null, null, { max: 2, per: 'week' }, null]);
    });

    it('hears a number it could show changed there, and keeps the cap it never did', () => {
      expect(editedThere(rows[4], (draft) => ({ ...draft, limit: { max: 1, per: 'week' } }))?.limit).toEqual({ max: 1, per: 'week', unit: 'times', cap: 0.4 });
      // Two days were never shown as anything, so a number given there says nothing about them.
      expect(editedThere(rows[3], (draft) => ({ ...draft, limit: { max: 5, per: 'week' } }))?.limit).toEqual(rows[3].limit);
    });
  });
});
