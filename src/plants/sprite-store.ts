import type { SpriteBounds, SpriteSpec } from './paint-sprite';

/**
 * Painted sprites kept between visits (ADR 0433, docs/systems/plants.md › The sprite store): lossless PNGs in an
 * IndexedDB of their own, read and written by the sprite workers only. Best effort: nothing here rejects.
 */

/** Byte cap of the store (encoded). */
export const SPRITE_STORE_BYTES = 40 * 1024 * 1024;
const OPEN_WAIT_MS = 2000;
export const SPRITE_DB_NAME = 'studysprout-sprites';

export interface StoredMeta {
  /** species, seed, step and pixel size */
  key: string;
  /** what it was painted by: the species' version and the browser */
  version: string;
  speciesId: string;
  step: number;
  bytes: number;
  /** recency: a counter, larger is later */
  used: number;
  bounds: SpriteBounds | null;
}

/** Where sprites lie. `change` reads every entry's metadata and writes in one transaction, so workers do not cross. */
export interface SpriteShelf {
  /** the keys and versions there now */
  list(): Promise<Array<Pick<StoredMeta, 'key' | 'version'>>>;
  read(key: string): Promise<{ meta: StoredMeta; png: Blob } | undefined>;
  change(edit: (all: StoredMeta[]) => { put: Array<{ meta: StoredMeta; png?: Blob }>; remove: string[] }): Promise<void>;
}

export interface SpriteStoreOptions {
  shelf: SpriteShelf | Promise<SpriteShelf>;
  /** the version sprites of this species have now; undefined: not kept */
  versionOf(speciesId: string): string | undefined;
  /** the last growth step, whose sprites outlive the steps before it */
  finalStep: number;
  maxBytes?: number;
  decode?: (png: Blob) => Promise<ImageBitmap>;
  /** run once the worker has been quiet for a moment (notes which sprites were used) */
  later?: (fn: () => void) => void;
}

export interface SpriteStore {
  get(spec: SpriteSpec): Promise<{ image: ImageBitmap; bounds: SpriteBounds | null } | null>;
  /** resolves true once it is written */
  keep(spec: SpriteSpec, png: Promise<Blob>, bounds: SpriteBounds | null): Promise<boolean>;
}

const keyOf = (s: SpriteSpec): string => `${s.speciesId}|${s.seed >>> 0}|${s.step}|${s.w}x${s.h}`;

/** What to drop so the rest fits: other versions, then growth steps, then finished plants, the longest unused first. */
export function outdated(all: readonly StoredMeta[], versionOf: SpriteStoreOptions['versionOf'], finalStep: number, maxBytes: number): string[] {
  const out = all.filter((m) => m.version !== versionOf(m.speciesId));
  const held = all.filter((m) => m.version === versionOf(m.speciesId));
  let total = held.reduce((n, m) => n + m.bytes, 0);
  const done = (m: StoredMeta) => (m.step === finalStep ? 1 : 0);
  for (const m of held.sort((a, b) => done(a) - done(b) || a.used - b.used)) {
    if (total <= maxBytes) break;
    out.push(m);
    total -= m.bytes;
  }
  return out.map((m) => m.key);
}

/** Drawn scaled, so premultiplied as a painted canvas is: the pixels come back as they were. */
const decodePng = (png: Blob): Promise<ImageBitmap> => createImageBitmap(png, { colorSpaceConversion: 'none', premultiplyAlpha: 'premultiply' });

