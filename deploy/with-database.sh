#!/usr/bin/env bash
# Runs a command with DATABASE_URL set to the direct connection of Neon's default branch. The address is
# asked for each time, masked in the log and stored nowhere. Needs NEON_API_KEY and NEON_PROJECT_ID.
set -euo pipefail

url="$(deploy/node_modules/.bin/neon connection-string --project-id "$NEON_PROJECT_ID" --no-analytics --no-color)"
case "$url" in
  postgres://* | postgresql://*) ;;
  *) echo "Neon did not give a database address. Is NEON_PROJECT_ID right, and does NEON_API_KEY belong to that project?" >&2; exit 1 ;;
esac
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  echo "::add-mask::$url"
  password="${url#*://*:}"
  echo "::add-mask::${password%%@*}"
fi
exec env -u NEON_API_KEY DATABASE_URL="$url" "$@"
