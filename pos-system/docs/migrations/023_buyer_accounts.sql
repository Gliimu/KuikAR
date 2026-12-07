-- ============================================================================
-- 023_buyer_accounts.sql
-- The board at shop.kuikar.com keeps a buyer's shortlist in that one browser
-- (market/js/shortlist.js), so a person who saves six things on a phone and
-- opens the board on a laptop finds an empty list and no way to explain it.
-- There is also no door for a buyer at all: the only account the marketplace
-- can create is a shop, which waits on a person in the console.
--
-- This adds the two pieces the first fix needs:
--
--   1. `kuikar_accounts` — one row per human, created instantly with no review.
--      It is deliberately not called `market_buyers`: the same identity is
--      meant to open every Kuikar product later (the Kuikar Account), so the
--      table is named for the person and the board is just the first thing they
--      can do with it.
--   2. `market_saved` — the shortlist, held against the account instead of the
--      device, with the title copied across at save time so a listing the shop
--      deletes later can still be named on the page.
--
-- A username here is unique across the whole platform, not per business: two
-- people cannot both be `bala`. Vendor logins are unaffected — those stay
-- namespaced by shop inside @shop.kuikar.com — so no existing login changes.
--
-- Run in the Supabase SQL Editor. Safe to re-run. Nothing here touches an
-- existing row, so the board keeps working before it is applied and the device
-- shortlist keeps working for anyone who never creates an account.
-- ============================================================================

begin;

-- 1. One row per person --------------------------------------------------------

create table if not exists public.kuikar_accounts (
  id              uuid primary key default gen_random_uuid(),
  -- auth.users.id of a <username>@kuikar.com login. Unique, because a person is
  -- allowed one account and two rows would split their saved list in half.
  user_id         uuid not null unique references auth.users (id) on delete cascade,
  username        text not null unique
                  check (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  display_name    text check (display_name is null or char_length(display_name) <= 60),
  -- Optional, and the only way back in for someone who forgets their password:
  -- there is no reset link without it. Not verified by this migration, so the
  -- interface must not claim it is.
  recovery_contact text check (recovery_contact is null or char_length(recovery_contact) <= 160),
  created_at      timestamptz not null default now()
);

comment on column public.kuikar_accounts.username is
  'Globally unique across Kuikar. A login handle, not a mailbox: it never receives post.';
comment on column public.kuikar_accounts.recovery_contact is
  'Unverified. An email or a phone number the person typed, kept only so a locked-out account has a way back.';

-- 2. The shortlist, held on the account ----------------------------------------

create table if not exists public.market_saved (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references public.kuikar_accounts (id) on delete cascade,
  listing_id  uuid not null references public.marketplace_listings (id) on delete cascade,
  -- Copied at save time. When a shop takes a listing down the row would
  -- otherwise be an unnamed id, and "A listing" tells a buyer nothing about
  -- what they had wanted.
  title       text check (title is null or char_length(title) <= 90),
  created_at  timestamptz not null default now(),
  unique (account_id, listing_id)
);

create index if not exists market_saved_account_idx
  on public.market_saved (account_id, created_at desc);

-- 3. Who is calling ------------------------------------------------------------
-- Same shape as current_market_vendor_id (015): SECURITY DEFINER so a policy on
-- market_saved can look the caller's account up without that table's own policy
-- being evaluated in the middle of it. The backend signs in with the service
-- role and has no auth.uid(), so it gets null and reads as "not a buyer".

create or replace function public.current_kuikar_account_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.kuikar_accounts where user_id = auth.uid()
$$;

-- anon and authenticated may both call it: a policy is evaluated for every
-- caller, and a stranger browsing the board must simply match nothing rather
-- than fail with a permission error.
revoke execute on function public.current_kuikar_account_id() from public;
grant execute on function public.current_kuikar_account_id() to anon, authenticated, service_role;

-- 4. Row-level security --------------------------------------------------------
-- An account row is readable by its own owner only. Nothing on the board shows a
-- buyer's name to anyone: a saved item is private, so a stranger must not be able
-- to ask which account bookmarked which listing.

alter table public.kuikar_accounts enable row level security;
alter table public.market_saved enable row level security;

drop policy if exists kuikar_account_self on public.kuikar_accounts;
create policy kuikar_account_self on public.kuikar_accounts
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists kuikar_account_self_update on public.kuikar_accounts;
create policy kuikar_account_self_update on public.kuikar_accounts
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- No insert policy on purpose. The row is written by /api/account/join, which
-- rate limits per address, checks the honeypot and refuses a username already
-- taken — none of which is possible from PostgREST.

drop policy if exists market_saved_own on public.market_saved;
create policy market_saved_own on public.market_saved
  for select to authenticated
  using (account_id = public.current_kuikar_account_id());

drop policy if exists market_saved_own_insert on public.market_saved;
create policy market_saved_own_insert on public.market_saved
  for insert to authenticated
  with check (account_id = public.current_kuikar_account_id());

drop policy if exists market_saved_own_delete on public.market_saved;
create policy market_saved_own_delete on public.market_saved
  for delete to authenticated
  using (account_id = public.current_kuikar_account_id());

-- A buyer keeps at most 200 things, which is a shopping list with room to spare
-- and the only ceiling that stops one account filling the table on a free tier.
-- Restated as a trigger rather than a constraint because a count of someone
-- else's rows is not something a check() can ask for.

create or replace function public.guard_market_saved_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  kept int;
begin
  if public.current_kuikar_account_id() is null then
    return new;
  end if;

  select count(*) into kept
    from public.market_saved
   where account_id = new.account_id
     and listing_id <> new.listing_id;

  if kept >= 200 then
    raise exception 'A shortlist holds 200 items. Take something off to add another.'
      using errcode = '23514';
  end if;

  return new;
end
$$;

revoke execute on function public.guard_market_saved_cap() from public, anon;
grant execute on function public.guard_market_saved_cap() to authenticated;

drop trigger if exists market_saved_cap on public.market_saved;
create trigger market_saved_cap
  before insert on public.market_saved
  for each row
  execute function public.guard_market_saved_cap();

commit;

-- Verification:
--   select count(*) from public.kuikar_accounts;   -- 0 until someone joins
--   select tablename, policyname, cmd from pg_policies
--     where tablename in ('kuikar_accounts', 'market_saved');
--     -- expect 2 policies on kuikar_accounts (select, update) and 3 on market_saved
--   select conname from pg_constraint
--     where conrelid = 'public.market_saved'::regclass;
--     -- expect the unique (account_id, listing_id) plus the two foreign keys
--   select tgname from pg_trigger where tgname = 'market_saved_cap';
--
--   -- anon must see nothing. Expect 0 rows / PGRST301 on both:
--   --   curl "https://<project>.supabase.co/rest/v1/market_saved?select=id" \
--   --        -H "apikey: <publishable key>" -H "Authorization: Bearer <publishable key>"
--   --   curl "https://<project>.supabase.co/rest/v1/kuikar_accounts?select=username" \
--   --        -H "apikey: <publishable key>" -H "Authorization: Bearer <publishable key>"
--
-- Undo:
--   drop trigger if exists market_saved_cap on public.market_saved;
--   drop function if exists public.guard_market_saved_cap();
--   drop function if exists public.current_kuikar_account_id();
--   drop table if exists public.market_saved;
--   drop table if exists public.kuikar_accounts;