export function createSpriteStore(opts: SpriteStoreOptions): SpriteStore {
  const { versionOf, finalStep } = opts;
  const maxBytes = opts.maxBytes ?? SPRITE_STORE_BYTES;
  const decode = opts.decode ?? decodePng;
  const later = opts.later ?? ((fn: () => void) => void setTimeout(fn, 1500));
  const shelf = Promise.resolve(opts.shelf).catch(() => null);
  /** what an earlier visit left: a miss costs no read, which would wait for every worker's writes */
  const held = shelf.then((s) => s?.list()).then((all) => new Map(all?.map((m) => [m.key, m.version])), () => new Map<string, string>());
  const used = new Set<string>();
  let noting = false;

  type Fresh = { meta: StoredMeta; png: Blob };
  let waiting: Fresh[] = [];
  let writing: Promise<boolean> = Promise.resolve(true);
  /** written together with all that is ready when the write before is done */
  const write = (one: Fresh): Promise<boolean> => {
    waiting.push(one);
    return (writing = writing.catch(() => false).then((before) => {
      const fresh = waiting;
      waiting = [];
      return fresh.length > 0 ? change(fresh) : before;
    }));
  };

  /** write `fresh`, note what was used since the last time, and make room */
  const change = async (fresh: Fresh[]): Promise<boolean> => {
    const s = await shelf;
    if (!s) return false;
    const touched = new Set(used);
    used.clear();
    await s.change((all) => {
      const now = all.reduce((n, m) => Math.max(n, m.used), 0) + 1;
      const put: Array<{ meta: StoredMeta; png?: Blob }> = fresh.map((f) => ({ ...f, meta: { ...f.meta, used: now } }));
      const written = new Set(put.map((p) => p.meta.key));
      const kept = all.filter((m) => !written.has(m.key)).map((m) => (touched.has(m.key) ? { ...m, used: now } : m));
      const remove = new Set(outdated([...kept, ...put.map((p) => p.meta)], versionOf, finalStep, maxBytes));
      for (const m of kept) if (touched.has(m.key)) put.push({ meta: m });
      return { put: put.filter((p) => !remove.has(p.meta.key)), remove: [...remove] };
    });
    return true;
  };

  return {
    async get(spec) {
      const version = versionOf(spec.speciesId);
      if (!version) return null;
      try {
        const key = keyOf(spec);
        if ((await held).get(key) !== version) return null;
        const hit = await (await shelf)?.read(key);
        if (!hit || hit.meta.version !== version) return null;
        const image = await decode(hit.png);
        used.add(key);
        if (!noting) {
          noting = true;
          later(() => {
            noting = false;
            change([]).catch(() => {});
          });
        }
        return { image, bounds: hit.meta.bounds };
      } catch {
        return null;
      }
    },
    async keep(spec, png, bounds) {
      const version = versionOf(spec.speciesId);
      try {
        const blob = await png;
        if (!version || blob.size > maxBytes) return false;
        const meta: StoredMeta = { key: keyOf(spec), version, speciesId: spec.speciesId, step: spec.step, bytes: blob.size, used: 0, bounds };
        return await write({ meta, png: blob });
      } catch {
        return false;
      }
    },
  };
}

const asked = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((done, fail) => {
    req.onsuccess = () => done(req.result);
    req.onerror = () => fail(req.error ?? new Error('IndexedDB request failed'));
  });

/** The shelf in IndexedDB: `meta` by key and `png` under the same key, always written together. */
export async function openSpriteShelf(name = SPRITE_DB_NAME): Promise<SpriteShelf> {
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('meta', { keyPath: 'key' });
    open.result.createObjectStore('png');
  };
  // some browsers leave an open request unanswered: the plants are painted then
  const db = await Promise.race([asked(open), new Promise<never>((_, fail) => setTimeout(() => fail(new Error('IndexedDB did not open')), OPEN_WAIT_MS))]);
  db.onversionchange = () => db.close();
  return {
    list: () => asked(db.transaction('meta').objectStore('meta').getAll() as IDBRequest<StoredMeta[]>),
    async read(key) {
      const t = db.transaction(['meta', 'png']);
      const [meta, png] = await Promise.all([asked(t.objectStore('meta').get(key) as IDBRequest<StoredMeta | undefined>), asked(t.objectStore('png').get(key) as IDBRequest<Blob | undefined>)]);
      return meta && png ? { meta, png } : undefined;
    },
    change(edit) {
      return new Promise((done, fail) => {
        const t = db.transaction(['meta', 'png'], 'readwrite');
        const [metas, pngs] = [t.objectStore('meta'), t.objectStore('png')];
        t.oncomplete = () => done();
        t.onerror = t.onabort = () => fail(t.error ?? new Error('IndexedDB transaction failed'));
        const all = metas.getAll() as IDBRequest<StoredMeta[]>;
        all.onsuccess = () => {
          const { put, remove } = edit(all.result);
          for (const p of put) {
            metas.put(p.meta);
            if (p.png) pngs.put(p.png, p.meta.key);
          }
          for (const key of remove) {
            metas.delete(key);
            pngs.delete(key);
          }
        };
      });
    },
  };
}
