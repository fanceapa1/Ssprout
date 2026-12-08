import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { relativeImports } from '../paint/paint-version';

const ROOT = resolve(__dirname, '../..');

/** Files outside src/core that the server compiles. Add one only if it imports nothing browser-shaped. */
const PURE_OUTSIDE_CORE: readonly string[] = [
  'src/dev/fill-garden.ts',
  'src/dev/fill-history.ts',
  'src/plants/biomes.ts',
  'src/plants/species-data.ts',
  'src/render/points.ts',
  'src/scene/geometry.ts',
  'src/scene/slots.ts',
];

function tsFiles(dir: string, keepTests: boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) tsFiles(p, keepTests, out);
    else if (p.endsWith('.ts') && (keepTests || !p.endsWith('.test.ts'))) out.push(p);
  }
  return out;
}

function resolveTs(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  return [base, `${base}.ts`, join(base, 'index.ts')].find((c) => existsSync(c) && statSync(c).isFile() && c.endsWith('.ts')) ?? null;
}

function closure(start: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...start];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of relativeImports(readFileSync(file, 'utf8'))) {
      const dep = resolveTs(file, spec);
      if (dep) queue.push(dep);
    }
  }
  return seen;
}

describe('the server compiles src/core without browser types', () => {
  it('reaches only core and the pure files listed here', () => {
    const start = [...tsFiles(join(ROOT, 'server/src'), true), ...tsFiles(join(ROOT, 'src/core'), false)];
    const reached = [...closure(start)].map((f) => relative(ROOT, f)).filter((f) => f.startsWith('src/'));
    const stray = reached.filter((f) => !f.startsWith('src/core/') && !PURE_OUTSIDE_CORE.includes(f)).sort();
    expect(
      stray,
      'src/core or server code now imports a browser-side file. Move the data types it needs to a pure module ' +
        '(docs/ARCHITECTURE.md, "Core types without the DOM") instead of importing from src/paint, src/scene, ...',
    ).toEqual([]);
  });
});
