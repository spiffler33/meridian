/**
 * IndexedDB local layer.
 *
 * The working copy of Meridian's data: the folded state, the journal file
 * cache, the outbox of unpushed events, and a handful of scalars. GitHub is
 * the durable store; this is the fast, offline-capable copy.
 *
 * Beside it, in a database of its own, is what has been said or typed and is
 * not a note yet. That is a copy of nothing: this device is the only place it is.
 *
 * Browser storage is IndexedDB only. No wrapper library — the IDBRequest
 * promise-wrapping below is the whole of it.
 */

import type { GitReadRepo } from './gitread'
import { randomToken } from './random'

const DB_NAME = 'meridian'
/**
 * v2 added `contentCache` for the read-only newsletters repo. v3 namespaces
 * that store's keys by repo, because a second mirror now shares it.
 */
const DB_VERSION = 3

/**
 * Captures that are not notes yet, kept apart from everything above.
 *
 * Because of what a version number does. A browser will not open a database at
 * a lower version than the one it holds, so a store added to `meridian` could
 * never be taken back: the build from before it would be locked out of its own
 * outbox. This way `meridian` stays as the last release left it, and a build
 * that has never heard of this database does not open it.
 *
 * Builds made while this was being written did keep the store in `meridian`, as
 * a v4. None was released, and there is deliberately no way back down from one:
 * a test profile that has it is one to throw away.
 */
const CAPTURE_DB_NAME = 'meridian-capture'
const CAPTURE_DB_VERSION = 1

/**
 * How long capture waits for its database to open before going on without it. A
 * browser can leave an open unanswered, and then the sheet would say it was
 * opening the microphone for as long as anyone looked at it.
 */
const CAPTURE_PATIENCE_MS = 3000

const STATE = 'state'
const JOURNAL_CACHE = 'journalCache'
const OUTBOX = 'outbox'
const META = 'meta'
const CONTENT_CACHE = 'contentCache'
const PENDING_AUDIO = 'pendingAudio'

/**
 * Separates the repo from the path inside a `contentCache` key. A colon cannot
 * appear in a git path, so the split is unambiguous — a machine-defined format,
 * not a guess about the text.
 */
const CACHE_NAMESPACE_SEPARATOR = ':'

const BY_SEQ = 'bySeq'
const STATE_KEY = 'current'
const DEVICE_ID_LENGTH = 8

type StoreName =
  | typeof STATE
  | typeof JOURNAL_CACHE
  | typeof OUTBOX
  | typeof META
  | typeof CONTENT_CACHE
  | typeof PENDING_AUDIO

/** Scalars kept in the `meta` store. */
export type MetaKey =
  | 'deviceId'
  | 'seq'
  | 'token'
  | 'lastBackupAt'
  | 'lastBackupError'
  /** `GitHubErrorKind` for the failure above, when it came from GitHub at all. */
  | 'lastBackupErrorKind'
  /** A local state-cache write that failed. Separate: a good push must not clear it. */
  | 'lastStateError'
  /**
   * When this device last had the whole journal as it then stood (epoch ms).
   * Until it is there, or when it is from before the months a warm pull looks
   * at, months may be missing with nothing to show it, so the pull is of
   * everything (sync.ts).
   */
  | 'pulledWholeAt'
  | 'theme'
  | 'skippedContextPrompt'
  /**
   * The `CODER_REV` this device has already brought its pulses up to.
   *
   * Device-local because it is bookkeeping about work this device did, not a
   * fact about the data — the rev each pulse was coded at lives on the pulse.
   * Absent means "never caught up", which is correct for a fresh device: it
   * folds the journal, sees rows below the current rev, and re-codes them once.
   */
  | 'codedAtRev'
  /**
   * The Claude API key. Device-local on purpose: `meta` is the one store that
   * is never journalled, so the key cannot reach the data repo.
   */
  | 'claudeApiKey'
  /**
   * The OpenAI API key, for turning a recording into words (`src/pulse/voiceKey.ts`).
   * Device-local for the same reason, and a different key from the one above:
   * clearing either must not disarm the other.
   */
  | 'openaiApiKey'
  /**
   * The read-only PAT for the mirror repos. A different grant from `token`,
   * and kept apart from it for that reason: clearing one must not silently
   * disarm the other. One token now selects both mirrors; the name predates
   * the second and is kept so no device has to re-enter the PAT.
   */
  | 'newslettersToken'
  /**
   * Per-mirror sync bookkeeping, one set per repo in `GitReadRepo`.
   *
   * `headSha` is the commit the last completed sync saw — the whole freshness
   * check. `fetchedAt` is when that sync completed, epoch ms. `tree` is that
   * commit's tree trimmed to path/sha/size, cached because a mirror has to
   * describe itself with no network at all and the file list is the tree's to
   * give.
   */
  | `gitread:${GitReadRepo}:headSha`
  | `gitread:${GitReadRepo}:fetchedAt`
  | `gitread:${GitReadRepo}:tree`
  /**
   * Meridian 2027's device-local scalars, namespaced by their owner so two
   * areas of the app cannot collide on a name.
   *
   * `direction:*` — the device-only profile (a private settings import that
   * the owner has not chosen to save to the journal lives here and nowhere
   * else), the last command Now can undo, and the receipt of the last import.
   *
   * `pulse:*` — capture's own settings and bookkeeping. Recorded audio itself
   * is never a scalar and never lives in `meta`.
   *
   * Like everything in this store these are never journalled, never pushed,
   * and never leave the device.
   */
  | `direction:${string}`
  | `pulse:${string}`

