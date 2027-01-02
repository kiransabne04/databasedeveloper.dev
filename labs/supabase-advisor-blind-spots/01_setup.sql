-- Disposable lab only: run as supabase_admin in a throwaway supabase/postgres container.
\set ON_ERROR_STOP on
-- auth.jwt() exists on hosted Supabase; the bare image does not include it.
do $do$ begin if to_regprocedure('auth.jwt()') is null then
  create function auth.jwt() returns jsonb language sql stable as
  $f$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $f$;
end if; end $do$;
-- The bare image ships an older auth.uid(). Use the definition from Supabase Auth's migrations.
create or replace function auth.uid() returns uuid language sql stable as $f$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid $f$;
-- The linter reads storage.buckets and storage policies; the bare image has no storage tables.
create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text, public boolean);
create table if not exists storage.objects (id uuid primary key, bucket_id text, name text);
grant usage on schema auth, public to authenticated;

create table public.workspaces (id int primary key, name text not null);
create table public.workspace_members (
  workspace_id int not null references public.workspaces, user_id uuid not null,
  removed_at timestamptz, primary key (workspace_id, user_id));
create index on public.workspace_members (user_id);
create table public.invoices (
  id int primary key, workspace_id int not null references public.workspaces,
  created_by uuid not null, total numeric not null);
create index on public.invoices (workspace_id);
create index on public.invoices (created_by);
insert into public.workspaces select g, 'ws ' || g from generate_series(1, 200) g;
insert into public.workspace_members values
  (1, '00000000-0000-0000-0000-00000000000a', null),
  (1, '00000000-0000-0000-0000-00000000000b', now());      -- removed from the workspace
insert into public.invoices
  select g, 1, case when g <= 3 then '00000000-0000-0000-0000-00000000000b'::uuid
                    else '00000000-0000-0000-0000-00000000000a'::uuid end, 100 * g from generate_series(1, 5) g;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.invoices enable row level security;
create policy ws_read on public.workspaces for select to authenticated using (
  id in (select m.workspace_id from public.workspace_members m where m.user_id = (select auth.uid()) and m.removed_at is null));
create policy own_membership on public.workspace_members for select to authenticated using (user_id = (select auth.uid()));

create table public.notes (id int primary key, user_id uuid not null, reviewer_id uuid not null, body text not null);
insert into public.notes select g, md5('u' || g % 1000)::uuid, md5('u' || g % 997)::uuid, repeat('x', 60)
  from generate_series(1, 1000000) g;
alter table public.notes enable row level security;
create function public.current_user_id() returns uuid language sql stable
  set search_path = '' as $$ select auth.uid() $$;
revoke execute on function public.current_user_id() from public, anon;
grant execute on function public.current_user_id() to authenticated;

create type public.ticket_status as enum ('open', 'closed');
-- workspace 1 owns 20% of tickets; 1% of all tickets are open
create table public.tickets (
  id int primary key, workspace_id int not null references public.workspaces,
  status text not null, status_enum public.ticket_status not null,
  created_at timestamptz not null, title text not null);
insert into public.tickets
  select g, case when g % 5 = 0 then 1 else 2 + g % 199 end, s, s::public.ticket_status,
         timestamptz '2026-01-01' + g * interval '1 second', repeat('t', 80)
  from (select g, case when (g / 5) % 100 = 0 then 'open' else 'closed' end s from generate_series(1, 2000000) g) x;
alter table public.tickets enable row level security;
create policy tenant_read on public.tickets for select to authenticated
  using (workspace_id = (select (auth.jwt() -> 'app_metadata' ->> 'workspace_id')::int));
grant select on all tables in schema public to authenticated;
vacuum analyze;
