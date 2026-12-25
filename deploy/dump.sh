#!/usr/bin/env bash
# Writes the database at DATABASE_URL to a file, with the pg_dump of the server's own version.
# --inserts: the copy can be put back with Node alone (deploy/restore.ts). Rate-limit counts are left out.
set -euo pipefail
out="$1"
major="$(node --input-type=module -e "
  import pg from 'pg';
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  console.log(Math.floor(Number((await c.query('SHOW server_version_num')).rows[0].server_version_num) / 10000));
  await c.end();")"
docker run --rm --network host --env DATABASE_URL "postgres:$major" sh -c \
  'exec pg_dump "$DATABASE_URL" --no-owner --no-privileges --inserts --rows-per-insert=100 --exclude-table-data=rate_windows' > "$out"
echo "$major" > "$out.major"
grep -q 'PostgreSQL database dump complete' "$out" || { echo "The copy is cut short." >&2; exit 1; }