/** A cached journal file as fetched from the data repo. */
export type JournalCacheRecord = {
  path: string
  text: string
  sha: string | null
  fetchedAt: number
}

/**
 * A cached file from a mirror repo. `sha` is the blob sha the content came
 * from, which is what the next sync diffs against — never a commit sha.
 *
 * `path` is the plain repo path in and out. The repo namespace belongs to the
 * key alone and is added and stripped by the accessors below, so no caller
 * has to remember to apply it — and none can forget.
 */
export type ContentCacheRecord = {
  path: string
  text: string
  sha: string
  fetchedAt: number
}

/**
 * The minimum an outbox row must carry: an id to key it by and a seq to drain
 * it in order. Journal events satisfy this structurally; the full event type
 * lives in journal.ts and is deliberately not imported here.
 */
export type OutboxRecord = {
  id: string
  seq: number
}

// --- errors ----------------------------------------------------------------

/** Why a call failed, for callers that need to branch rather than just report. */
export type DbErrorKind = 'invalidRecord' | 'transaction' | 'open' | 'unsupported'

/**
 * Every rejection this module raises itself. IndexedDB hands back `null` at
 * least as often as it hands back a reason, so the one thing this guarantees
 * is a non-empty `message`.
 */
export class DbError extends Error {
  kind: DbErrorKind

  constructor(kind: DbErrorKind, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'DbError'
    this.kind = kind
  }
}

/** Readable text for whatever IndexedDB gave us, which is frequently nothing. */
function reasonText(reason: unknown): string {
  if (typeof reason === 'string') return reason
  if (reason === null || reason === undefined) return ''
  const like = reason as { name?: unknown; message?: unknown }
  const name = typeof like.name === 'string' ? like.name : ''
  const message = typeof like.message === 'string' ? like.message : ''
  if (name.length > 0 && message.length > 0) return `${name}: ${message}`
  return name.length > 0 ? name : message
}

function dbError(kind: DbErrorKind, what: string, reason?: unknown): DbError {
  const detail = reasonText(reason)
  return new DbError(
    kind,
    detail.length > 0 ? `${what}: ${detail}` : `${what}: IndexedDB reported no reason`,
    { cause: reason ?? undefined }
  )
}

// --- connections -----------------------------------------------------------

/** One database, and this tab's connection to it. */
interface Connection {
  /** Opens (and creates on first run) the database. Idempotent; caches the handle. */
  open: () => Promise<IDBDatabase>
  /**
   * Drops the cached promise when the connection behind it is dead. Guarded on
   * identity so a reopen that has already happened is never clobbered.
   */
  invalidate: (dead: IDBDatabase) => void
  /** Closes the cached handle. The next call to any accessor reopens. */
  close: () => Promise<void>
}

