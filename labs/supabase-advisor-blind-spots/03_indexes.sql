\set ON_ERROR_STOP on
\pset format unaligned
\pset fieldsep ' | '
\pset tuples_only on
set max_parallel_workers_per_gather = 0;
set jit = off;
\set tbl tickets
\set q 'explain (analyze, buffers) select id, title from public.tickets where status = ''open'' order by created_at desc limit 50;'
\set e 'explain (analyze, buffers) select id, title from public.tickets where status_enum = ''open'' order by created_at desc limit 50;'
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","app_metadata":{"workspace_id":1}}';
\echo === 3a no index on workspace_id
\i /lab/lint.sql
set role authenticated; :q :q reset role;
\echo === 3b index on workspace_id only
create index tickets_ws on public.tickets (workspace_id); analyze public.tickets;
\i /lab/lint.sql
set role authenticated; :q :q reset role;
\echo === 3c composite (workspace_id, status), text column
create index tickets_ws_status on public.tickets (workspace_id, status); analyze public.tickets;
\i /lab/lint.sql
set role authenticated; :q :q reset role;
\echo === 3d composite (workspace_id, status_enum), enum column, with RLS
create index tickets_ws_enum on public.tickets (workspace_id, status_enum); analyze public.tickets;
\i /lab/lint.sql
set role authenticated; :e :e reset role;
\echo === 3e same enum query and explicit tenant filter, RLS bypassed (owner)
explain (analyze, buffers) select id, title from public.tickets where workspace_id = 1 and status_enum = 'open' order by created_at desc limit 50;
explain (analyze, buffers) select id, title from public.tickets where workspace_id = 1 and status_enum = 'open' order by created_at desc limit 50;
\echo === 3f partial index on the enum value, with RLS
create index tickets_open on public.tickets (workspace_id, created_at desc) where status_enum = 'open'; analyze public.tickets;
set role authenticated; :e :e reset role;
select oprname, oprleft::regtype, proname, proleakproof from pg_operator o join pg_proc p on p.oid = o.oprcode
where proname in ('texteq','uuid_eq','int4eq','enum_eq','timestamptz_gt','texticlike','jsonb_contains','ts_match_vq','arraycontains') order by 4, 3;
