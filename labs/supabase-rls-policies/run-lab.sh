#!/bin/bash
# Usage: ./run-lab.sh [100000 1000000 10000000]
set -euo pipefail
cd "$(dirname "$0")"
if [ "$#" -eq 0 ]; then
  set -- 100000 1000000 10000000
fi
node -e 'if (process.argv.slice(1).some(value => !/^\d+$/.test(value) || Number(value) < 1000 || Number(value) > 2147483647 || Number(value) % 1000)) { console.error("Row counts must be positive multiples of 1000 within the PostgreSQL integer range."); process.exit(1); }' "$@"
[ -d node_modules/pg ] || npm install --prefix . --no-save --no-package-lock pg

container=$(docker run -d --rm --shm-size=3g -e POSTGRES_HOST_AUTH_METHOD=trust \
  -p 127.0.0.1::5432 -v "$PWD":/lab:ro postgres:17 \
  -c shared_buffers=2GB -c max_parallel_workers_per_gather=0 -c jit=off -c max_wal_size=8GB)
trap 'docker stop "$container" >/dev/null 2>&1 || true' EXIT
for attempt in {1..60}; do
  if docker exec "$container" pg_isready -q -h 127.0.0.1 -U postgres; then
    break
  fi
  if [ "$attempt" -eq 60 ]; then
    docker logs "$container" >&2
    exit 1
  fi
  sleep 1
done

port=$(docker port "$container" 5432/tcp)
export PSQL_CONTAINER="$container" PGHOST=127.0.0.1 PGPORT="${port##*:}" PGUSER=postgres PGDATABASE=postgres
export WALSTACK_RLS_DISPOSABLE=1
unset PGSSL PGPASSWORD
docker exec "$container" psql -X -U postgres -Atc 'select version()'
node run.cjs "$@"

docker exec "$container" psql -X -q -U postgres -v ON_ERROR_STOP=1 -v n=1000000 -f /lab/01_schema.sql >/dev/null
docker exec "$container" psql -X -U postgres -v ON_ERROR_STOP=1 -f /lab/plans-1m.sql > plans-latest.txt 2>&1
echo 'Done. New measurements are in results-latest.json and plans-latest.txt.'
