\set ON_ERROR_STOP on
\pset format unaligned
\pset fieldsep ' | '
\pset tuples_only on
set max_parallel_workers_per_gather = 0;
set jit = off;
\echo === 1. Ownership policy on a shared table
create policy invoices_read on public.invoices for select to authenticated using (created_by = (select auth.uid()));
\set tbl invoices
\i /lab/lint.sql
begin; set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select 'removed member sees ' || count(*) || ' invoices' from public.invoices; 
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select 'current member sees ' || count(*) || ' invoices' from public.invoices; commit;
alter policy invoices_read on public.invoices using (workspace_id in (
  select m.workspace_id from public.workspace_members m where m.user_id = (select auth.uid()) and m.removed_at is null));
\echo --- after membership policy
begin; set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select 'removed member sees ' || count(*) || ' invoices' from public.invoices;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select 'current member sees ' || count(*) || ' invoices' from public.invoices; commit;

\echo === 2. Per-row calls (1,000,000 rows, no index)
\set tbl notes
create policy notes_read on public.notes for select to authenticated using (true);
select set_config('request.jwt.claims', json_build_object('sub', md5('u7')::uuid, 'role', 'authenticated')::text, false);
\echo --- 2a bare auth.uid()
alter policy notes_read on public.notes using (user_id = auth.uid());
\i /lab/lint.sql
set role authenticated; explain (analyze, buffers) select count(*) from public.notes; explain (analyze, buffers) select count(*) from public.notes; reset role;
\echo --- 2b wrapped
alter policy notes_read on public.notes using (user_id = (select auth.uid()));
\i /lab/lint.sql
set role authenticated; explain (analyze, buffers) select count(*) from public.notes; explain (analyze, buffers) select count(*) from public.notes; reset role;
\echo --- 2c one call wrapped, one bare
alter policy notes_read on public.notes using (user_id = (select auth.uid()) or reviewer_id = auth.uid());
\i /lab/lint.sql
set role authenticated; explain (analyze, buffers) select count(*) from public.notes; explain (analyze, buffers) select count(*) from public.notes; reset role;
\echo --- 2d both wrapped
alter policy notes_read on public.notes using (user_id = (select auth.uid()) or reviewer_id = (select auth.uid()));
\i /lab/lint.sql
set role authenticated; explain (analyze, buffers) select count(*) from public.notes; explain (analyze, buffers) select count(*) from public.notes; reset role;
\echo --- 2e call hidden in a helper function
alter policy notes_read on public.notes using (user_id = public.current_user_id());
\i /lab/lint.sql
set role authenticated; explain (analyze, buffers) select count(*) from public.notes; explain (analyze, buffers) select count(*) from public.notes; reset role;
\echo --- 2f helper wrapped
alter policy notes_read on public.notes using (user_id = (select public.current_user_id()));
\i /lab/lint.sql
set role authenticated; explain (analyze, buffers) select count(*) from public.notes; explain (analyze, buffers) select count(*) from public.notes; reset role;
