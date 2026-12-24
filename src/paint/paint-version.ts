/**
 * The paint version (ADR 0227): a hash of every source file that can change painted pixels.
 *
 * BUILD-TIME ONLY (Node): imported by `vite.config.ts`, which injects the result as
 * `__PAINT_VERSION__` (see `persist.ts`). App code never imports this module.
 *
 * The hashed set is the *import closure* of the modules that paint what the cache keeps
 * (`PAINT_ROOTS`): each of them and every file it imports, transitively, wherever it lives. A new
 * import from a painter is therefore covered without anyone editing a list. Only types are left out.
 * Everything else (the state, the renderer, the plants and creatures drawn live) keeps the version,
 * so a deploy that changes no painting leaves every visitor's gardens in the cache (ADR 0426).
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/**
 * Where the cached pictures come from (relative to the project root; a file, or a folder and all in it):
 * the paint jobs (the landscapes, their sprites, the daylight plates), the same painting on the main
 * thread, the gardens' thumbnails and the cache's own format.
 */
export const PAINT_ROOTS: readonly string[] = ['src/scene/paint-jobs.ts', 'src/scene/background.ts', 'src/scenery/thumbnail.ts', 'src/paint/persist.ts'];

/** Folders under a root whose files are hashed only when something outside them imports them (none now, ADR 0426). */
export const UNCACHED_DIRS: readonly string[] = [];

/** Files that never reach a painting: unit tests and studio entries. */
export function isPaintSource(path: string): boolean {
  return /\.ts$/.test(path) && !/\.(test|studio)\.ts$/.test(path) && !path.endsWith('.d.ts');
}

function listTs(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) listTs(p, out);
    else if (isPaintSource(p)) out.push(p);
  }
}

/** Relative module specifiers a file imports (static but for types, dynamic, side-effect, worker URLs, globs without wildcards). */
export function relativeImports(text: string): string[] {
  // a type leaves nothing in the build: it cannot change a pixel
  const source = text.replace(/\b(?:import|export)\s+type\b[^;]*;/g, '');
  const found = new Set<string>();
  const patterns = [
    /\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/g,
    /\bimport\s+['"](\.{1,2}\/[^'"]+)['"]/g,
    /\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g,
    /\bnew\s+URL\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]/g,
    /\bimport\.meta\.glob(?:<[^>]*>)?\s*\(\s*['"](\.{1,2}\/[^'"*]+)['"]/g,
  ];
  for (const re of patterns) for (const m of source.matchAll(re)) found.add(m[1]!.replace(/\?.*$/, ''));
  return [...found];
}

function resolveImport(fromFile: string, spec: string): string | null {
  const base = resolve(dirname(fromFile), spec);
  for (const candidate of [base, `${base}.ts`, join(base, 'index.ts')]) {
    if (existsSync(candidate) && statSync(candidate).isFile() && candidate.endsWith('.ts')) return candidate;
  }
  return null;
}

/** Every file the paint version hashes, as sorted root-relative paths with `/` separators. */
export function paintSources(root: string, roots: readonly string[] = PAINT_ROOTS, uncached: readonly string[] = UNCACHED_DIRS): string[] {
  const skipped = uncached.map((d) => resolve(root, d) + sep);
  const isSkipped = (file: string) => skipped.some((d) => file.startsWith(d));
  const filesUnder = (dirs: readonly string[]) => {
    const out: string[] = [];
    for (const r of dirs) {
      const dir = resolve(root, r);
      if (!existsSync(dir)) continue;
      if (statSync(dir).isDirectory()) listTs(dir, out);
      else out.push(dir);
    }
    return out;
  };
  // roots that hold an uncached folder (plants, fauna) do not follow imports into those folders
  const cachedRoots = roots.filter((r) => !uncached.some((d) => d.startsWith(`${r}/`)));
  const seen = new Set<string>();
  closure(filesUnder(roots).filter((f) => !isSkipped(f)), seen, isSkipped);
  closure(filesUnder(cachedRoots), seen, () => false);
  return [...seen].map((f) => relative(root, f).split(sep).join('/')).sort();
}

/** Adds to `seen` every file reachable from `start`, not entering files `stop` refuses. */
function closure(start: string[], seen: Set<string>, stop: (file: string) => boolean): void {
  const visited = new Set<string>();
  const queue = [...start];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    seen.add(file);
    for (const spec of relativeImports(readFileSync(file, 'utf8'))) {
      const dep = resolveImport(file, spec);
      if (dep && isPaintSource(dep) && !visited.has(dep) && !stop(dep)) queue.push(dep);
    }
  }
}

/** The paint version: the first 12 hex digits of a SHA-256 over every paint source's path and bytes. */
export function computePaintVersion(root: string, roots: readonly string[] = PAINT_ROOTS, uncached: readonly string[] = UNCACHED_DIRS): string {
  const hash = createHash('sha256');
  for (const file of paintSources(root, roots, uncached)) {
    hash.update(file);
    hash.update('\0');
    hash.update(readFileSync(join(root, file)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}