/** The same answer, or a refusal if there has been none after `ms`. */
function within<T>(answer: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(dbError('open', 'the database did not answer', 'gave up waiting')),
      ms
    )
    const settled = () => clearTimeout(timer)
    answer.then(settled, settled)
    answer.then(resolve, reject)
  })
}

function connection(
  name: string,
  version: number,
  upgrade: (db: IDBDatabase, tx: IDBTransaction | null, oldVersion: number) => void,
  patienceMs?: number
): Connection {
  let dbPromise: Promise<IDBDatabase> | null = null
  let openHandle: IDBDatabase | null = null

  function invalidate(dead: IDBDatabase): void {
    if (openHandle !== dead) return
    openHandle = null
    dbPromise = null
  }

  function request(): Promise<IDBDatabase> {
    return new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name, version)
      req.onupgradeneeded = (event) => upgrade(req.result, req.transaction, event.oldVersion)
      // Another tab is holding an older version open. Without this the promise
      // never settles and the app freezes with nothing to show for it.
      req.onblocked = () =>
        reject(
          dbError('open', 'another tab is holding an older version of the database open')
        )
      req.onsuccess = () => {
        const db = req.result
        // The connection can die out of band — storage pressure, or the user
        // clearing site data. Every transaction on a dead handle throws
        // synchronously, so it must not stay cached.
        db.onclose = () => invalidate(db)
        // Step aside so another tab's schema upgrade can proceed.
        db.onversionchange = () => {
          invalidate(db)
          db.close()
        }
        openHandle = db
        resolve(db)
      }
      req.onerror = () => reject(dbError('open', 'could not open the database', req.error))
    })
  }

  function open(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise
    const opening = request()
    const answer = patienceMs === undefined ? opening : within(opening, patienceMs)
    dbPromise = answer
    opening.then(
      // Late is still open. Until then everyone who asks is told no at once,
      // rather than each waiting their own turn to be told it.
      () => {
        if (dbPromise === answer) dbPromise = opening
      },
      // A failed open must not poison the cache for the rest of the session.
      () => {
        if (dbPromise === answer) dbPromise = null
      }
    )
    return answer
  }

  async function close(): Promise<void> {
    const pending = dbPromise
    dbPromise = null
    openHandle = null
    if (!pending) return
    const db = await pending.catch(() => null)
    db?.close()
  }

  return { open, invalidate, close }
}

/**
 * v2 → v3: every `contentCache` key gains its repo namespace.
 *
 * A v2 database only ever held newsletters files, so every bare key is one of
 * those.
 *
 * The record's `path` field *is* the key (the store's keyPath), which is why
 * this is a delete and a put rather than `cursor.update()`: updating a record
 * to a value whose key path evaluates to a different key is a DataError, and
 * it aborts the whole upgrade transaction.
 *
 * A cursor rather than getAll/putAll because this runs inside the upgrade the
 * app is blocked on: the records stream past one at a time rather than the
 * whole corpus being materialised at once on a phone. Putting a record back
 * under a name that sorts after the cursor means the cursor can reach it
 * again — `isNamespaced` is what makes that a no-op rather than a double
 * prefix.
 */
function upgradeContentCacheKeys(tx: IDBTransaction, oldVersion: number): void {
  if (oldVersion === 0 || oldVersion >= 3) return
  const store = tx.objectStore(CONTENT_CACHE)
  const req = store.openCursor()
  req.onsuccess = () => {
    const cursor = req.result
    if (!cursor) return
    const record = cursor.value as ContentCacheRecord
    if (record && typeof record.path === 'string' && !isNamespaced(record.path)) {
      cursor.delete()
      store.put({ ...record, path: cacheKey('newsletters', record.path) })
    }
    cursor.continue()
  }

  // The v2 sync scalars are dropped rather than renamed. What they buy is one
  // tree fetch, on one open, and carrying a key the type no longer admits is
  // how a stale tree gets read back years later by a typo.
  const meta = tx.objectStore(META)
  for (const key of ['nlHeadSha', 'nlTree', 'nlTreeFetchedAt']) meta.delete(key)
}

