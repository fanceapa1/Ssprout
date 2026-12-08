import { migrate, validateState } from '../core/persistence';
import type { GardenState } from '../core/state';

/**
 * The sync engine's durable memory (docs/systems/sync.md › The engine, ADR 0409): per account, the
 * last document agreed with the server (`base`) and its revision. Kept in IndexedDB
 * (`studysprout-sync`), never in the garden's `localStorage` document; in memory when IndexedDB is
 * unavailable.
 */

export const SYNC_DB = 'studysprout-sync';
const STORE = 'meta';

export interface SyncMeta {
  accountId: string;
  /** the server revision of `base`; null before the first write */
  revision: number | null;
  /** the last document this device agreed with the server on (as the server holds it) */
  base: GardenState | null;
  /** sent with `PUT`, answer not yet recorded: if the server holds exactly this, it is the base */
  pushed: GardenState | null;
  lastSyncedAt: number | null;
}

export interface SyncMetaStore {
  /** survives a reload (IndexedDB); false for the in-memory fallback */
  readonly durable: boolean;
  load(accountId: string): Promise<SyncMeta | null>;
  save(meta: SyncMeta): Promise<void>;
  remove(accountId: string): Promise<void>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A stored garden brought up to this app's schema, or null (a document from an older app is migrated). */
export function readGardenDoc(raw: unknown, now: number): GardenState | null {
  if (raw === null || raw === undefined) return null;
  const m = migrate(raw, { now });
  if (!m.ok) return null;
  const v = validateState(m.value.doc, { now });
  return v.ok ? v.value.state : null;
}

/**
 * A stored record, checked: never throws. A `base` that no longer reads drops the record (the engine
 * then has no base, the safe side); an unreadable `pushed` is forgotten.
 */
export function readSyncMeta(raw: unknown, now: number): SyncMeta | null {
  if (!isObject(raw) || typeof raw.accountId !== 'string' || raw.accountId === '') return null;
  const revision = raw.revision === null ? null : Number.isSafeInteger(raw.revision) && (raw.revision as number) > 0 ? (raw.revision as number) : undefined;
  if (revision === undefined) return null;
  const base = readGardenDoc(raw.base, now);
  if (base === null && raw.base !== null && raw.base !== undefined) return null;
  if ((base === null) !== (revision === null)) return null;
  const lastSyncedAt = typeof raw.lastSyncedAt === 'number' && Number.isFinite(raw.lastSyncedAt) ? raw.lastSyncedAt : null;
  return { accountId: raw.accountId, revision, base, pushed: readGardenDoc(raw.pushed, now), lastSyncedAt };
}

/** The fallback, and the tests' store: copies in and out, as IndexedDB does. */
export function memorySyncMeta(durable = false): SyncMetaStore & { readonly records: Map<string, unknown> } {
  const records = new Map<string, unknown>();
  return {
    durable,
    records,
    load: async (accountId) => (records.has(accountId) ? (structuredClone(records.get(accountId)) as SyncMeta) : null),
    save: async (meta) => void records.set(meta.accountId, structuredClone(meta)),
    remove: async (accountId) => void records.delete(accountId),
  };
}

function done<T>(tx: IDBTransaction, req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let value: T;
    req.onsuccess = () => (value = req.result);
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/** One object store keyed by account id; a write resolves once its transaction has committed. */
export async function openIndexedDbMeta(factory: IDBFactory, name: string = SYNC_DB): Promise<SyncMetaStore> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open(name, 1);
    req.onupgradeneeded = () => void req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
  const run = <T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const tx = db.transaction(STORE, mode);
    return done(tx, op(tx.objectStore(STORE)));
  };
  return {
    durable: true,
    load: async (accountId) => ((await run('readonly', (s) => s.get(accountId))) as SyncMeta | undefined) ?? null,
    save: async (meta) => void (await run('readwrite', (s) => s.put(meta, meta.accountId))),
    remove: async (accountId) => void (await run('readwrite', (s) => s.delete(accountId))),
  };
}

/** IndexedDB when it opens, else memory (private modes, blocked storage): see docs/systems/sync.md. */
export async function openSyncMeta(factory: IDBFactory | null | undefined, onFallback?: (error: unknown) => void): Promise<SyncMetaStore> {
  if (!factory) {
    onFallback?.(new Error('IndexedDB unavailable'));
    return memorySyncMeta();
  }
  try {
    return await openIndexedDbMeta(factory);
  } catch (error) {
    onFallback?.(error);
    return memorySyncMeta();
  }
}
