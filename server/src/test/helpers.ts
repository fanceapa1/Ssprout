import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { loadConfig, type Config } from '../config.ts';
import { wrapPglite, type Db } from '../db.ts';
import { loadMigrations, migrate, type Migration } from '../migrate.ts';

export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig({ LOG_LEVEL: 'silent', ...env });
}

const PGLITE_PACKAGE = new URL('../../../node_modules/@electric-sql/pglite/package.json', import.meta.url);

/** A gzip'd data directory with `migrations` applied, built once and kept in the temp folder. */
async function template(migrations: Migration[]): Promise<Blob> {
  const version = (JSON.parse(await readFile(PGLITE_PACKAGE, 'utf8')) as { version: string }).version;
  const key = createHash('sha256').update(version).update(JSON.stringify(migrations)).digest('hex').slice(0, 16);
  const file = join(tmpdir(), `sprout-pglite-${key}.tgz`);
  const cached = await readFile(file).catch(() => undefined);
  if (cached) return new Blob([cached]);
  const seed = await PGlite.create();
  await migrate(wrapPglite(seed), migrations);
  const dump = await seed.dumpDataDir('gzip');
  await seed.close();
  const partial = `${file}.${process.pid}`;
  await writeFile(partial, new Uint8Array(await dump.arrayBuffer()));
  await rename(partial, file);
  return dump;
}

/**
 * One in-memory PGlite per test file, started from a cached copy of an initialised data directory
 * (about 0.4 s instead of 1.5 s). `migrations` defaults to every file in server/migrations.
 */
export async function openTestDb(migrations?: Migration[]): Promise<Db> {
  const dump = await template(migrations ?? (await loadMigrations()));
  return wrapPglite(await PGlite.create({ loadDataDir: dump }));
}
