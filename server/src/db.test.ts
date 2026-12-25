import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgDb, pgliteDb, type Db } from './db.ts';
import { openTestDb } from './test/helpers.ts';

let db: Db;

beforeAll(async () => {
  db = await openTestDb([]);
  await db.query('CREATE TABLE thing (id int PRIMARY KEY, name text NOT NULL)');
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe('the adapter (PGlite, or pg with DATABASE_URL)', () => {
  it('runs parameterised queries', async () => {
    await db.query('INSERT INTO thing (id, name) VALUES ($1, $2)', [1, 'moss']);
    const { rows } = await db.query<{ id: number; name: string }>('SELECT * FROM thing WHERE id = $1', [1]);
    expect(rows).toEqual([{ id: 1, name: 'moss' }]);
  });

  it('runs several statements when there are no parameters and returns the last rows', async () => {
    const { rows } = await db.query<{ n: number }>('CREATE TEMP TABLE scratch (n int); INSERT INTO scratch VALUES (7); SELECT n FROM scratch');
    expect(rows).toEqual([{ n: 7 }]);
  });

  it('reads int8 as a number when safe and a bigint otherwise', async () => {
    const { rows } = await db.query<{ a: unknown; b: unknown }>('SELECT 5::int8 AS a, 9007199254740993::int8 AS b');
    expect(rows[0]).toEqual({ a: 5, b: 9007199254740993n });
  });

  it('commits a transaction', async () => {
    await db.tx(async (t) => {
      await t.query('INSERT INTO thing (id, name) VALUES ($1, $2)', [10, 'kept']);
    });
    expect((await db.query('SELECT 1 FROM thing WHERE id = 10')).rows).toHaveLength(1);
  });

  it('rolls back every write of a transaction that throws', async () => {
    await expect(
      db.tx(async (t) => {
        await t.query('INSERT INTO thing (id, name) VALUES ($1, $2)', [20, 'lost']);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect((await db.query('SELECT 1 FROM thing WHERE id = 20')).rows).toHaveLength(0);
  });

  it('rolls back after a failed statement and stays usable', async () => {
    await expect(
      db.tx(async (t) => {
        await t.query('INSERT INTO thing (id, name) VALUES (30, $1)', ['lost']);
        await t.query('INSERT INTO thing (id, name) VALUES (30, $1)', ['duplicate key']);
      }),
    ).rejects.toThrow();
    expect((await db.query('SELECT 1 FROM thing WHERE id = 30')).rows).toHaveLength(0);
    await db.query('INSERT INTO thing (id, name) VALUES (30, $1)', ['again']);
  });

  it('rolls back a nested transaction alone', async () => {
    await db.tx(async (outer) => {
      await outer.query("INSERT INTO thing (id, name) VALUES (40, 'outer')");
      await expect(
        outer.tx(async (inner) => {
          await inner.query("INSERT INTO thing (id, name) VALUES (41, 'inner')");
          throw new Error('inner');
        }),
      ).rejects.toThrow('inner');
      await outer.tx((inner) => inner.query("INSERT INTO thing (id, name) VALUES (42, 'inner kept')"));
    });
    const { rows } = await db.query<{ id: number }>('SELECT id FROM thing WHERE id BETWEEN 40 AND 42 ORDER BY id');
    expect(rows.map((r) => r.id)).toEqual([40, 42]);
  });

  it('refuses close() inside a transaction', async () => {
    await expect(db.tx((t) => t.close())).rejects.toThrow('not available');
  });

  it('makes concurrent transactions wait on a locked row', async () => {
    await db.query('CREATE TABLE counter (n int)');
    await db.query('INSERT INTO counter VALUES (0)');
    await Promise.all(
      Array.from({ length: 5 }, () =>
        db.tx(async (t) => {
          const { rows } = await t.query<{ n: number }>('SELECT n FROM counter FOR UPDATE');
          await t.query('UPDATE counter SET n = $1', [(rows[0]?.n ?? 0) + 1]);
        }),
      ),
    );
    expect((await db.query<{ n: number }>('SELECT n FROM counter')).rows[0]?.n).toBe(5);
  });
});

describe('pglite in a folder', () => {
  it('keeps its data across a restart', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pglite-dir-'));
    try {
      const first = await pgliteDb(dir);
      await first.query('CREATE TABLE kept (n int)');
      await first.query('INSERT INTO kept VALUES (3)');
      await first.close();
      const second = await pgliteDb(dir);
      expect((await second.query('SELECT n FROM kept')).rows).toEqual([{ n: 3 }]);
      await second.close();
    } finally {
      await rm(dir, { recursive: true });
    }
  }, 60_000);
});

describe('pg adapter', () => {
  it('builds lazily without a server and closes cleanly', async () => {
    const pool = pgDb('postgres://user:pass@127.0.0.1:1/none');
    expect(typeof pool.query).toBe('function');
    expect(typeof pool.tx).toBe('function');
    await pool.close();
  });
});
