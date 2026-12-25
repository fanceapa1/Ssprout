#!/usr/bin/env bash
# Restores a dump into a throwaway Postgres of the same version, as the owner would after a loss.
set -euo pipefail
dump="$1"
name="try-dump-$$"
trap 'docker rm --force "$name" > /dev/null 2>&1 || true' EXIT
docker run --detach --name "$name" --env POSTGRES_PASSWORD=throwaway --publish 127.0.0.1:55432:5432 "postgres:$(cat "$dump.major")" > /dev/null
for _ in $(seq 60); do
  # over TCP: the server that sets the database up listens on its socket only
  docker exec "$name" pg_isready --quiet --host 127.0.0.1 --username postgres && break
  sleep 1
done
RESTORE_DATABASE_URL=postgres://postgres:throwaway@127.0.0.1:55432/postgres npx tsx deploy/restore.ts "$dump" --plain
