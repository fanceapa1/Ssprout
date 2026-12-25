/**
 * Opens a nightly backup and puts it into an empty database (docs/systems/deploy.md › Restore).
 *
 *   npm run backup:restore -- <file.age> --key <key file> --check      try it in memory, change nothing
 *   RESTORE_DATABASE_URL=… npm run backup:restore -- <file.age> --key <key file>
 *   RESTORE_DATABASE_URL=… npm run backup:restore -- <file.sql> --plain      an unencrypted dump
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseDatabaseUrl } from '../server/src/config.ts';
import { openDb, type Db } from '../server/src/db.ts';
import { unseal } from './seal.ts';

/** Commands of the psql program that newer pg_dump versions write around a dump; a driver cannot run them. */
const PSQL_ONLY = /^\\(un)?restrict .*$/gm;

const TABLES = "SELECT quote_ident(table_name) AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1";

export async function tablesOf(db: Db): Promise<string[]> {
  return (await db.query<{ name: string }>(TABLES)).rows.map((r) => r.name);
}

/** Runs a dump made with `pg_dump --inserts` as one transaction, into a database without tables. */
export async function restore(db: Db, sql: string): Promise<Array<{ table: string; rows: number }>> {
  const there = await tablesOf(db);
  if (there.length > 0) throw new Error(`The target database is not empty (it has ${there.join(', ')}). Restore into a new, empty one.`);
  if (/^COPY .* FROM stdin;$/m.test(sql)) throw new Error('This dump was made without --inserts; restore it with the psql program.');
  return db.tx(async (t) => {
    await t.query(sql.replace(PSQL_ONLY, ''));
    const tables = await tablesOf(t);
    if (!tables.includes('schema_migrations') || !tables.includes('accounts')) throw new Error('The dump holds no garden tables. Nothing was restored.');
    const counts = [];
    for (const table of tables) counts.push({ table, rows: Number((await t.query<{ n: number }>(`SELECT count(*) AS n FROM public.${table}`)).rows[0]?.n) });
    if (counts.find((c) => c.table === 'schema_migrations')?.rows === 0) throw new Error('The dump holds tables but no data. Nothing was restored.');
    return counts;
  });
}

async function main(argv: string[]): Promise<void> {
  const flag = (name: string): string | undefined => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const file = argv[0];
  const plain = argv.includes('--plain');
  const check = argv.includes('--check');
  const keyFile = flag('--key');
  if (!file || file.startsWith('--') || (!plain && !keyFile)) throw new Error('usage: npm run backup:restore -- <file.age> --key <key file> [--check]');
  const url = process.env.RESTORE_DATABASE_URL?.trim();
  if (!check && !url) throw new Error('Set RESTORE_DATABASE_URL to the direct address of a new, empty database, or add --check to only try the backup in memory.');

  const bytes = readFileSync(file);
  const sql = Buffer.from(plain ? bytes : await unseal(bytes, readFileSync(keyFile as string, 'utf8'))).toString('utf8');
  const db = await openDb(parseDatabaseUrl(check ? 'pglite:memory' : (url as string)));
  try {
    const counts = await restore(db, sql);
    // the job's log is public: how many people there are is not for it
    if (process.env.GITHUB_ACTIONS) console.log(`restored ${counts.length} tables`);
    else for (const { table, rows } of counts) console.log(`${table.padEnd(24)}${rows}`);
    console.log(check ? 'The backup is good. Nothing was changed.' : 'Restored.');
  } finally {
    await db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
