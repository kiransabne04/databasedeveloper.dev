set search_path = rls_bench; -- run after loading 1M rows
\pset format unaligned
\t on
create index if not exists docs_team_id_idx on docs(team_id);
create index if not exists docs_user_id_idx on docs(user_id); analyze docs;
select user_id as uid from docs where user_id=md5('u1')::uuid limit 1 \gset
select set_config('request.jwt.claims', json_build_object('sub', :'uid')::text, false) \g /dev/null
select 'teams', count(*) from team_members where user_id=:'uid';
\echo == A3 bare indexed
drop policy if exists p on docs; create policy p on docs for select to authenticated using (user_id = auth.uid());
set role authenticated; explain (analyze,buffers,costs off,timing off) select count(*) from docs; reset role;
\echo == B3 IN
drop policy p on docs; create policy p on docs for select to authenticated using (team_id in (select m.team_id from team_members m where m.user_id = (select auth.uid())));
set role authenticated; explain (analyze,buffers,costs off,timing off) select * from docs order by created_at desc limit 20; reset role;
\echo == B4 ANY ARRAY
drop policy p on docs; create policy p on docs for select to authenticated using (team_id = any(array(select my_teams())));
set role authenticated; explain (analyze,buffers,costs off,timing off) select * from docs order by created_at desc limit 20; reset role;
\echo == B5 ANY ARRAY inline subquery, no function
drop policy p on docs; create policy p on docs for select to authenticated using (team_id = any(array(select m.team_id from team_members m where m.user_id = (select auth.uid()))));
set role authenticated; explain (analyze,buffers,costs off,timing off) select * from docs order by created_at desc limit 20; reset role;
