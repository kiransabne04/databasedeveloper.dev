#!/bin/bash
# Runs every scenario in a disposable supabase/postgres container. Writes output/*.txt.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p output
c=$(docker run -d --rm --shm-size=1g --cpus=4 --memory=4g -v "$PWD":/lab:ro \
  -e POSTGRES_PASSWORD=lab -e PGPASSWORD=lab public.ecr.aws/supabase/postgres:17.11.0.004)
trap 'docker stop "$c" >/dev/null 2>&1 || true' EXIT
for _ in {1..60}; do docker exec "$c" pg_isready -q -h 127.0.0.1 -U postgres && break; sleep 1; done
sleep 4  # the image restarts once after its init scripts
p() { docker exec "$c" psql -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -U supabase_admin -d postgres "$@"; }
p -f /lab/01_setup.sql
p -f /lab/02_policies.sql > output/02_policies.txt 2>&1
p -f /lab/03_indexes.sql > output/03_indexes.txt 2>&1

# 5. How long one INSERT waits when it arrives about 150 ms after each DDL statement starts.
load() { p -c "drop table if exists public.events" -c "create table public.events (id int primary key, ref int not null, payload text not null)" \
  -c "insert into public.events select g, g, md5(g::text) from generate_series(1, $1) g" -c "vacuum analyze public.events" 2>/dev/null; }
probe() { # label, ddl
  docker exec "$c" bash -c '
    q="psql -X -q -h 127.0.0.1 -U supabase_admin -d postgres"
    $q -c "\timing on" -c "$1" > /tmp/ddl.txt 2>&1 &
    sleep 0.15
    $q -c "\timing on" -c "insert into public.events values (-(random()*1e9)::int, 1, md5(random()::text))" > /tmp/ins.txt 2>&1
    wait
    echo "$0 | DDL $(grep -o "Time: [0-9.]* ms" /tmp/ddl.txt) | INSERT $(grep -o "Time: [0-9.]* ms" /tmp/ins.txt)"' "$1" "$2"
}
{
  for n in 100 5000000; do
    load $n; echo "== $n rows"
    for i in 1 2 3; do
      probe "create index, run $i" "create index ev_a on public.events (payload)"; p -c "drop index if exists public.ev_a"
      probe "create index concurrently, run $i" "create index concurrently ev_b on public.events (payload)"; p -c "drop index if exists public.ev_b"
    done
    probe "alter column int to bigint" "alter table public.events alter column ref type bigint"
    probe "add column with constant default" "alter table public.events add column plan text not null default 'free'"
  done
} > output/05_locks.txt 2>&1
echo 'Done. See output/.'