function upgradeMeridian(db: IDBDatabase, tx: IDBTransaction | null, oldVersion: number): void {
  if (!db.objectStoreNames.contains(STATE)) {
    db.createObjectStore(STATE)
  }
  if (!db.objectStoreNames.contains(JOURNAL_CACHE)) {
    db.createObjectStore(JOURNAL_CACHE, { keyPath: 'path' })
  }
  if (!db.objectStoreNames.contains(OUTBOX)) {
    const outbox = db.createObjectStore(OUTBOX, { keyPath: 'id' })
    outbox.createIndex(BY_SEQ, 'seq', { unique: false })
  }
  if (!db.objectStoreNames.contains(META)) {
    db.createObjectStore(META)
  }
  // v2. Every store above is created only where absent, so a v1 database
  // arrives here with its four stores and their records untouched and
  // leaves with a fifth, empty one.
  if (!db.objectStoreNames.contains(CONTENT_CACHE)) {
    db.createObjectStore(CONTENT_CACHE, { keyPath: 'path' })
  }
  // v3. Keys in the content cache gain a repo namespace. Only that: the
  // text and the sha of every cached file are rewritten byte for byte,
  // under the key they will be read by from here on.
  if (tx) upgradeContentCacheKeys(tx, oldVersion)
}

const meridian = connection(DB_NAME, DB_VERSION, upgradeMeridian)

const captures = connection(
  CAPTURE_DB_NAME,
  CAPTURE_DB_VERSION,
  (db) => {
    db.createObjectStore(PENDING_AUDIO)
  },
  CAPTURE_PATIENCE_MS
)

export function openDb(): Promise<IDBDatabase> {
  return meridian.open()
}

/** Capture's own. Rejects if it has not opened in `CAPTURE_PATIENCE_MS`. */
export function openCaptureDb(): Promise<IDBDatabase> {
  return captures.open()
}

/** Closes both databases. The next call to any accessor reopens the one it needs. */
export async function closeDb(): Promise<void> {
  await Promise.all([meridian.close(), captures.close()])
}

// --- request / transaction plumbing ---------------------------------------

/**
 * Asks for `strict` durability where the engine takes it. Some engines reject
 * the options argument outright, and a plain transaction is still correct —
 * just not flushed to disk on commit — so fall back rather than throw.
 */
function startTx(
  db: IDBDatabase,
  store: StoreName,
  mode: IDBTransactionMode,
  strict: boolean
): IDBTransaction {
  if (strict) {
    try {
      return db.transaction(store, mode, { durability: 'strict' })
    } catch {
      // Unsupported argument, or a dead handle — the plain call below decides
      // which, and rethrows if the handle is the problem.
    }
  }
  return db.transaction(store, mode)
}

/**
 * Starts a transaction, reopening once if the cached handle turned out to be
 * dead. `db.transaction()` throws synchronously on a closed connection, and
 * the connection can die in the gap between `await open()` and this call.
 */
async function beginTx(
  store: StoreName,
  mode: IDBTransactionMode,
  strict = false
): Promise<IDBTransaction> {
  const database = store === PENDING_AUDIO ? captures : meridian
  let last: unknown = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const db = await database.open()
    try {
      return startTx(db, store, mode, strict)
    } catch (error) {
      last = error
      database.invalidate(db)
    }
  }
  throw dbError('open', `could not start a ${mode} transaction on "${store}"`, last)
}

function requestDone<T>(req: IDBRequest<T>, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(dbError('transaction', `reading "${what}" failed`, req.error))
  })
}

function txDone(tx: IDBTransaction, what: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let requestError: unknown = null
    tx.oncomplete = () => resolve()
    tx.onerror = (event) => {
      // `tx.error` is still null while the error event propagates, so
      // rejecting here would throw the reason away. Keep the failing request's
      // error and let the abort that always follows settle the promise.
      const source = event.target as { error?: unknown } | null
      requestError = source?.error ?? requestError
    }
    tx.onabort = () =>
      reject(dbError('transaction', `transaction on "${what}" failed`, tx.error ?? requestError))
  })
}

function abortQuietly(tx: IDBTransaction): void {
  try {
    tx.abort()
  } catch {
    // Already finished; there is nothing left to roll back.
  }
}

async function read<T>(store: StoreName, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = await beginTx(store, 'readonly')
  return requestDone(run(tx.objectStore(store)), store)
}

