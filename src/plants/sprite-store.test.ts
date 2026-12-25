import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SpriteSpec } from './paint-sprite';
import { createSpriteStore, outdated, type SpriteShelf, type StoredMeta } from './sprite-store';
import { computeSpriteVersions } from './sprite-version';

const spec = (speciesId: string, step = 24, seed = 1): SpriteSpec => ({ speciesId, seed, step, w: 10, h: 20 });
const png = (bytes: number) => Promise.resolve(new Blob([new Uint8Array(bytes)]));
const bounds = { left: 0.1, top: 0.2, right: 0.8, bottom: 0.9 };

function shelf(): SpriteShelf & { metas: Map<string, StoredMeta>; pngs: Map<string, Blob> } {
  const metas = new Map<string, StoredMeta>();
  const pngs = new Map<string, Blob>();
  return {
    metas,
    pngs,
    list: async () => [...metas.values()],
    async read(key) {
      const [meta, blob] = [metas.get(key), pngs.get(key)];
      return meta && blob ? { meta, png: blob } : undefined;
    },
    async change(edit) {
      const { put, remove } = edit([...metas.values()]);
      for (const p of put) {
        metas.set(p.meta.key, p.meta);
        if (p.png) pngs.set(p.meta.key, p.png);
      }
      for (const k of remove) (metas.delete(k), pngs.delete(k));
    },
  };
}

/** a visit: a store over the same shelf; `quiet` runs what waits for a quiet moment */
function visit(on: SpriteShelf | Promise<SpriteShelf>, versions: Record<string, string>, maxBytes = 1000) {
  const waiting: Array<() => void> = [];
  const store = createSpriteStore({ shelf: on, versionOf: (id) => versions[id], finalStep: 24, maxBytes, decode: async (b) => ({ size: b.size }) as unknown as ImageBitmap, later: (fn) => waiting.push(fn) });
  return { store, quiet: () => waiting.splice(0).forEach((fn) => fn()) };
}
const names = (s: { metas: Map<string, StoredMeta> }) => [...s.metas.values()].map((m) => `${m.speciesId}${m.step}`).sort();

describe('the sprite store (ADR 0433)', () => {
  it('gives a painted sprite back on a later visit, with its bounds; another size or seed is a miss', async () => {
    const s = shelf();
    expect(await visit(s, { violet: 'a' }).store.keep(spec('violet'), png(7), bounds)).toBe(true);
    const later = visit(s, { violet: 'a' }).store;
    expect(await later.get(spec('violet'))).toEqual({ image: { size: 7 }, bounds });
    expect(await later.get({ ...spec('violet'), w: 11 })).toBeNull();
    expect(await later.get(spec('violet', 24, 2))).toBeNull();
  });

  it("a species' new painter drops its own sprites and no other's", async () => {
    const s = shelf();
    const first = visit(s, { violet: 'a', iris: 'a' }).store;
    await first.keep(spec('violet'), png(7), bounds);
    await first.keep(spec('iris'), png(7), bounds);
    const next = visit(s, { violet: 'b', iris: 'a' }).store;
    expect(await next.get(spec('violet'))).toBeNull();
    expect(await next.get(spec('iris'))).not.toBeNull();
    await next.keep(spec('violet', 3), png(7), bounds);
    expect(names(s)).toEqual(['iris24', 'violet3']);
  });

  it('over the cap growth steps go first, then the finished plants not used for longest', async () => {
    const s = shelf();
    const v = { a: '1', b: '1', c: '1', d: '1' };
    const first = visit(s, v, 300).store;
    for (const [id, step] of [['a', 24], ['b', 24], ['c', 5]] as const) await first.keep(spec(id, step), png(100), bounds);
    const next = visit(s, v, 300);
    expect(await next.store.get(spec('a'))).not.toBeNull();
    next.quiet();
    await next.store.keep(spec('d'), png(100), bounds);
    expect(names(s)).toEqual(['a24', 'b24', 'd24']);
    await next.store.keep(spec('c'), png(100), bounds);
    expect(names(s)).toEqual(['a24', 'c24', 'd24']);
    expect(await next.store.keep(spec('b'), png(301), bounds)).toBe(false);
  });

  it('without a store, a readable picture or a version it paints as before', async () => {
    const none = visit(Promise.reject(new Error('private window')), { violet: 'a' }).store;
    expect(await none.keep(spec('violet'), png(7), bounds)).toBe(false);
    expect(await none.get(spec('violet'))).toBeNull();
    const s = shelf();
    expect(await visit(s, {}).store.keep(spec('fx-one'), png(7), bounds)).toBe(false);
    expect(await visit(s, { violet: 'a' }).store.keep(spec('violet'), Promise.reject(new Error('lost canvas')), bounds)).toBe(false);
    expect(s.metas.size).toBe(0);
  });

  it('a sprite not there at the opening costs no read; writes that wait for one another go together', async () => {
    const s = shelf();
    const [read, change] = [vi.spyOn(s, 'read'), vi.spyOn(s, 'change')];
    const { store } = visit(s, { violet: 'a' });
    expect(await store.get(spec('violet'))).toBeNull();
    expect(read).not.toHaveBeenCalled();
    const kept = await Promise.all([1, 2, 3, 4].map((seed) => store.keep(spec('violet', 24, seed), png(7), bounds)));
    expect(kept).toEqual([true, true, true, true]);
    expect(s.metas.size).toBe(4);
    expect(change.mock.calls.length).toBeLessThan(4);
  });

  it('entries of a species that is gone are outdated', () => {
    const m = { key: 'x', version: 'a', speciesId: 'gone', step: 24, bytes: 1, used: 1, bounds: null };
    expect(outdated([m], () => undefined, 24, 100)).toEqual(['x']);
  });
});

it('every species has its own version', () => {
  const v = computeSpriteVersions(resolve(import.meta.dirname, '../..'));
  expect(Object.keys(v)).toContain('violet');
  expect(new Set(Object.values(v)).size).toBe(Object.keys(v).length);
});
