-- ============================================================================
-- 021_market_trust.sql
-- Three things the board at shop.kuikar.com promises but cannot yet keep:
--
--   1. It says "every shop is checked by Kuikar before it opens", and the two
--      shops on it today were written by us as samples. A `is_demo` mark lets
--      the page say "Example" instead of implying a real seller.
--   2. `views/support#report` sends a buyer to "Report a shop or a listing", and
--      there is nowhere to send it. `marketplace_reports` is that place.
--   3. Taking a listing down records no who or why: `marketplace_vendors` has
--      one `reviewed_by` that the next decision overwrites. `marketplace_moderation_log`
--      keeps every decision instead.
--
-- It also caps how many listings one shop may keep on the board at once, so a
-- single seller cannot become the board.
--
-- Run in the Supabase SQL Editor. Safe to re-run. Nothing here deletes a row,
-- so the demo marks can be lifted by setting is_demo = false when a real shop
-- takes its place.
-- ============================================================================

begin;

-- 1. A shop can be marked as ours ---------------------------------------------
-- One flag, on the shop rather than on each listing: a listing belongs to a
-- shop, so "this seller is a sample" already answers "is this thing for sale
-- real?". Only KuikAR can set it (see the guard in section 5).

alter table public.marketplace_vendors
  add column if not exists is_demo boolean not null default false;

comment on column public.marketplace_vendors.is_demo is
  'true = a shop KuikAR wrote to show the board working. It is labelled Example and carries no verified tick.';

-- The two sample shops are the ones whose pictures are static files rather than
-- uploads (017_demo_listing_photos.sql put them under /market/img/listings/).
-- Matching on that beats typing their names in: it finds exactly the seeded data
-- even if a slug is later renamed. The slugs are listed too, so a demo shop with
-- no pictures still gets marked.

update public.marketplace_vendors v
   set is_demo = true
 where (
        v.shop_slug in ('bala-odd-ends', 'mummy-chi-corner')
        or exists (
          select 1 from public.marketplace_listings l
           where l.vendor_id = v.id
             and l.images::text like '%/market/img/listings/%'
        )
      )
   and v.is_demo = false;

-- 2. Reports: what a buyer tells us about a shop ------------------------------

create table if not exists public.marketplace_reports (
  id              uuid primary key default gen_random_uuid(),
  -- The shop being reported. A report about the whole shop (a fake seller, an
  -- abusive reply) leaves listing_id null.
  vendor_id       uuid not null references public.marketplace_vendors(id) on delete cascade,
  listing_id      uuid references public.marketplace_listings(id) on delete cascade,
  reason          text not null
                  check (reason in ('fake', 'dead', 'price', 'prohibited', 'offensive', 'other')),
  note            text not null default '' check (char_length(note) <= 1000),
  reporter_name   text check (reporter_name is null or char_length(reporter_name) <= 80),
  reporter_contact text check (reporter_contact is null or char_length(reporter_contact) <= 120),
  reporter_ip     text,
  status          text not null default 'open'
                  check (status in ('open', 'actioned', 'dismissed')),
  resolution      text not null default '' check (char_length(resolution) <= 1000),
  resolved_by     uuid,
  resolved_at     timestamptz,
  created_at      timestamptz not null default now()
);

create index if not exists marketplace_reports_status_idx
  on public.marketplace_reports (status, created_at desc);
create index if not exists marketplace_reports_vendor_idx
  on public.marketplace_reports (vendor_id);
create index if not exists marketplace_reports_listing_idx
  on public.marketplace_reports (listing_id) where listing_id is not null;

-- 3. The moderation trail ------------------------------------------------------
-- `detail` carries what changed (old -> new) as a sentence, because the console
-- shows it to a human and no query needs to read it back apart.

create table if not exists public.marketplace_moderation_log (
  id           bigint generated always as identity primary key,
  actor        uuid,
  actor_email  text,
  action       text not null,
  target_table text not null check (target_table in ('vendor', 'listing', 'report')),
  target_id    text not null,
  detail       text not null default '',
  created_at   timestamptz not null default now()
);

create index if not exists marketplace_moderation_log_recent_idx
  on public.marketplace_moderation_log (created_at desc);

-- 4. Row-level security --------------------------------------------------------
-- Both tables are enabled with no policies, on purpose. The board writes a
-- report through the backend, which rate limits it per address and checks the
-- honeypot; the console reads both through the backend, which authenticates a
-- platform admin. `service_role` bypasses row-level security, so those two work
-- while anon and a signed-in vendor see nothing at all — a vendor must not be
-- able to read the report filed against them, or learn who filed it.

alter table public.marketplace_reports enable row level security;
alter table public.marketplace_moderation_log enable row level security;

-- 5. A vendor still cannot lift their own demo mark ----------------------------
-- Restated whole (create or replace) with is_demo added to the list of columns
-- only KuikAR may move. Same shape as before: a caller with no shop — the
-- backend, the console — passes straight through.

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
     or new.is_demo is distinct from old.is_demo
     or new.user_id is distinct from old.user_id
     or new.shop_slug is distinct from old.shop_slug then
    raise exception 'Only KuikAR can change a shop''s approval'
      using errcode = '42501';
  end if;

  return new;
end
$$;

revoke execute on function public.guard_market_vendor() from public, anon;
grant execute on function public.guard_market_vendor() to authenticated;

-- 6. One shop cannot own the whole board ---------------------------------------
-- 20 live listings, per shop, at once. Sold and taken-down rows do not count, so
-- a seller who clears their board gets the room back. Skipped when the caller has
-- no shop session (the backend and the console), matching section 5.

create or replace function public.guard_market_listing_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  live_count int;
begin
  if new.status <> 'live' or public.current_market_vendor_id() is null then
    return new;
  end if;

  select count(*) into live_count
    from public.marketplace_listings
   where vendor_id = new.vendor_id
     and status = 'live'
     and id <> new.id;

  if live_count >= 20 then
    raise exception 'A shop keeps 20 listings on the board at a time. Take one down to post another.'
      using errcode = '23514';
  end if;

  return new;
end
$$;

revoke execute on function public.guard_market_listing_cap() from public, anon;
grant execute on function public.guard_market_listing_cap() to authenticated;

drop trigger if exists market_listing_cap on public.marketplace_listings;
create trigger market_listing_cap
  before insert or update of status on public.marketplace_listings
  for each row
  execute function public.guard_market_listing_cap();

commit;

-- Verification:
--   select shop_slug, shop_name, status, is_demo from public.marketplace_vendors order by created_at;
--     -- expect the two sample shops true, everything else false
--   select conname, tgtype from pg_trigger
--     where tgname in ('market_vendor_guard', 'market_listing_cap');
--   select tablename, policyname from pg_policies
--     where tablename in ('marketplace_reports', 'marketplace_moderation_log');
--     -- expect zero rows: no policy is the policy
--   select count(*) from public.marketplace_reports;   -- 0 until a report arrives
--
--   -- anon must not be able to read either table. Expect PGRST301 / 0 rows:
--   --   curl "https://<project>.supabase.co/rest/v1/marketplace_reports?select=id" \
--   --        -H "apikey: <publishable key>" -H "Authorization: Bearer <publishable key>"
--
-- Undo:
--   drop trigger if exists market_listing_cap on public.marketplace_listings;
--   drop function if exists public.guard_market_listing_cap();
--   drop table if exists public.marketplace_moderation_log, public.marketplace_reports;
--   alter table public.marketplace_vendors drop column if exists is_demo;
