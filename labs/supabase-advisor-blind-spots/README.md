# Lab: what the Supabase Advisors miss

Write-up: https://walstack.io/insights/supabase-advisors-production-blind-spots

Runs the SQL behind Supabase's Advisors ([splinter](https://github.com/supabase/splinter), commit
`cc529aa`, PostgreSQL License, see `splinter.LICENSE`) against generated data and compares the findings with query results,
plans and lock waits.

```sh
./run-lab.sh   # needs Docker; about one minute
```

The script starts a disposable `supabase/postgres:17.11.0.004` container and rewrites `output/`.

- `02_policies.sql`: ownership policy leak, and per-row function calls on 1M rows
- `03_indexes.sql`: RLS with composite, enum and partial indexes on 2M rows
- `run-lab.sh`: insert wait during DDL on 100 and 5M rows

Each query runs twice; the article quotes the second run. `unused_index` findings are hidden because every index in
a new lab is unused. The setup adds `auth.jwt()`, a minimal `storage` schema and the `auth.uid()` definition from Supabase
Auth's migrations, which the bare image lacks. Pooler behavior is not tested here.