/** Resolves only once the transaction has committed, never merely on request success. */
async function write(store: StoreName, run: (s: IDBObjectStore) => void): Promise<void> {
  const tx = await beginTx(store, 'readwrite')
  const committed = txDone(tx, store)
  try {
    run(tx.objectStore(store))
  } catch (error) {
    // A throw part-way through a batch would otherwise commit the records
    // written before it and drop the rest. Abort so the batch is
    // all-or-nothing, and report the real cause rather than the AbortError.
    committed.catch(() => undefined)
    abortQuietly(tx)
    throw error instanceof Error
      ? error
      : dbError('transaction', `writing to "${store}" failed`, error)
  }
  return committed
}

// --- state -----------------------------------------------------------------

/** The folded state, or undefined before the first fold. */
export function getState<T = unknown>(): Promise<T | undefined> {
  return read<T | undefined>(STATE, (s) => s.get(STATE_KEY))
}

export function setState(state: unknown): Promise<void> {
  return write(STATE, (s) => {
    s.put(state, STATE_KEY)
  })
}

// --- meta ------------------------------------------------------------------

export function getMeta<T>(key: MetaKey, fallback: T): Promise<T>
export function getMeta<T>(key: MetaKey): Promise<T | undefined>
export async function getMeta<T>(key: MetaKey, fallback?: T): Promise<T | undefined> {
  const value = await read<T | undefined>(META, (s) => s.get(key))
  return value === undefined ? fallback : value
}

export function setMeta(key: MetaKey, value: unknown): Promise<void> {
  return write(META, (s) => {
    s.put(value, key)
  })
}

// Reloading between two transactions could leave a failure with no reason.
export function setBackupFailure(detail: string, kind: string | null): Promise<void> {
  return write(META, store => {
    store.put(detail, 'lastBackupError')
    if (kind === null) store.delete('lastBackupErrorKind')
    else store.put(kind, 'lastBackupErrorKind')
  })
}

export function deleteMeta(key: MetaKey): Promise<void> {
  return write(META, (s) => {
    s.delete(key)
  })
}

/**
 * A fresh device id: the first `DEVICE_ID_LENGTH` characters of whatever
 * `randomToken` could mint. Same alphabet, same length either way — the
 * fallback asks for exactly half as many bytes as the id has characters, so
 * the slice takes all of it.
 */
function newDeviceId(): string {
  const token = randomToken(DEVICE_ID_LENGTH / 2)
  if (token === null) {
    throw new DbError(
      'unsupported',
      'this browser exposes no crypto random source, so no device id can be minted'
    )
  }
  return token.slice(0, DEVICE_ID_LENGTH)
}

/**
 * This device's short id, created on first call and stable thereafter.
 * Read and create share one transaction so two concurrent callers cannot
 * mint two different ids.
 */
export async function getDeviceId(): Promise<string> {
  const tx = await beginTx(META, 'readwrite', true)
  const store = tx.objectStore(META)
  let deviceId = ''
  let failure: Error | null = null
  const req = store.get('deviceId')
  req.onsuccess = () => {
    const existing: unknown = req.result
    if (typeof existing === 'string' && existing.length > 0) {
      deviceId = existing
      return
    }
    try {
      deviceId = newDeviceId()
      store.put(deviceId, 'deviceId')
    } catch (error) {
      // A throw inside onsuccess reaches the caller as a bare, message-less
      // AbortError. Carry the real reason out by hand.
      failure =
        error instanceof Error
          ? error
          : dbError('unsupported', 'could not mint a device id', error)
      abortQuietly(tx)
    }
  }
  try {
    await txDone(tx, META)
  } catch (error) {
    if (failure !== null) throw failure
    throw error
  }
  return deviceId
}

/**
 * The next per-device sequence number.
 *
 * Durability rule: the incremented counter is committed BEFORE the number is
 * handed out. A crash between handing out a seq and persisting it would let
 * two events share a seq and silently corrupt fold order — so we resolve on
 * transaction completion, not on request success. Read and write share one
 * readwrite transaction, which IndexedDB serialises against concurrent ones.
 *
 * `complete` means committed to the database, not flushed to disk: Chromium
 * defaults IndexedDB to relaxed durability, where a power cut can roll the
 * counter back and hand the same seq out twice. Asking for `strict` closes
 * that window on engines that support it; where they do not, the guarantee is
 * only as strong as the engine's default flush.
 */
