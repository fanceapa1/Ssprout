import { createHash, randomBytes } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { loadConfig, type Config } from '../config.ts';
import { pgDb, wrapPglite, type Db } from '../db.ts';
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

/** A new schema of its own on a real server, dropped on close. */
async function postgresTestDb(url: string, migrations: Migration[]): Promise<Db> {
  const schema = `t_${randomBytes(8).toString('hex')}`;
  const admin = pgDb(url);
  await admin.query(`CREATE SCHEMA ${schema}`);
  const own = new URL(url);
  own.searchParams.set('options', `-c search_path=${schema}`);
  const db = pgDb(own.href);
  await migrate(db, migrations);
  return {
    ...db,
    async close() {
      await db.close();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.close();
    },
  };
}

/** The Postgres named by `DATABASE_URL` when there is one (the CI job "postgres"), else PGlite. */
export const realPostgres = /^postgres(ql)?:/.test(process.env.DATABASE_URL ?? '');

/**
 * One database per test file: an in-memory PGlite, started from a cached copy of an initialised data
 * directory, or a schema on a real Postgres. `migrations` defaults to every file in server/migrations.
 */
export async function openTestDb(migrations?: Migration[]): Promise<Db> {
  const all = migrations ?? (await loadMigrations());
  if (realPostgres) return postgresTestDb(process.env.DATABASE_URL as string, all);
  return wrapPglite(await PGlite.create({ loadDataDir: await template(all) }));
}
