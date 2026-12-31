/**
 * The fake tells the truth.
 *
 * Every other test in this folder leans on it, so the promises the contract
 * makes for a gateway are checked against it here: a write shows in the next
 * load and is announced, a refused one changes nothing, previews write nothing,
 * and what it hands out is a copy nobody can change it through.
 */

import { describe, expect, it, vi } from 'vitest';

import { SEEDS } from './dev/seeds';
import { createFakeGateway } from './fakeGateway';

describe('the fake gateway', () => {
  it('announces a write, and has it in the next load', async () => {
    const gateway = createFakeGateway(SEEDS.empty);
    const heard = vi.fn();
    const stop = gateway.subscribe(heard);

    await gateway.rename('self', 'Me');
    expect(heard).toHaveBeenCalledTimes(1);
    expect((await gateway.load()).profile.preferences.labels.self).toBe('Me');

    stop();
    await gateway.rename('self', '');
    expect(heard).toHaveBeenCalledTimes(1);
    expect((await gateway.load()).profile.preferences.labels.self).toBe('Self');
  });

  it('changes nothing when it refuses', async () => {
    const gateway = createFakeGateway(SEEDS.break);
    const before = await gateway.load();
    const heard = vi.fn();
    gateway.subscribe(heard);
    gateway.fake.failNext('endContext');

    await expect(gateway.endContext('c-break')).rejects.toThrow();

    expect(await gateway.load()).toEqual(before);
    expect(heard).not.toHaveBeenCalled();
    expect(gateway.fake.writes()).toEqual([]);
  });

  it('hands out copies', async () => {
    const gateway = createFakeGateway(SEEDS.break);
    const snapshot = await gateway.load();
    snapshot.profile.contexts.length = 0;
    snapshot.profile.preferences.labels.self = 'changed from outside';

    expect((await gateway.load()).profile.contexts).toHaveLength(5);
    expect((await gateway.load()).profile.preferences.labels.self).toBe('Self');
    // Nor does a seed change under the next test that uses it.
    expect(SEEDS.break.contexts).toHaveLength(5);
  });

  it('includes the last day of a context, to the last minute of it', async () => {
    const gateway = createFakeGateway(SEEDS.break);
    const runs = async (at: string) => {
      gateway.fake.setNow(Date.parse(at));
      return (await gateway.load()).influences.some(influence => influence.contextId === 'c-break');
    };
    expect(await runs('2027-01-04T23:59:00+08:00')).toBe(true);
    expect(await runs('2027-01-05T00:00:00+08:00')).toBe(false);
  });

  it('applies only the preview it was asked to, and only while it still holds', async () => {
    const gateway = createFakeGateway(SEEDS.empty);
    const text = JSON.stringify({ format: 'meridian-settings', version: 1, labels: { self: 'Me' } });
    const first = await gateway.previewImport(text);
    if (!first.ok) throw new Error('the preview was refused');
    expect(gateway.fake.writes()).toEqual([]);

    await gateway.saveFadeDays(3);
    await expect(gateway.applyImport(first.token, 'device')).rejects.toThrow();

    const second = await gateway.previewImport(text);
    if (!second.ok) throw new Error('the preview was refused');
    await gateway.applyImport(second.token, 'device');
    expect((await gateway.load()).canUndoImport).toBe(true);

    // Anything else that touches the profile puts the exact undo out of reach.
    await gateway.saveFadeDays(4);
    expect((await gateway.load()).canUndoImport).toBe(false);
    expect(await gateway.undoImport()).toBe(false);
  });
});
