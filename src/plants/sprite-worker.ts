/**
 * Plant sprite worker (docs/systems/plants.md › Sprites, ADRs 0111, 0433): answers with a sprite kept from an
 * earlier visit, or paints it into an OffscreenCanvas with the same `paintSprite` the main thread uses, and
 * transfers it as an ImageBitmap. The painters load with the first sprite that must be painted. A species
 * it does not know is answered with `unknown` and painted on the main thread instead.
 */
import { FIXTURE_SPECIES } from '../dev/fixture-species';
import { paintCacheVersion } from '../paint/persist';
import { useRoomyCanvases } from './roomy-canvas';
import { createSpriteStore, openSpriteShelf, SPRITE_DB_NAME, type SpriteStore } from './sprite-store';
import { FINAL_STEP, type WorkerReply, type WorkerRequest } from './sprites';
import type { SpeciesDef } from './types';

declare global {
  /** Build-time version of each species' pixels (`sprite-version.ts`); absent from the dev server and tests. */
  const __SPRITE_VERSIONS__: Readonly<Record<string, string>>;
}

interface WorkerScope {
  postMessage(msg: WorkerReply, transfer?: Transferable[]): void;
  addEventListener(type: 'message', fn: (e: MessageEvent<WorkerRequest>) => void): void;
}

const scope = self as unknown as WorkerScope;
const fixtures = new Map<string, SpeciesDef>(FIXTURE_SPECIES.map((s) => [s.id, s]));
const versions = typeof __SPRITE_VERSIONS__ === 'object' ? __SPRITE_VERSIONS__ : {};
const versionOf = (id: string): string | undefined => (versions[id] ? paintCacheVersion(versions[id]) : undefined);

useRoomyCanvases();

let painting: Promise<typeof import('./sprite-painting')> | null = null;
let store: SpriteStore | null = null;
const loadPainters = () => (painting ??= import('./sprite-painting'));

// on a first visit nothing is kept: the painters load while the page still opens
void globalThis.indexedDB
  ?.databases?.()
  .then((all) => (all.some((d) => d.name === SPRITE_DB_NAME) ? null : loadPainters()))
  .catch(() => {});

async function answer(msg: WorkerRequest): Promise<void> {
  const { id, kept: keeps, speciesId, seed, step, w, h } = msg;
  const spec = { speciesId, seed, step, w, h };
  if (keeps) store ??= createSpriteStore({ shelf: openSpriteShelf(), versionOf, finalStep: FINAL_STEP });
  const held = keeps ? await store!.get(spec) : null;
  if (held) return scope.postMessage({ type: 'done', id, bitmap: held.image, bounds: held.bounds, kept: true }, [held.image]);

  const { getPainter, paintSprite } = await loadPainters();
  const def = getPainter(speciesId) ?? fixtures.get(speciesId);
  if (!def) return scope.postMessage({ type: 'error', id, reason: 'unknown' });
  const r = paintSprite(def, spec);
  if (!r || !('transferToImageBitmap' in r.canvas)) return scope.postMessage({ type: 'error', id, reason: 'failed', message: 'no OffscreenCanvas' });
  // `convertToBlob` takes its picture of the canvas now, before the canvas is given away
  const png = keeps && r.bounds ? r.canvas.convertToBlob({ type: 'image/png' }) : null;
  const bitmap = r.canvas.transferToImageBitmap();
  scope.postMessage({ type: 'done', id, bitmap, bounds: r.bounds }, [bitmap]);
  if (png && (await store!.keep(spec, png, r.bounds))) scope.postMessage({ type: 'kept' });
}

scope.addEventListener('message', (e) => {
  const msg = e.data;
  if (msg?.type !== 'render') return;
  answer(msg).catch((err) => {
    painting = null;
    scope.postMessage({ type: 'error', id: msg.id, reason: 'failed', message: String(err) });
  });
});
