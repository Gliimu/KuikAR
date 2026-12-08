-- ============================================================================
-- 025_kuikar_business_links.sql
-- The shop on the market and the company on the job board stop being separate
-- logins of their own: they hang off the business, so one business handle
--   <slug>.<username>@kuikar.com
-- opens the terminal, its shop and its hiring dashboard, with one password.
--
-- How the link works, and why it needs so little:
--
--   marketplace_vendors and job_employers already match a row to the signed-in
--   user by user_id. Point user_id at the business's own auth user and every
--   existing policy in 015 and 022 — listings, enquiries, postings,
--   applications, pictures — applies to the business without being rewritten.
--   business_id is added beside it so a shop can be traced back to the company
--   that runs it, and so one business cannot quietly hold two of either.
--
-- The separate-account doors are untouched: a shop that applied at
-- shop.kuikar.com/start-selling keeps its @shop.kuikar.com login, and a company
-- that registered at jobs.kuikar.com/start-hiring keeps its @jobs.kuikar.com
-- one. Only rows created from kuikar.com/account carry a business_id, and only
-- those sign in with the business handle. Nothing is backfilled.
--
-- Run in the Supabase SQL Editor. Safe to re-run.
-- ============================================================================

begin;

-- 1. The shop belongs to the business ------------------------------------------

alter table public.marketplace_vendors
  add column if not exists business_id uuid references public.kuikar_businesses (id) on delete set null;

-- One shop per business. A second row would split the same company's listings
-- across two dashboards and two shop pages.
create unique index if not exists marketplace_vendors_business_idx
  on public.marketplace_vendors (business_id)
  where business_id is not null;

comment on column public.marketplace_vendors.business_id is
  'Set when the shop was opened from kuikar.com/account. The row''s user_id is then the business auth user, and the shop signs in with the business handle. Null for every shop that applied at the market directly.';

-- 2. The company belongs to the business ---------------------------------------

alter table public.job_employers
  add column if not exists business_id uuid references public.kuikar_businesses (id) on delete set null;

create unique index if not exists job_employers_business_idx
  on public.job_employers (business_id)
  where business_id is not null;

comment on column public.job_employers.business_id is
  'Set when the company was registered from kuikar.com/account. The row''s user_id is then the business auth user, and the company signs in with the business handle. Null for every company that registered at the job board directly.';

-- 3. Reading the link ----------------------------------------------------------
-- current_market_vendor_id() and current_job_employer_id() need no change: they
-- already answer "the row whose user_id is the caller", and for a business
-- login that is this row. The guards that stop a shop or company approving
-- itself compared a fixed list of columns, so they are restated here to freeze
-- business_id too: a signed-in vendor or employer may not move its row under a
-- different business (which would hand another company's handle its shop).

create or replace function public.guard_market_vendor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_shop uuid;
begin
  select public.current_market_vendor_id() into caller_shop;
  if caller_shop is null then
    return new;
  end if;

  if new.status is distinct from old.status
     or new.user_id is distinct from old.user_id
     or new.shop_slug is distinct from old.shop_slug
     or new.business_id is distinct from old.business_id then
    raise exception 'Only KuikAR can change a shop''s approval'
      using errcode = '42501';
  end if;

  return new;
end
$$;

create or replace function public.guard_job_employer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_company uuid;
begin
  select public.current_job_employer_id() into caller_company;
  if caller_company is null then
    return new;
  end if;

  if new.status is distinct from old.status
     or new.is_demo is distinct from old.is_demo
     or new.user_id is distinct from old.user_id
     or new.company_slug is distinct from old.company_slug
     or new.business_id is distinct from old.business_id then
    raise exception 'Only KuikAR can change a company''s approval'
      using errcode = '42501';
  end if;

  return new;
end
$$;

-- 4. Existing rows stay as they are --------------------------------------------
-- No UPDATE, no backfill. A shop or company that signed up on its own board has
-- business_id null and keeps signing in exactly as before.

commit;

-- Verification:
--   select column_name from information_schema.columns
--     where table_name = 'marketplace_vendors' and column_name = 'business_id';   -- 1 row
--   select column_name from information_schema.columns
--     where table_name = 'job_employers' and column_name = 'business_id';         -- 1 row
--   select indexname from pg_indexes
--     where indexname in ('marketplace_vendors_business_idx', 'job_employers_business_idx');
--     -- expect both
--   select count(*) from public.marketplace_vendors where business_id is not null;  -- 0
--   select count(*) from public.job_employers where business_id is not null;        -- 0
--   select proname from pg_proc
--     where proname in ('guard_market_vendor', 'guard_job_employer');               -- both

-- Undo:
--   Restore guard_market_vendor from 015_marketplace.sql §6 and guard_job_employer
--   from 022_job_board.sql §8 FIRST — the versions above read new.business_id and
--   would fail on every update once the column is gone.
--   drop index if exists public.marketplace_vendors_business_idx;
--   drop index if exists public.job_employers_business_idx;
--   alter table public.marketplace_vendors drop column if exists business_id;
--   alter table public.job_employers drop column if exists business_id;
