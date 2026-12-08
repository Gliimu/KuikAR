-- ============================================================================
-- 024_kuikar_businesses.sql
-- A person opens one KuikAR account and, from it, starts the businesses they
-- run. A business is a separate login (its own password, its own name), because
-- a shop must be able to carry on when the person changes their personal
-- password, and because staff join the business, not the person. What the
-- personal account adds is ownership: it can open that business without being
-- told the business password again, and kuikar.com/account is the one page that
-- lists everything the person owns.
--
-- The login scheme this depends on, already agreed with the preflight report:
--
--   person    <username>@kuikar.com
--   business  <slug>.<username>@kuikar.com
--
-- The business handle uses the owner's personal username on purpose: at the
-- POS sign-in a manager types the business name, their own username and the
-- business password, and nobody has to remember a second username. One auth
-- user per business, so the same company identity can later post listings on
-- the market and vacancies on the job board without a second account.
--
-- This migration only records ownership and links the POS organization. The
-- shop and job board tables get their link in the migration that starts using
-- them, so nothing here is half-wired.
--
-- Run in the Supabase SQL Editor. Safe to re-run. Nothing here touches an
-- existing row: organizations.business_id stays null for every organization
-- already running, and the business app keeps working before it is applied.
-- ============================================================================

begin;

-- 1. The business a person owns ------------------------------------------------

create table if not exists public.kuikar_businesses (
  id               uuid primary key default gen_random_uuid(),
  -- The person who started it. Restrict, not cascade: deleting an account must
  -- not silently take a live business and its staff logins with it.
  owner_account_id uuid not null references public.kuikar_accounts (id) on delete restrict,
  -- The business's own auth.users row. Unique, because a business is one login
  -- that every tool shares; two rows would split the company in two.
  auth_user_id     uuid not null unique references auth.users (id) on delete restrict,
  name             text not null check (char_length(name) between 2 and 60),
  -- The first part of the business login and the POS organization's slug, kept
  -- the same so the business code, the name and the login resolve to one thing.
  slug             text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  created_at       timestamptz not null default now()
);

comment on table public.kuikar_businesses is
  'A business started from a personal KuikAR account. The business is its own login; the account owns it and can open it from kuikar.com/account.';
comment on column public.kuikar_businesses.slug is
  'First part of <slug>.<username>@kuikar.com and of the POS organization slug. Fixed at creation, so a printed business code and a login never disagree.';

create index if not exists kuikar_businesses_owner_idx
  on public.kuikar_businesses (owner_account_id, created_at);

-- 2. The POS organization belongs to the business ------------------------------

alter table public.organizations
  add column if not exists business_id uuid references public.kuikar_businesses (id) on delete set null;

-- One organization per business: the POS trial, plan and features are the
-- organization's, and a second row would bill the same business twice.
create unique index if not exists organizations_business_idx
  on public.organizations (business_id)
  where business_id is not null;

comment on column public.organizations.business_id is
  'Set when this organization was started from kuikar.com/account. Null for every organization that signed up at the terminal directly, which keeps that door working unchanged.';

-- 3. Row-level security --------------------------------------------------------
-- Reading is the owner's alone. Nothing writes through PostgREST: a business
-- row and its auth user are made together by the backend, which checks that the
-- caller owns the account and reserves the slug, so there is no insert policy.

alter table public.kuikar_businesses enable row level security;

drop policy if exists kuikar_businesses_own on public.kuikar_businesses;
create policy kuikar_businesses_own on public.kuikar_businesses
  for select to authenticated
  using (owner_account_id = public.current_kuikar_account_id());

-- 4. Existing rows stay as they are --------------------------------------------
-- No UPDATE, no backfill. A business that signed up at the terminal has no
-- personal owner until a later migration claims it; until then the account page
-- simply does not list it, and the terminal signs it in exactly as before.

commit;

-- Verification:
--   select count(*) from public.kuikar_businesses;          -- 0 until one is started
--   select count(*) from public.organizations where business_id is not null;  -- 0
--   select tablename, policyname, cmd from pg_policies
--     where tablename = 'kuikar_businesses';
--     -- expect exactly one: kuikar_businesses_own, select
--   select conname from pg_constraint
--     where conrelid = 'public.kuikar_businesses'::regclass;
--     -- expect the primary key, both foreign keys, the unique slug and the unique auth_user_id
--   select indexname from pg_indexes
--     where tablename in ('kuikar_businesses', 'organizations')
--       and indexname in ('kuikar_businesses_owner_idx', 'organizations_business_idx');
--
--   -- anon must see nothing (expect 0 rows / PGRST301):
--   --   curl "https://<project>.supabase.co/rest/v1/kuikar_businesses?select=id" \
--   --        -H "apikey: <publishable key>" -H "Authorization: Bearer <publishable key>"

-- Undo:
--   drop policy if exists kuikar_businesses_own on public.kuikar_businesses;
--   drop index if exists public.organizations_business_idx;
--   alter table public.organizations drop column if exists business_id;
--   drop table if exists public.kuikar_businesses;
