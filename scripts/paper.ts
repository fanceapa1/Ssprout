/**
 * Writes the theme's paper (src/ui/theme/paper/) from its seeded shapes in src/ui/paper.ts:
 *
 *   npx tsx scripts/paper.ts
 *
 * Run it after a change to a shape; src/ui/paper.test.ts fails while the files are old.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { GRAIN_LEVELS, GRAIN_TILE, PAPER_ART, grain } from '../src/ui/paper.ts';

const out = resolve(import.meta.dirname, '../src/ui/theme/paper');

/** A PNG with four colours, two bits a texel. */
function grainPng(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(GRAIN_TILE, 0);
  head.writeUInt32BE(GRAIN_TILE, 4);
  head.set([2, 3], 8);
  const row = GRAIN_TILE / 4 + 1;
  const bits = Buffer.alloc(row * GRAIN_TILE);
  grain().forEach((v, i) => {
    const x = i % GRAIN_TILE;
    bits[Math.floor(i / GRAIN_TILE) * row + 1 + (x >> 2)]! |= v << (6 - 2 * (x & 3));
  });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('PLTE', Buffer.from(GRAIN_LEVELS.flatMap(([s]) => [s, s, s]))),
    chunk('tRNS', Buffer.from(GRAIN_LEVELS.map(([, a]) => a))),
    chunk('IDAT', deflateSync(bits, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

await mkdir(out, { recursive: true });
for (const [name, make] of Object.entries(PAPER_ART)) await writeFile(resolve(out, name), make());
await writeFile(resolve(out, 'grain.png'), grainPng());
