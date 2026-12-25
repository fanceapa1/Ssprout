/**
 * The species' versions in the sprite store (ADR 0433): per species, a hash of the files that decide its pixels.
 * BUILD-TIME ONLY (Node), as `paint-version.ts`: `vite.config.ts` injects the result as `__SPRITE_VERSIONS__`.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { computePaintVersion, isPaintSource } from '../paint/paint-version.ts';

const SPECIES = 'src/plants/species';

/** Version by species id: it changes with the species' own file, the plant helpers it imports and the paint engine. */
export function computeSpriteVersions(root: string): Record<string, string> {
  const files = readdirSync(join(root, SPECIES)).filter(isPaintSource).sort();
  return Object.fromEntries(files.map((f) => [f.slice(0, -3), computePaintVersion(root, ['src/plants/paint-sprite.ts', `${SPECIES}/${f}`]).slice(0, 8)]));
}
