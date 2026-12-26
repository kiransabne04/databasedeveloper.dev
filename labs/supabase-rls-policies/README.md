# Lab: Supabase RLS policy patterns at 100K, 1M and 10M rows

Write-up: https://walstack.io/insights/supabase-rls-in-vs-any-array

The lab times nine row-level security policies on generated data. The article shows eight
in its table and discusses the ninth in the text. Its timings come from `results.json`.
The captured plans are in `plans-1m.txt`.

## Reproduce

Needs Docker and Node.js, and about 5 GB of free disk for the 10M run.

```sh
./run-lab.sh           # 100K, 1M and 10M rows
./run-lab.sh 100000    # one size, plus the 1M plan capture
```

The script creates a disposable PostgreSQL container and writes fresh results to
`results-latest.json` and `plans-latest.txt`. It keeps the published fixtures separate.

## Method

- About 100 rows per user, 1,000 rows per team, and up to five distinct teams per user.
- Queries: `count(*)`, and the 20 newest rows by `created_at`, which has no index.
- `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` reports the median of five runs after warm-up. If the warm-up takes over 20 seconds, it reports that single run.
- PostgreSQL 17, 2 GB `shared_buffers`, parallel query and JIT disabled. Buffer counts include both hits and reads.

The lab uses a stand-in for Supabase’s `auth.uid()` on plain PostgreSQL 17. For an external throwaway database, set the usual `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE` variables and run `WALSTACK_RLS_DISPOSABLE=1 node run.cjs 100000`. The schema loader drops and recreates `rls_bench`. It may create the `authenticated` role, `auth` schema and `auth.uid()` if they are missing. Set `PGSSL=1` when the server requires verified TLS.
