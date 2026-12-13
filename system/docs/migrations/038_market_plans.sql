-- ============================================================================
-- 038_market_plans.sql
--
-- The market starts charging for one thing: a Pro shop. Free shops keep three
-- photos on a listing; Pro shops get ten today, and the video and chat
-- features of the same plan land on top of this row rather than in a second
-- billing system.
--
-- The rules this file puts in the database:
--
--   platform_settings.market_pro_monthly — the price, edited in the console.
--   marketplace_vendors.plan/plan_expires_at — what the shop bought, until when.
--   market_plan_payments — one row per payment or grant, reference unique, so a
--     refreshed callback cannot credit twice.
--
-- Expiry is computed, never scheduled: a shop is Pro only while plan = 'pro'
-- and plan_expires_at is still in the future. A lapsed shop simply reads as
-- Free again, and its existing listings stay live — the cap applies to what is
-- saved next, not retroactively to what is already on the board.
--
-- The photo cap is a trigger, not a screen rule: the listing form explains the
-- limit, but the browser could be bypassed. Every writer, including the
-- backend's own "sell this stock online" route, passes through it.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The price ---------------------------------------------------------------
-- One row, edited at admin.kuikar.com. The bounds are wide enough for a real
-- price change and narrow enough that a typo cannot ask a shop for millions.
alter table public.platform_settings
  add column if not exists market_pro_monthly int not null default 900
  check (market_pro_monthly between 100 and 100000);

comment on column public.platform_settings.market_pro_monthly is
  'naira per month for a Pro market shop; read by /api/pricing and the plan checkout';

-- 2. What the shop bought ----------------------------------------------------
alter table public.marketplace_vendors
  add column if not exists plan text not null default 'free'
  check (plan in ('free', 'pro'));

alter table public.marketplace_vendors
  add column if not exists plan_expires_at timestamptz;

comment on column public.marketplace_vendors.plan is
  'the last plan bought; entitlement is plan = plan AND plan_expires_at > now()';

comment on column public.marketplace_vendors.plan_expires_at is
  'end of the prepaid Pro period; null or past means Free';

create index if not exists marketplace_vendors_plan_idx
  on public.marketplace_vendors (plan, plan_expires_at);

-- A vendor may edit their own shop row (market_vendors_update_own). Column
-- grants are what keep the plan out of the tenant's hands — the same trick 036
-- and 037 used. Without this, a shop could write itself Pro forever from the
-- browser with its own sign-in.
revoke update (plan, plan_expires_at) on public.marketplace_vendors from authenticated;

-- 3. The one question the trigger asks ---------------------------------------
-- SECURITY DEFINER because the answer must not depend on the writer's own
-- policy, and stable so the planner can fold it. Expiry is the comparison, not
-- a stored flag: no scheduled job exists to forget.
create or replace function public.market_vendor_plan(p_vendor uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1
      from public.marketplace_vendors v
      where v.id = p_vendor
        and v.plan = 'pro'
        and v.plan_expires_at is not null
        and v.plan_expires_at > now()
    ) then 'pro'
    else 'free'
  end
$$;

revoke all on function public.market_vendor_plan(uuid) from public, anon, authenticated;
grant execute on function public.market_vendor_plan(uuid) to service_role;

-- 4. The receipts ------------------------------------------------------------
-- Service-role only (RLS on, no policies, grants revoked): a payment row is
-- evidence, and evidence is not something a browser writes. `reference` is
-- unique, which is what makes a double verification harmless.
create table if not exists public.market_plan_payments (
  id          uuid primary key default gen_random_uuid(),
  vendor_id   uuid not null references public.marketplace_vendors(id) on delete cascade,
  months      int not null check (months between 1 and 12),
  amount      int not null check (amount > 0),
  reference   text not null unique,
  source      text not null default 'paystack' check (source in ('paystack', 'admin')),
  granted_by  uuid,
  paid_at     timestamptz not null default now(),
  created_at  timestamptz not null default now()
);

create index if not exists market_plan_payments_vendor_idx
  on public.market_plan_payments (vendor_id, created_at desc);

alter table public.market_plan_payments enable row level security;
revoke all on public.market_plan_payments from anon, authenticated;
grant all on public.market_plan_payments to service_role;

-- 5. The photo cap -----------------------------------------------------------
-- jsonb array, so jsonb_array_length rather than array_length. A malformed
-- value (not an array) is treated as zero rather than failing the save for a
-- reason the shop cannot act on.
create or replace function public.market_listings_photo_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan  text := public.market_vendor_plan(new.vendor_id);
  v_cap   int  := case when v_plan = 'pro' then 10 else 3 end;
  v_count int  := case
                    when jsonb_typeof(new.images) = 'array'
                      then jsonb_array_length(new.images)
                    else 0
                  end;
begin
  if v_count > v_cap then
    raise exception 'A % shop can attach up to % photos to one listing', v_plan, v_cap
      using errcode = 'check_violation',
            hint = 'A Pro shop may attach up to 10 photos.';
  end if;
  return new;
end
$$;

drop trigger if exists market_listings_photo_cap on public.marketplace_listings;
create trigger market_listings_photo_cap
  before insert or update of images, vendor_id on public.marketplace_listings
  for each row execute function public.market_listings_photo_cap();

commit;

-- Verification (after applying):
--
--   select column_name, data_type, column_default from information_schema.columns
--   where table_schema = 'public' and table_name = 'marketplace_vendors'
--     and column_name in ('plan', 'plan_expires_at');
--
--   select market_pro_monthly from public.platform_settings where id = 1;
--
-- Behaviour, proved with role-switched probes that roll themselves back and
-- write no payment (no credential needed):
--
--   -- a Free shop may not save four photos
--   do $$
--   declare v uuid; probe text;
--   begin
--     select id into v from public.marketplace_vendors order by created_at limit 1;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, images)
--       values (v, 'probe four photos', '["a","b","c","d"]'::jsonb);
--       probe := 'ALLOWED — the cap is not binding';
--     exception when check_violation then
--       probe := 'refused as it should be';
--     end;
--     raise exception 'PROBE free cap: %', probe;
--   end $$;
--
--   (The raise rolls the probe listing back; nothing is left behind.) The same
--   probe after `update marketplace_vendors set plan = 'pro',
--   plan_expires_at = now() + interval '1 day' where id = v` must insert
--   without complaint, and with plan_expires_at in the past must refuse again.
--
-- A tenant trying to write their own plan with `set local role authenticated`
-- and their own JWT claims must fail with 42501 (the column revoke).
--
-- Rollback:
--   drop trigger if exists market_listings_photo_cap on public.marketplace_listings;
--   drop function if exists public.market_listings_photo_cap();
--   drop function if exists public.market_vendor_plan(uuid);
--   drop table if exists public.market_plan_payments;
--   alter table public.marketplace_vendors drop column if exists plan_expires_at;
--   alter table public.marketplace_vendors drop column if exists plan;
--   alter table public.platform_settings drop column if exists market_pro_monthly;
