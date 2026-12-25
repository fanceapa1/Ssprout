/**
 * The deploy job's migration step: `npm run db:migrate [-- --dry-run]` with DATABASE_URL set to the
 * direct connection. A dry run applies what is pending inside one transaction and rolls it back.
 */
import { pathToFileURL } from 'node:url';
import { ConfigError, parseDatabaseUrl } from './config.ts';
import { openDb, type Db } from './db.ts';
import { loadMigrations, migrate, type Migration } from './migrate.ts';

export async function pendingMigrations(db: Db, all: Migration[]): Promise<Migration[]> {
  const { rows: table } = await db.query<{ found: boolean }>("SELECT to_regclass('schema_migrations') IS NOT NULL AS found");
  if (!table[0]?.found) return all;
  const { rows } = await db.query<{ id: string }>('SELECT id FROM schema_migrations');
  const done = new Set(rows.map((r) => r.id));
  return all.filter((m) => !done.has(m.id));
}

class Undo extends Error {}

/** Runs the pending migrations for real and undoes them. Throws what the first failing one throws. */
export async function rehearse(db: Db, all: Migration[]): Promise<string[]> {
  const pending = await pendingMigrations(db, all);
  if (pending.length === 0) return [];
  try {
    await db.tx(async (t) => {
      await migrate(t, pending);
      throw new Undo();
    });
  } catch (error) {
    if (!(error instanceof Undo)) throw error;
  }
  return pending.map((m) => m.id);
}

async function main(): Promise<void> {
  const dry = process.argv.includes('--dry-run');
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new ConfigError('DATABASE_URL is not set');
  if (/-pooler\./.test(url)) throw new ConfigError('DATABASE_URL is the pooled address; migrations need the direct one (without "-pooler")');
  const db = await openDb(parseDatabaseUrl(url, true));
  try {
    const all = await loadMigrations();
    const ids = dry ? await rehearse(db, all) : await migrate(db, all);
    const what = ids.length === 0 ? 'nothing to apply, the database is up to date' : `${dry ? 'would apply (tried and undone)' : 'applied'}: ${ids.join(', ')}`;
    console.log(`migrations: ${what}`);
  } finally {
    await db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    // the message only: a driver error can carry the address
    console.error(`migrations failed: ${error instanceof Error ? error.message || (error as { code?: string }).code : 'unknown error'}`);
    process.exit(1);
  });
}