export async function nextSeq(): Promise<number> {
  const tx = await beginTx(META, 'readwrite', true)
  const store = tx.objectStore(META)
  let next = 0
  const req = store.get('seq')
  req.onsuccess = () => {
    const current: unknown = req.result
    next = (typeof current === 'number' ? current : 0) + 1
    store.put(next, 'seq')
  }
  await txDone(tx, META)
  return next
}

// --- token -----------------------------------------------------------------

export function getToken(): Promise<string | undefined> {
  return getMeta<string>('token')
}

export function setToken(token: string): Promise<void> {
  return setMeta('token', token)
}

export function clearToken(): Promise<void> {
  return deleteMeta('token')
}

// --- outbox ----------------------------------------------------------------

/**
 * An outbox row needs a usable primary key and a usable index key. IndexedDB
 * indexes are sparse: a row whose `seq` is not a valid key is stored but never
 * indexed, so `peekOutbox` never sees it, `outboxSize` keeps counting it, and
 * it is never pushed and never removed — the unpushed counter sticks forever.
 */
function assertQueueable(record: unknown, index: number): void {
  const candidate = record as Partial<OutboxRecord> | null | undefined
  const id = candidate?.id
  if (typeof id !== 'string' || id.length === 0) {
    throw new DbError(
      'invalidRecord',
      `outbox record at index ${index} has no id; nothing was queued`
    )
  }
  const seq = candidate?.seq
  if (typeof seq !== 'number' || !Number.isFinite(seq)) {
    throw new DbError(
      'invalidRecord',
      `outbox record "${id}" has a seq that is not a finite number; nothing was queued`
    )
  }
}

export async function enqueue<T extends OutboxRecord>(events: readonly T[]): Promise<void> {
  // The whole batch is checked before a transaction opens, so a bad record
  // commits nothing at all.
  events.forEach(assertQueueable)
  return write(OUTBOX, (s) => {
    for (const event of events) s.put(event)
  })
}

/** Unpushed events in `seq` order, oldest first. */
export function peekOutbox<T extends OutboxRecord = OutboxRecord>(limit?: number): Promise<T[]> {
  // `getAll(query, 0)` means "no limit" to IndexedDB. A drain loop asking for
  // none of its remaining budget must get none, not the entire outbox.
  if (limit !== undefined && limit <= 0) return Promise.resolve([])
  return read<T[]>(OUTBOX, (s) => s.index(BY_SEQ).getAll(null, limit) as IDBRequest<T[]>)
}

export function removeFromOutbox(ids: readonly string[]): Promise<void> {
  return write(OUTBOX, (s) => {
    for (const id of ids) s.delete(id)
  })
}

export function outboxSize(): Promise<number> {
  return read<number>(OUTBOX, (s) => s.count())
}

// --- journal cache ---------------------------------------------------------

export function getCachedFile(path: string): Promise<JournalCacheRecord | undefined> {
  return read<JournalCacheRecord | undefined>(JOURNAL_CACHE, (s) => s.get(path))
}

export function putCachedFile(record: JournalCacheRecord): Promise<void> {
  return write(JOURNAL_CACHE, (s) => {
    s.put(record)
  })
}

export function allCachedFiles(): Promise<JournalCacheRecord[]> {
  return read<JournalCacheRecord[]>(JOURNAL_CACHE, (s) => s.getAll())
}

// --- mirror content cache --------------------------------------------------

/**
 * The key one mirror's file is stored under: `<repo>:<path>`.
 *
 * Two mirrors share one store, and `events.json` is a plausible path in either
 * of them. Without the namespace the second repo to sync would overwrite the
 * first's file and then diff its own sha against it forever.
 */
function cacheKey(repo: GitReadRepo, path: string): string {
  return `${repo}${CACHE_NAMESPACE_SEPARATOR}${path}`
}

/** Whether a stored key already carries a namespace. Only the upgrade asks. */
function isNamespaced(key: string): boolean {
  const cut = key.indexOf(CACHE_NAMESPACE_SEPARATOR)
  if (cut === -1) return false
  const head = key.slice(0, cut)
  return head === 'newsletters' || head === 'calendar-data'
}

