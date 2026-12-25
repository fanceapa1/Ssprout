import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { pgliteDb, type Db } from '../server/src/db.ts';
import { loadMigrations, migrate } from '../server/src/migrate.ts';
import { makeKeys } from './keys.ts';
import { restore, tablesOf } from './restore.ts';
import { seal, unseal } from './seal.ts';

/** Made by a real pg_dump from a database with one named account, one garden and one device (docs/systems/deploy.md › Backups). */
const DUMP = readFileSync(new URL('./fixtures/dump.sql', import.meta.url), 'utf8');

const dirs: string[] = [];
const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});
const empty = async (): Promise<Db> => {
  const db = await pgliteDb();
  open.push(db);
  return db;
};
const keyFile = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'backup-keys-'));
  dirs.push(dir);
  return join(dir, 'key.txt');
};

describe('a sealed backup', () => {
  it('opens with the owner’s key and with no other', async () => {
    const [mine, other] = [keyFile(), keyFile()];
    const publicKey = await makeKeys(mine);
    await makeKeys(other);
    const sealed = await seal(Buffer.from(DUMP), publicKey);
    const text = Buffer.from(sealed).toString('latin1');
    expect(text.startsWith('age-encryption.org/v1')).toBe(true);
    expect(text).not.toContain('CREATE TABLE');
    expect(Buffer.from(await unseal(sealed, readFileSync(mine, 'utf8'))).toString()).toBe(DUMP);
    await expect(unseal(sealed, readFileSync(other, 'utf8'))).rejects.toThrow('could not be opened');
  });

  it('keeps the private key to its owner and never replaces one', async () => {
    const file = keyFile();
    const publicKey = await makeKeys(file);
    expect(publicKey).toMatch(/^age1[a-z0-9]{58}$/);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    await expect(makeKeys(file)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(readFileSync(file, 'utf8')).toContain(publicKey);
  });

  it('refuses a private key, or nothing, where the public one belongs', async () => {
    const file = keyFile();
    await makeKeys(file);
    const secret = readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith('AGE-SECRET-KEY-')) as string;
    const said = await seal(new Uint8Array(1), secret).catch((e: Error) => e.message);
    expect(said).toContain('PRIVATE');
    expect(said).not.toContain(secret);
    await expect(seal(new Uint8Array(1), '')).rejects.toThrow('age1');
  });
});

describe('restoring', () => {
  it('puts a real dump into an empty database, whole, ready for the server', async () => {
    const db = await empty();
    const counts = Object.fromEntries((await restore(db, DUMP)).map((c) => [c.table, c.rows]));
    expect(counts).toMatchObject({ accounts: 1, devices: 1, gardens: 1, rate_windows: 0 });
    await db.query('SET search_path = public');
    // the migrations it was made with count as applied; only newer ones run
    const known = (await db.query<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id')).rows.map((r) => r.id);
    const all = await loadMigrations();
    expect(await migrate(db, all)).toEqual(all.map((m) => m.id).filter((id) => !known.includes(id)));
    // foreign keys came along: the garden goes with its account
    await db.query('DELETE FROM accounts');
    expect((await db.query('SELECT 1 FROM gardens')).rows).toEqual([]);
  });

  it('refuses a database with tables, a cut-off dump and one that is not ours, leaving nothing', async () => {
    const used = await empty();
    await used.query('CREATE TABLE mine (id int)');
    await expect(restore(used, DUMP)).rejects.toThrow('not empty (it has mine)');

    const db = await empty();
    await expect(restore(db, DUMP.slice(0, DUMP.indexOf('ADD CONSTRAINT') + 20))).rejects.toThrow();
    expect(await tablesOf(db)).toEqual([]);
    await expect(restore(db, 'CREATE TABLE public.other (id int);')).rejects.toThrow('no garden tables');
    expect(await tablesOf(db)).toEqual([]);
  });
});
