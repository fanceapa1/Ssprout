import { afterEach, describe, expect, it } from 'vitest';
import type { Db } from './db.ts';
import { loadMigrations } from './migrate.ts';
import { pendingMigrations, rehearse } from './migrate-cli.ts';
import { openTestDb } from './test/helpers.ts';

let db: Db;
afterEach(() => db.close());

const tables = async (): Promise<string[]> =>
  (await db.query<{ t: string }>("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY 1")).rows.map((r) => r.t);

describe('the dry run of the migrations', () => {
  it('runs all of them on an empty database and leaves it empty', async () => {
    db = await openTestDb([]);
    const all = await loadMigrations();
    expect(await rehearse(db, all)).toEqual(all.map((m) => m.id));
    expect(await tables()).toEqual([]);
  });

  it('names only what is pending, and nothing when up to date', async () => {
    db = await openTestDb();
    const all = await loadMigrations();
    const before = await tables();
    expect(await rehearse(db, all)).toEqual([]);
    const next = { id: '900-next', sql: 'CREATE TABLE next_one (id int)' };
    expect((await pendingMigrations(db, [...all, next])).map((m) => m.id)).toEqual(['900-next']);
    expect(await rehearse(db, [...all, next])).toEqual(['900-next']);
    expect(await tables()).toEqual(before);
  });

  it('fails on a migration that would fail, before anything is applied', async () => {
    db = await openTestDb();
    const all = [...(await loadMigrations()), { id: '900-fine', sql: 'CREATE TABLE fine (id int)' }, { id: '901-bad', sql: 'ALTER TABLE nowhere ADD x int' }];
    await expect(rehearse(db, all)).rejects.toThrow('nowhere');
    expect(await tables()).not.toContain('fine');
  });
});