/** Strips the namespace a key was written with, restoring the repo path. */
function cachePath(repo: GitReadRepo, key: string): string {
  const prefix = cacheKey(repo, '')
  return key.startsWith(prefix) ? key.slice(prefix.length) : key
}

export async function getCachedContent(
  repo: GitReadRepo,
  path: string
): Promise<ContentCacheRecord | undefined> {
  const record = await read<ContentCacheRecord | undefined>(CONTENT_CACHE, (s) =>
    s.get(cacheKey(repo, path))
  )
  return record ? { ...record, path } : undefined
}

export function putCachedContent(
  repo: GitReadRepo,
  record: ContentCacheRecord
): Promise<void> {
  return write(CONTENT_CACHE, (s) => {
    s.put({ ...record, path: cacheKey(repo, record.path) })
  })
}

/**
 * One mirror's cached paths and the shas they hold, and nothing else.
 *
 * A cursor rather than `getAll` on purpose: the answer this is asked for is a
 * few kilobytes of shas, while the store it reads can hold megabytes of prose
 * once raw entries have been opened. `getAll` would materialise all of it at
 * once to throw the text away.
 */
export async function cachedContentShas(repo: GitReadRepo): Promise<Map<string, string>> {
  const tx = await beginTx(CONTENT_CACHE, 'readonly')
  const prefix = cacheKey(repo, '')
  const req = tx.objectStore(CONTENT_CACHE).openCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`))
  const shas = new Map<string, string>()
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      const cursor = req.result
      if (!cursor) {
        resolve(shas)
        return
      }
      const record = cursor.value as ContentCacheRecord
      if (record && typeof record.path === 'string' && typeof record.sha === 'string') {
        shas.set(cachePath(repo, record.path), record.sha)
      }
      cursor.continue()
    }
    req.onerror = () =>
      reject(dbError('transaction', `reading "${CONTENT_CACHE}" failed`, req.error))
  })
}

// --- pending captures ------------------------------------------------------

/**
 * One capture that is not a pulse yet: a recording nobody has typed out, words
 * nobody has saved, or both.
 *
 * It lives here and nowhere else. This database is never journalled, never pushed
 * and never cached by the service worker, and nothing in it leaves the device.
 */
export type PendingCaptureRecord = {
  /** Minted when the capture began. The id its pulse will carry, which is what makes a retry safe. */
  id: string
  /** ISO instant the owner began. Becomes the pulse's `at`. */
  startedAt: string
  /** `recording` until the recorder finished. Still that on a later open means it never got to. */
  state: 'recording' | 'waiting'
  /** Null when there is no audio. */
  mime: string | null
  /** Audio stored so far. */
  bytes: number
  durationMs: number
  /** Whatever words there are: typed so far, or heard and not yet accepted. */
  text: string
  /** Who produced `text`, when it was a recogniser rather than the owner. */
  heardBy: string | null
  /** The pulse carrying this id is durable. Only the clearing-up is still owed. */
  saved: boolean
  /** Epoch ms of the last write to this record. */
  updatedAt: number
}

export type PendingCapturePatch = Partial<Omit<PendingCaptureRecord, 'id' | 'startedAt'>>

/**
 * Two kinds of row share the store, told apart by the first part of their key:
 * `['capture', id]` holds a record, `['audio', id, n]` one piece of its sound.
 *
 * Apart, because they are read for different reasons. Everything that asks what
 * is waiting wants a few hundred bytes per capture and not the megabytes behind
 * them, and a recorder adding its fortieth piece should not have to rewrite the
 * first thirty-nine. Together, in one store, because a capture and its sound
 * have to go in one transaction or a crash could leave either without the other.
 *
 * The pieces are `ArrayBuffer`s rather than Blobs. An engine may keep a stored
 * Blob as a reference to a file of its own and lose the file; bytes are stored
 * in the record itself.
 */
const captureKey = (id: string): IDBValidKey => ['capture', id]
const audioKey = (id: string, index: number): IDBValidKey => ['audio', id, index]

/** Every key beginning with `prefix`. An array sorts after any string or number, so `[]` closes the range. */
function under(...prefix: string[]): IDBKeyRange {
  return IDBKeyRange.bound(prefix, [...prefix, []])
}

/** Begin keeping a capture, or replace the record of one. Its audio is untouched. */
export function putPendingCapture(record: PendingCaptureRecord): Promise<void> {
  return write(PENDING_AUDIO, (s) => {
    s.put(record, captureKey(record.id))
  })
}

/**
 * Change a record that is still there, and say whether it was.
 *
 * Looking and writing share one transaction. A draft saved a moment after its
 * capture was settled must find it gone and leave it gone, not bring it back.
 */
export function updatePendingCapture(id: string, patch: PendingCapturePatch): Promise<boolean> {
  return amendPending(id, (record, store) => {
    store.put({ ...record, ...patch }, captureKey(id))
  })
}

/**
 * Change a record, or begin it as `fresh` where there is none yet.
 *
 * For words, which are written while they are being typed and sometimes in the
 * last moment a page has. One transaction rather than a look and then a write,
 * so there is one trip to wait for and not two.
 */
export async function upsertPendingCapture(
  fresh: PendingCaptureRecord,
  patch: PendingCapturePatch
): Promise<void> {
  await amendPending(
    fresh.id,
    (record, store) => {
      store.put({ ...record, ...patch }, captureKey(fresh.id))
    },
    fresh
  )
}

/** Add one piece of sound to a capture that is still there, and bring its record up to date with it. */
export function appendPendingAudio(
  id: string,
  index: number,
  piece: ArrayBuffer,
  patch: PendingCapturePatch
): Promise<boolean> {
  return amendPending(id, (record, store) => {
    store.put(piece, audioKey(id, index))
    store.put({ ...record, ...patch }, captureKey(id))
  })
}

async function amendPending(
  id: string,
  amend: (record: PendingCaptureRecord, store: IDBObjectStore) => void,
  fresh?: PendingCaptureRecord
): Promise<boolean> {
  const tx = await beginTx(PENDING_AUDIO, 'readwrite')
  const store = tx.objectStore(PENDING_AUDIO)
  let found = false
  let failure: Error | null = null
  const req = store.get(captureKey(id)) as IDBRequest<PendingCaptureRecord | undefined>
  req.onsuccess = () => {
    const record = req.result ?? fresh
    if (record === undefined) return
    found = true
    try {
      amend(record, store)
      // Everything is asked for, so say so. Left to itself a transaction waits
      // for this page to hear back about each request before it commits, and a
      // page on its way out may not be here to.
      tx.commit?.()
    } catch (error) {
      // A throw in here reaches the caller as a bare AbortError. Carry the
      // reason out by hand, as `getDeviceId` does.
      failure =
        error instanceof Error
          ? error
          : dbError('transaction', `writing to "${PENDING_AUDIO}" failed`, error)
      abortQuietly(tx)
    }
  }
  try {
    await txDone(tx, PENDING_AUDIO)
  } catch (error) {
    if (failure !== null) throw failure
    throw error
  }
  return found
}

/** Every capture still waiting, without its audio. In no particular order. */
export function listPendingCaptures(): Promise<PendingCaptureRecord[]> {
  return read<PendingCaptureRecord[]>(PENDING_AUDIO, (s) => s.getAll(under('capture')))
}

/** One capture's sound, in the order it was recorded. Empty when it has none. */
export function getPendingAudio(id: string): Promise<ArrayBuffer[]> {
  return read<ArrayBuffer[]>(PENDING_AUDIO, (s) => s.getAll(under('audio', id)))
}

/** Remove a capture and everything recorded for it, in one transaction. */
export function deletePendingCapture(id: string): Promise<void> {
  return write(PENDING_AUDIO, (s) => {
    s.delete(captureKey(id))
    s.delete(under('audio', id))
  })
}

// --- persistence -----------------------------------------------------------

/**
 * Asks the browser to keep this origin's storage across eviction pressure.
 * Returns false rather than throwing where the API is missing (Safari before
 * 15.2, older WebViews) or where the request rejects.
 */
export async function requestPersistence(): Promise<boolean> {
  const storage: StorageManager | undefined = navigator.storage
  if (!storage || typeof storage.persist !== 'function') return false
  try {
    return await storage.persist()
  } catch {
    return false
  }
}
