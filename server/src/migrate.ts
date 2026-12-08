import { readdir, readFile } from 'node:fs/promises';
import type { Db } from './db.ts';

export interface Migration {
  id: string;
  sql: string;
}

declare const __MIGRATIONS__: Migration[] | undefined;

const FILE = /^(\d{3,})-[a-z0-9-]+\.sql$/;
const LOCK_KEY = 4_405_001;

export const migrationsDir = new URL('../migrations/', import.meta.url);

export async function loadMigrations(dir: URL = migrationsDir): Promise<Migration[]> {
  const names = (await readdir(dir)).filter((n) => n.endsWith('.sql')).sort();
  for (const name of names) if (!FILE.test(name)) throw new Error(`migration file "${name}" must be named NNN-words-with-dashes.sql`);
  return Promise.all(names.map(async (name) => ({ id: name.slice(0, -4), sql: await readFile(new URL(name, dir), 'utf8') })));
}

export function bundledMigrations(): Promise<Migration[]> {
  return typeof __MIGRATIONS__ === 'undefined' ? loadMigrations() : Promise.resolve(__MIGRATIONS__);
}

/** Applies the migrations not yet recorded, in order, each in its own transaction. Returns the ids applied. */
export async function migrate(db: Db, migrations: Migration[]): Promise<string[]> {
  const applied: string[] = [];
  for (const { id, sql } of migrations) {
    await db.tx(async (t) => {
      await t.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
      const table = await t.query<{ found: boolean }>("SELECT to_regclass('schema_migrations') IS NOT NULL AS found");
      if (table.rows[0]?.found) {
        const done = await t.query('SELECT 1 FROM schema_migrations WHERE id = $1', [id]);
        if (done.rows.length > 0) return;
      }
      await t.query(sql);
      await t.query('INSERT INTO schema_migrations (id) VALUES ($1)', [id]);
      applied.push(id);
    });
  }
  return applied;
}
