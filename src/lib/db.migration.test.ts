/**
 * The schema upgrades, run against real databases built by hand at the old
 * version rather than by db.ts.
 *
 * v2 exists to add one store. Every other store, index and record in the
 * database predates it and belongs to the journal — the outbox in particular
 * can be holding edits that have not reached GitHub yet, and an upgrade that
 * dropped it would lose them with no error and no way back.
 *
 * v3 renames every key in that store, because a second mirror repo now shares
 * it. A rename is the upgrade with the most room to lose data quietly: the
 * file is still there, under a name nothing asks for, and the only symptom is
 * a corpus that re-downloads itself. So the v2 case below asserts the content
 * survives byte for byte, not merely that something is present.
 *
 * v4 adds one more store and opens none of the others. What it has to prove is
 * the ordinary case and the two bad ones: another tab still holding the old
 * version, and an upgrade that fails part-way.
 *
 * There is no rollback. A v2 build opening a v3 database throws, so each of
 * these runs once, forwards, on a device that cannot go back.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  allCachedFiles,
  cachedContentShas,
  closeDb,
  DbError,
  enqueue,
  getCachedContent,
  getMeta,
  getPendingAudio,
  getState,
  listPendingCaptures,
  openDb,
  outboxSize,
  peekOutbox,
  putCachedContent,
  putPendingCapture,
} from './db';

const V1_STORES = ['state', 'journalCache', 'outbox', 'meta'];
const V3_STORES = [...V1_STORES, 'contentCache'];
const CURRENT_VERSION = 4;

/** The v1 schema exactly as it shipped, written by hand rather than by db.ts. */
function openV1(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('meridian', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('state');
      db.createObjectStore('journalCache', { keyPath: 'path' });
      db.createObjectStore('outbox', { keyPath: 'id' }).createIndex('bySeq', 'seq', {
        unique: false,
      });
      db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** The v2 schema exactly as it shipped: v1 plus the bare-keyed content cache. */
function openV2(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('meridian', 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('state');
      db.createObjectStore('journalCache', { keyPath: 'path' });
      db.createObjectStore('outbox', { keyPath: 'id' }).createIndex('bySeq', 'seq', {
        unique: false,
      });
      db.createObjectStore('meta');
      db.createObjectStore('contentCache', { keyPath: 'path' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** The v3 schema exactly as it shipped: v2 with its content cache keyed by repo. */
function openV3(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('meridian', 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (db.objectStoreNames.length > 0) return;
      db.createObjectStore('state');
      db.createObjectStore('journalCache', { keyPath: 'path' });
      db.createObjectStore('outbox', { keyPath: 'id' }).createIndex('bySeq', 'seq', {
        unique: false,
      });
      db.createObjectStore('meta');
      db.createObjectStore('contentCache', { keyPath: 'path' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Reads one record by its raw key, which is the whole point of these tests. */
function getRaw(db: IDBDatabase, store: string, key: IDBValidKey): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function resetDb(): Promise<void> {
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('meridian');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('deleteDatabase failed'));
    req.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
}

function put(db: IDBDatabase, store: string, value: unknown, key?: IDBValidKey): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

describe('opening a v1 database at the current version', () => {
  it('adds the content cache and leaves everything else where it was', async () => {
    await resetDb();
    const v1 = await openV1();
    await put(v1, 'state', { habit: { a: { name: 'run' } } }, 'current');
    await put(v1, 'journalCache', {
      path: 'journal/2026-08.laptop.jsonl',
      text: '{"id":"e1"}\n',
      sha: 'sha-1',
      fetchedAt: 7,
    });
    await put(v1, 'outbox', { id: 'e1', seq: 4, entity: 'habit' });
    await put(v1, 'meta', 'laptop', 'deviceId');
    await put(v1, 'meta', 4, 'seq');
    v1.close();

    const db = await openDb();

    expect(db.version).toBe(CURRENT_VERSION);
    for (const store of V1_STORES) expect(db.objectStoreNames.contains(store)).toBe(true);
    expect(db.objectStoreNames.contains('contentCache')).toBe(true);

    // The records, not just the stores.
    await expect(getState()).resolves.toEqual({ habit: { a: { name: 'run' } } });
    await expect(getMeta('deviceId')).resolves.toBe('laptop');
    await expect(getMeta('seq')).resolves.toBe(4);
    await expect(outboxSize()).resolves.toBe(1);
    await expect(peekOutbox()).resolves.toEqual([{ id: 'e1', seq: 4, entity: 'habit' }]);

    const cached = await allCachedFiles();
    expect(cached).toHaveLength(1);
    expect(cached[0].sha).toBe('sha-1');

    // And the index the outbox drains in order by is still an index.
    const outbox = db.transaction('outbox', 'readonly').objectStore('outbox');
    expect(Array.from(outbox.indexNames)).toContain('bySeq');

    // The new store works.
    await putCachedContent('newsletters', {
      path: 'state/gists.md',
      text: 'a | b',
      sha: 'g1',
      fetchedAt: 9,
    });
    await expect(getCachedContent('newsletters', 'state/gists.md')).resolves.toMatchObject({
      sha: 'g1',
    });
  });
});

describe('opening a v2 database at the current version', () => {
  it('namespaces every content-cache key and rewrites nothing else about the record', async () => {
    await resetDb();
    const v2 = await openV2();

    // Two files with the prose and the accents the decoder exists for: if the
    // upgrade round-trips them through anything, this is where it shows.
    const gists = {
      path: 'state/gists.md',
      text: '2026-08-21--lex-asia | a piece about the région\n',
      sha: 'g1',
      fetchedAt: 111,
    };
    const brief = {
      path: 'state/briefs/2026-08-25.md',
      text: '# brief — 25 Aug\n\nsomething happened.\n',
      sha: 'b1',
      fetchedAt: 222,
    };
    await put(v2, 'contentCache', gists);
    await put(v2, 'contentCache', brief);

    // The journal side rides along untouched, as it did through v2.
    await put(v2, 'outbox', { id: 'e9', seq: 12 });
    await put(v2, 'meta', 'phone', 'deviceId');
    // And the sync scalars v3 drops.
    await put(v2, 'meta', 'head-abc', 'nlHeadSha');
    await put(v2, 'meta', [{ path: 'state/gists.md', sha: 'g1', size: 4 }], 'nlTree');
    await put(v2, 'meta', 999, 'nlTreeFetchedAt');
    v2.close();

    const db = await openDb();
    expect(db.version).toBe(CURRENT_VERSION);

    // Read back through the accessor: the path comes out bare, the rest whole.
    await expect(getCachedContent('newsletters', gists.path)).resolves.toEqual(gists);
    await expect(getCachedContent('newsletters', brief.path)).resolves.toEqual(brief);

    // And read back by raw key, because the accessor would hide a key that
    // never actually moved.
    expect(await getRaw(db, 'contentCache', 'newsletters:state/gists.md')).toEqual({
      ...gists,
      path: 'newsletters:state/gists.md',
    });
    expect(await getRaw(db, 'contentCache', 'state/gists.md')).toBeUndefined();

    // The diff the next sync runs on sees bare paths, so nothing looks stale.
    expect(await cachedContentShas('newsletters')).toEqual(
      new Map([
        ['state/gists.md', 'g1'],
        ['state/briefs/2026-08-25.md', 'b1'],
      ])
    );
    // The other mirror's namespace is empty, not a copy of this one.
    expect(await cachedContentShas('calendar-data')).toEqual(new Map());

    // The journal side survived the rename it had no part in.
    await expect(getMeta('deviceId')).resolves.toBe('phone');
    await expect(outboxSize()).resolves.toBe(1);

    // The v2 sync scalars are gone rather than left to be read by accident.
    for (const key of ['nlHeadSha', 'nlTree', 'nlTreeFetchedAt']) {
      expect(await getRaw(db, 'meta', key)).toBeUndefined();
    }
  });
});

/** One record in every v3 store, the unpushed edit in the outbox above all. */
async function fillV3(db: IDBDatabase): Promise<void> {
  await put(db, 'state', { habit: { a: { name: 'run' } } }, 'current');
  await put(db, 'journalCache', {
    path: 'journal/2027-01.laptop.jsonl',
    text: '{"id":"e1"}\n',
    sha: 'sha-1',
    fetchedAt: 7,
  });
  await put(db, 'outbox', { id: 'e1', seq: 4, entity: 'pulse' });
  await put(db, 'meta', 'laptop', 'deviceId');
  await put(db, 'meta', 4, 'seq');
  await put(db, 'contentCache', {
    path: 'newsletters:state/gists.md',
    text: 'a | b',
    sha: 'g1',
    fetchedAt: 9,
  });
}

async function expectV3Intact(): Promise<void> {
  await expect(getState()).resolves.toEqual({ habit: { a: { name: 'run' } } });
  await expect(peekOutbox()).resolves.toEqual([{ id: 'e1', seq: 4, entity: 'pulse' }]);
  await expect(getMeta('deviceId')).resolves.toBe('laptop');
  await expect(getMeta('seq')).resolves.toBe(4);
  await expect(allCachedFiles()).resolves.toHaveLength(1);
  await expect(getCachedContent('newsletters', 'state/gists.md')).resolves.toEqual({
    path: 'state/gists.md',
    text: 'a | b',
    sha: 'g1',
    fetchedAt: 9,
  });
}

describe('opening a v3 database at the current version', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('adds the pending store, empty, and leaves every other record where it was', async () => {
    await resetDb();
    const v3 = await openV3();
    await fillV3(v3);
    v3.close();

    const db = await openDb();

    expect(db.version).toBe(CURRENT_VERSION);
    expect(Array.from(db.objectStoreNames).sort()).toEqual([...V3_STORES, 'pendingAudio'].sort());
    await expectV3Intact();
    await expect(listPendingCaptures()).resolves.toEqual([]);

    // And the new store takes a record.
    await putPendingCapture({
      id: 'capture-1',
      startedAt: '2027-01-12T06:15:00.000Z',
      state: 'waiting',
      mime: null,
      bytes: 0,
      durationMs: 0,
      text: 'the gate is open',
      heardBy: null,
      saved: false,
      updatedAt: 1,
    });
    await expect(listPendingCaptures()).resolves.toHaveLength(1);
    await expect(getPendingAudio('capture-1')).resolves.toEqual([]);
  });

  it('goes ahead when the old tab steps aside, as every build since v1 does', async () => {
    await resetDb();
    const oldTab = await openV3();
    await fillV3(oldTab);
    oldTab.onversionchange = () => oldTab.close();

    const db = await openDb();

    expect(db.version).toBe(CURRENT_VERSION);
    await expectV3Intact();
  });

  it('reports a tab that will not step aside instead of hanging, and recovers once it is closed', async () => {
    await resetDb();
    const oldTab = await openV3();
    await fillV3(oldTab);
    // No `onversionchange`: this tab keeps its connection through the request.

    const refusal = await openDb().then(
      () => null,
      (error: unknown) => error
    );
    expect(refusal).toBeInstanceOf(DbError);
    expect((refusal as DbError).kind).toBe('open');
    expect((refusal as DbError).message).toContain('another tab');

    oldTab.close();

    // The refusal is not remembered: the next call opens, upgrades, and finds
    // everything the old tab left.
    expect((await openDb()).version).toBe(CURRENT_VERSION);
    await expectV3Intact();
  });

  it('leaves v3 whole and usable when the upgrade fails, and succeeds when it is next tried', async () => {
    await resetDb();
    const v3 = await openV3();
    await fillV3(v3);
    v3.close();

    const create = IDBDatabase.prototype.createObjectStore;
    vi.spyOn(IDBDatabase.prototype, 'createObjectStore').mockImplementation(function (
      this: IDBDatabase,
      name: string,
      options?: IDBObjectStoreParameters
    ) {
      if (name === 'pendingAudio') throw new Error('no room for another store');
      return create.call(this, name, options);
    });
    await expect(openDb()).rejects.toBeInstanceOf(DbError);
    vi.restoreAllMocks();

    // The upgrade is one transaction, so a build that only knows v3 still opens
    // it, reads it, and can still queue an edit.
    const again = await openV3();
    expect(again.version).toBe(3);
    expect(Array.from(again.objectStoreNames).sort()).toEqual([...V3_STORES].sort());
    expect(await getRaw(again, 'outbox', 'e1')).toEqual({ id: 'e1', seq: 4, entity: 'pulse' });
    await put(again, 'outbox', { id: 'e2', seq: 5, entity: 'pulse' });
    again.close();

    expect((await openDb()).version).toBe(CURRENT_VERSION);
    await expect(outboxSize()).resolves.toBe(2);
    await enqueue([{ id: 'e3', seq: 6 }]);
    await expect(outboxSize()).resolves.toBe(3);
  });
});
