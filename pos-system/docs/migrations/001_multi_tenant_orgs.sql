-- ============================================================================
-- 001_multi_tenant_orgs.sql
-- KuikAR multi-tenancy foundation: organizations, org scoping, RLS.
--
-- Run in Supabase Dashboard -> SQL Editor (runs as postgres).
-- Idempotent and data-preserving: adds columns and policies only.
--
-- IMPORTANT: organization_id gets a TEMPORARY default of the KuikAR org so
-- the currently deployed app (which does not send organization_id yet)
-- keeps working. Migration 002 removes the defaults once the app code sets
-- organization_id explicitly on every insert.
-- ============================================================================

begin;

-- 1. Organizations ------------------------------------------------------------

create table if not exists public.organizations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  slug          text not null unique,
  app_name      text,
  logo_url      text,
  primary_color text default '#F5A623',
  plan          text not null default 'trial',
  status        text not null default 'active' check (status in ('active', 'suspended')),
  created_at    timestamptz not null default now()
);

-- Default tenant. Every org starts with KuikAR branding until it edits it.
insert into public.organizations (name, slug, app_name)
values ('KuikAR', 'kuikar', 'KuikAR')
on conflict (slug) do nothing;

-- 2. Org column on every business table --------------------------------------

do $$
declare
  org1 uuid;
  t text;
begin
  select id into org1 from public.organizations where slug = 'kuikar';

  foreach t in array array['profiles', 'items', 'sales', 'messages', 'subscriptions'] loop
    execute format(
      'alter table public.%I add column if not exists organization_id uuid not null default %L
         references public.organizations(id) on delete cascade',
      t, org1
    );
    execute format(
      'create index if not exists %I on public.%I (organization_id)',
      t || '_organization_id_idx', t
    );
  end loop;
end $$;

-- 3. Helper functions --------------------------------------------------------
-- SECURITY DEFINER so policies can read the caller's profile without
-- recursing into profiles' own RLS (owner postgres bypasses RLS).

create or replace function public.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select organization_id from public.profiles where id = auth.uid()
$$;

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = auth.uid()
$$;

revoke execute on function public.current_org_id() from public, anon;
revoke execute on function public.current_user_role() from public, anon;
grant execute on function public.current_org_id() to authenticated;
grant execute on function public.current_user_role() to authenticated;

-- 4. Replace every existing policy on these tables ---------------------------
-- A leftover permissive policy would undermine tenant isolation.

-- Keep a record of the policies being replaced so the old state is recoverable.
create table if not exists public._migration_policy_backup (
  captured_at timestamptz not null default now(),
  tablename   text,
  policyname  text,
  cmd         text,
  roles       name[],
  qual        text,
  with_check  text
);

alter table public._migration_policy_backup enable row level security;

insert into public._migration_policy_backup (tablename, policyname, cmd, roles, qual, with_check)
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('organizations', 'profiles', 'items', 'sales', 'messages', 'subscriptions');

do $$
declare p record;
begin
  for p in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in ('organizations', 'profiles', 'items', 'sales', 'messages', 'subscriptions')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

alter table public.organizations enable row level security;
alter table public.profiles      enable row level security;
alter table public.items         enable row level security;
alter table public.sales         enable row level security;
alter table public.messages      enable row level security;
alter table public.subscriptions enable row level security;

-- 5. Policies ----------------------------------------------------------------

create policy org_select_own on public.organizations
  for select to authenticated
  using (id = public.current_org_id());

create policy org_update_admin on public.organizations
  for update to authenticated
  using (id = public.current_org_id() and public.current_user_role() in ('manager', 'admin'))
  with check (id = public.current_org_id() and public.current_user_role() in ('manager', 'admin'));

create policy profiles_select_org on public.profiles
  for select to authenticated
  using (organization_id = public.current_org_id());

create policy profiles_update_org on public.profiles
  for update to authenticated
  using (organization_id = public.current_org_id()
         and (id = auth.uid() or public.current_user_role() in ('manager', 'admin')))
  with check (organization_id = public.current_org_id());

-- Profil rows are created by the auth.users trigger; the app never inserts
-- profiles, so only the auth service role needs INSERT.
create policy profiles_insert_auth_admin on public.profiles
  for insert to supabase_auth_admin
  with check (true);

create policy items_select_org on public.items
  for select to authenticated
  using (organization_id = public.current_org_id());

create policy items_insert_org on public.items
  for insert to authenticated
  with check (organization_id = public.current_org_id());

create policy items_update_org on public.items
  for update to authenticated
  using (organization_id = public.current_org_id())
  with check (organization_id = public.current_org_id());

create policy items_delete_org on public.items
  for delete to authenticated
  using (organization_id = public.current_org_id());

create policy sales_select_org on public.sales
  for select to authenticated
  using (organization_id = public.current_org_id());

create policy sales_insert_org on public.sales
  for insert to authenticated
  with check (organization_id = public.current_org_id());

create policy messages_select_org on public.messages
  for select to authenticated
  using (organization_id = public.current_org_id());

create policy messages_insert_org on public.messages
  for insert to authenticated
  with check (organization_id = public.current_org_id() and sender_id = auth.uid());

-- Writes happen only through the backend (service role bypasses RLS).
create policy subscriptions_select_org on public.subscriptions
  for select to authenticated
  using (organization_id = public.current_org_id()
         and (user_id = auth.uid() or public.current_user_role() in ('manager', 'admin')));

commit;

-- ============================================================================
-- Verification (run after the migration):
--
--   select id, slug, name from public.organizations;
--   select tablename, policyname, cmd from pg_policies
--     where schemaname = 'public'
--       and tablename in ('organizations','profiles','items','sales','messages','subscriptions')
--     order by 1, 2;
--   select 'sales' t, count(*) from public.sales
--     union all select 'items', count(*) from public.items
--     union all select 'profiles', count(*) from public.profiles
--     union all select 'messages', count(*) from public.messages
--     union all select 'subscriptions', count(*) from public.subscriptions;
--
-- Rollback: restore the project from a Supabase backup taken before running
-- this migration (Dashboard -> Database -> Backups).
-- ============================================================================