import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from './db.ts';
import { loadMigrations, migrate } from './migrate.ts';
import { openTestDb } from './test/helpers.ts';

let db: Db;

beforeAll(async () => {
  db = await openTestDb([]);
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe('migrate', () => {
  it('applies the migration files on a fresh database, in order', async () => {
    const migrations = await loadMigrations();
    expect(migrations[0]?.id).toBe('000-init');
    const applied = await migrate(db, migrations);
    expect(applied).toEqual(migrations.map((m) => m.id));
    const { rows } = await db.query<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id');
    expect(rows.map((r) => r.id)).toEqual(applied);
  });

  it('is idempotent: a second run applies nothing and records nothing new', async () => {
    const before = (await db.query('SELECT * FROM schema_migrations')).rows;
    expect(await migrate(db, await loadMigrations())).toEqual([]);
    expect((await db.query('SELECT * FROM schema_migrations')).rows).toEqual(before);
  });

  it('applies a new migration later and only that one', async () => {
    const all = [...(await loadMigrations()), { id: '900-test-a', sql: 'CREATE TABLE test_a (id int)' }];
    expect(await migrate(db, all)).toEqual(['900-test-a']);
  });

  it('rolls a failing migration back entirely and records nothing', async () => {
    const all = [...(await loadMigrations()), { id: '901-test-bad', sql: 'CREATE TABLE test_b (id int); SELECT 1/0' }];
    await expect(migrate(db, all)).rejects.toThrow();
    expect((await db.query("SELECT to_regclass('test_b') AS t")).rows[0]).toEqual({ t: null });
    expect((await db.query("SELECT 1 FROM schema_migrations WHERE id = '901-test-bad'")).rows).toHaveLength(0);
  });

  it('rejects migration files that are not named NNN-words.sql', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'migrations-'));
    try {
      await writeFile(join(dir, 'oops.sql'), 'SELECT 1');
      await expect(loadMigrations(pathToFileURL(`${dir}/`))).rejects.toThrow('must be named');
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
