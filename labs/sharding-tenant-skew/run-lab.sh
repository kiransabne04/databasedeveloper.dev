#!/usr/bin/env bash
# Sharding decision lab: does a tenant shard key spread this workload's writes?
# Single PostgreSQL 18 node. Measures the workload, then simulates hash placement
# of tenants onto N shards. Nothing is actually sharded.
# Usage: ./run-lab.sh > out-lab.txt 2>&1
set -euo pipefail
IMG=${IMG:-postgres:18}
C=shard-skew-lab
docker rm -f $C >/dev/null 2>&1 || true
docker run -d --name $C -e POSTGRES_HOST_AUTH_METHOD=trust "$IMG" \
  -c shared_preload_libraries=pg_stat_statements -c pg_stat_statements.track=top \
  -c shared_buffers=256MB >/dev/null
until docker exec $C pg_isready -U postgres -q; do sleep 1; done
sleep 2
P() { docker exec -i $C psql -U postgres -X -v ON_ERROR_STOP=1 "$@"; }

echo "== version"; P -Atc "select version()"
P -q <<'SQL'
CREATE EXTENSION pg_stat_statements;
-- 2,000 tenants of a hypothetical B2B SaaS app.
CREATE TABLE tenants (id int PRIMARY KEY, name text NOT NULL);
INSERT INTO tenants SELECT g, 'tenant-' || g FROM generate_series(1, 2000) g;
CREATE TABLE events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id  int NOT NULL REFERENCES tenants(id),
  kind       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  payload    text
);
CREATE INDEX events_tenant_created_idx ON events (tenant_id, created_at);
SQL

# Tenant choice follows a Zipfian distribution (pgbench random_zipfian, s = 1.1):
# a few tenants are much busier than the rest, as in most multi-tenant SaaS.
cat > /tmp/write.sql <<'PGB'
\set t random_zipfian(1, 2000, 1.1)
INSERT INTO events (tenant_id, kind, payload) VALUES (:t, 'page_view', repeat('x', 200));
PGB
cat > /tmp/read.sql <<'PGB'
\set t random_zipfian(1, 2000, 1.1)
SELECT count(*) FROM events WHERE tenant_id = :t AND created_at > now() - interval '1 hour';
PGB
cat > /tmp/report.sql <<'PGB'
SELECT kind, count(*) FROM events WHERE created_at > now() - interval '5 minutes' GROUP BY kind;
PGB
docker cp /tmp/write.sql $C:/tmp/write.sql; docker cp /tmp/read.sql $C:/tmp/read.sql; docker cp /tmp/report.sql $C:/tmp/report.sql

P -qc "select pg_stat_statements_reset()" >/dev/null
echo "== workload: pgbench, 8 clients, 60 s, weights write 80 / tenant read 18 / cross-tenant report 2"
docker exec $C pgbench -U postgres -n -c 8 -j 4 -T 60 \
  -f /tmp/write.sql@80 -f /tmp/read.sql@18 -f /tmp/report.sql@2 postgres \
  | grep -E 'number of transactions actually processed|tps =|SQL script|- weight|latency average'

echo "== statement mix from pg_stat_statements"
P -c "
select case when query ilike 'insert into events%' then 'tenant write'
            when query ilike '%where tenant_id =%' then 'tenant read'
            when query ilike '%group by kind%' then 'cross-tenant report'
            else 'other' end as class,
       sum(calls) as calls,
       round(sum(total_exec_time)::numeric, 0) as total_ms,
       round(100 * sum(total_exec_time)::numeric / sum(sum(total_exec_time)::numeric) over (), 1) as pct_time
from pg_stat_statements
where query ilike any (array['insert into events%', '%where tenant_id =%', '%group by kind%'])
group by 1 order by total_ms desc"

echo "== write concentration by tenant"
P -c "
with per as (select tenant_id, count(*) as n from events group by tenant_id),
     tot as (select sum(n) as total from per)
select (select count(*) from per) as tenants_with_writes,
       (select total from tot) as rows_written,
       round(100.0 * max(n) / (select total from tot), 1) as top1_pct,
       round(100.0 * (select sum(n) from (select n from per order by n desc limit 10) x) / (select total from tot), 1) as top10_pct,
       round(100.0 * (select sum(n) from (select n from per order by n desc limit 100) x) / (select total from tot), 1) as top100_pct
from per"

echo "== simulated hash placement of tenants on N shards (hashint4, as a stand-in for any hash router)"
P -c "
with per as (select tenant_id, count(*) as n from events group by tenant_id),
     tot as (select sum(n)::numeric as total from per),
     s as (select g as shards from unnest(array[2,4,8,16,32]) g),
     placed as (
       select s.shards, abs(hashint4(per.tenant_id)) % s.shards as shard, sum(per.n) as n
       from per cross join s group by 1, 2)
select shards,
       round(100.0 / shards, 1) as ideal_pct_per_shard,
       round(100 * max(n) / (select total from tot), 1) as busiest_shard_pct,
       round((select total from tot) / max(n), 2) as write_headroom_x
from placed group by shards order by shards"

echo "== the same, if the busiest tenant were moved to a dedicated node"
P -c "
with per as (select tenant_id, count(*) as n from events group by tenant_id),
     top as (select tenant_id, n from per order by n desc limit 1),
     tot as (select sum(n)::numeric as total from per),
     s as (select g as shards from unnest(array[2,4,8,16,32]) g),
     placed as (
       select s.shards, abs(hashint4(per.tenant_id)) % s.shards as shard, sum(per.n) as n
       from per cross join s where per.tenant_id <> (select tenant_id from top) group by 1, 2)
select shards as shared_shards,
       round(100 * (select n from top) / (select total from tot), 1) as dedicated_node_pct,
       round(100 * max(n) / (select total from tot), 1) as busiest_shared_shard_pct,
       round((select total from tot) / greatest(max(n), (select n from top)), 2) as write_headroom_x
from placed group by shards order by shards"

docker rm -f $C >/dev/null
