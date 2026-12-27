-- usage: psql -v n=1000000 -f 01_schema.sql   (n rows, 100 rows per user, 1000 rows per team, 5 teams per user)
-- everything lives in its own schema; an existing auth schema or auth.uid() is never touched
drop schema if exists rls_bench cascade; create schema rls_bench; create schema if not exists auth;
set search_path = rls_bench;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
-- same shape as Supabase's helper: SQL, STABLE, reads the JWT claim setting
do $do$ begin if to_regprocedure('auth.uid()') is null then
create function auth.uid() returns uuid language sql stable as $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $f$;
grant usage on schema auth to authenticated;
end if; end $do$;
create table docs (id bigint primary key, user_id uuid not null, team_id bigint not null,
                   created_at timestamptz not null, body text not null);
create table team_members (team_id bigint, user_id uuid, primary key (user_id, team_id));
select setseed(0.42);
insert into docs
select g, md5('u' || (1 + floor(random() * (:n / 100)))::bigint)::uuid,
       1 + floor(random() * (:n / 1000))::bigint,
       timestamptz '2026-01-01' + g * interval '1 second', repeat('x', 100)
from generate_series(1, :n) g;
insert into team_members
select distinct 1 + floor(random() * (:n / 1000))::bigint, md5('u' || u)::uuid
from generate_series(1, :n / 100) u, generate_series(1, 5);
create or replace function is_member(t bigint) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from rls_bench.team_members where team_id = t and user_id = auth.uid()) $$;
create or replace function my_teams() returns setof bigint language sql stable security definer set search_path = '' as $$
  select team_id from rls_bench.team_members where user_id = auth.uid() $$;
grant usage on schema rls_bench to authenticated;
grant select on docs, team_members to authenticated;
alter table docs enable row level security;
alter table team_members enable row level security;
create policy own on team_members for select to authenticated using (user_id = (select auth.uid()));
vacuum analyze docs; vacuum analyze team_members;
