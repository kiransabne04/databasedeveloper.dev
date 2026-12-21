# Lab: would a tenant shard key spread this workload?

Write-up: https://walstack.io/sharding-postgresql-techniques-for-horizontal-scalability#worked-example

Behind the worked example in the sharding guide. Every number on that page comes from `out-lab.txt` in this folder.

Run on 21 Dec 2026: PostgreSQL 18.6 (`postgres:18` image) on a laptop (Docker Desktop, arm64, 10 cores).
One node, `shared_buffers = 256MB`, `pg_stat_statements` loaded. Nothing is actually sharded: the lab measures
the workload on one node, then calculates where each tenant would land under a hash router (`hashint4(tenant_id) % N`).

## Data and workload

- `tenants`: 2,000 rows. `events`: one row per write, indexed on `(tenant_id, created_at)`.
- pgbench, 8 clients, 4 threads, 60 seconds. Tenant chosen with `random_zipfian(1, 2000, 1.1)`.
- Script weights: 80 insert one event, 18 count one tenant's events in the last hour,
  2 cross-tenant report (`GROUP BY kind` over the last five minutes, no tenant filter).

## Reproduce

```sh
./run-lab.sh > out-lab.txt 2>&1
```

## Results

| Check | Result |
|---|---|
| Transactions | 429,853 in 60 s (7,162 tps) |
| Share of execution time | per-tenant read 50.1%, cross-tenant report 47.3%, write 2.6% |
| Write concentration | top tenant 16.9%, top 10 45.4%, top 100 72.4% of 344,021 rows |
| Busiest shard's share of writes (hash on tenant) | 2 shards 58.9%, 4: 37.2%, 8: 23.2%, 16: 20.4%, 32: 19.2% |
| Write headroom vs one node (100% / busiest share) | 1.70×, 2.69×, 4.31×, 4.90×, 5.22× |
| Busiest tenant on a dedicated node, rest hashed on 8 shards | 5.92× (limited by the dedicated node at 16.9%) |

Headroom is a ceiling: it assumes every shard is as large as today's node and ignores routing and
cross-shard overhead. The Zipfian exponent is a modelling choice, not a measurement of any real application.
Exact counts change between runs and machines. Use the shape of the result, not the absolute values.
