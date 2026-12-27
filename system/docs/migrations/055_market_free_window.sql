-- ============================================================================
-- 055_market_free_window.sql
--
-- A Free shop may post for seven days from the day it opened. After that it may
-- post once more only if it posted nothing inside its week — the shop that never
-- found the board keeps its one shot, the shop that used its week has used it.
-- Regular and Pro are untouched.
--
-- Two marks on the shop row carry the whole rule:
--
--   `free_window_start` — the day the seven days begin, and
--   `first_listing_at`  — the moment the shop put a listing on the board.
--
-- A column rather than a count of rows, because `removeListing` deletes a listing
-- outright: a rule built on "does this shop have any rows" would reset itself for
-- anyone who posted, deleted, and posted again. The mark is written once and is
-- never cleared, so a grace cannot be renewed.
--
-- The seven days start at `created_at` for a new shop. Shops that already exist
-- are given the week from the day this file runs, because a window nobody was ever
-- told about is not a limit, it is a lock-out: `greatest(created_at, now())`.
--
-- Enforcement lives here, not in the page, for the same reason the caps of 021 and
-- 038 do — every write the board makes goes through this table, and a browser is
-- the one thing that cannot be trusted to count its own posts. The trigger skips a
-- caller with no shop session, exactly as `guard_market_listing_cap` does, so the
-- console can still put an item back on the board for a shop it manages.
--
-- Apply with `node tools/db.mjs apply` alongside 054. Nothing in this file depends
-- on the three-tier rename: it asks `market_vendor_plan()` whether the shop is Free,
-- a question both the two-word and the three-word version answer the same way.
-- ============================================================================

begin;

-- 1. The two marks -------------------------------------------------------------

alter table public.marketplace_vendors
  add column if not exists free_window_start timestamptz,
  add column if not exists first_listing_at timestamptz;

update public.marketplace_vendors
  set free_window_start = greatest(created_at, now())
  where free_window_start is null;

alter table public.marketplace_vendors
  alter column free_window_start set not null,
  alter column free_window_start set default now();

comment on column public.marketplace_vendors.free_window_start is
  'the day this shop''s seven days of free posting began; a shop older than the rule was given its week from the day the rule landed';

comment on column public.marketplace_vendors.first_listing_at is
  'the first time this shop ever put a listing on the board, including listings since deleted; null means the shop has never posted';

-- 2. The gate ------------------------------------------------------------------

create or replace function public.guard_market_free_window()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_free    boolean;
  v_started timestamptz;
  v_posted  timestamptz;
begin
  if new.status <> 'live' then
    return new;
  end if;

  select (public.market_vendor_plan(new.vendor_id) = 'free'),
         free_window_start, first_listing_at
    into v_free, v_started, v_posted
    from public.marketplace_vendors
   where id = new.vendor_id;

  if not found then
    return new;                       -- the console, or a listing with no shop behind it
  end if;

  if public.current_market_vendor_id() is not null
     and v_free
     and v_started is not null
     and now() >= v_started + interval '7 days'
     and v_posted is not null then
    raise exception 'A free shop posts for its first 7 days, and once more if it posted nothing in them. This shop''s window has closed — Regular and Pro post without a limit.'
      using errcode = '23514',
            hint = 'Buy a plan on the shop''s plan page to keep posting.';
  end if;

  -- Stamped after the decision, and on every path that stores a live listing, so a
  -- post made through the backend spends the grace just as a post from the board does.
  if v_posted is null then
    update public.marketplace_vendors
      set first_listing_at = now()
      where id = new.vendor_id
        and first_listing_at is null;
  end if;

  return new;
end
$$;

revoke execute on function public.guard_market_free_window() from public, anon;
grant execute on function public.guard_market_free_window() to authenticated;

drop trigger if exists market_free_window on public.marketplace_listings;
create trigger market_free_window
  before insert or update of status on public.marketplace_listings
  for each row
  execute function public.guard_market_free_window();

commit;

-- Verification (after applying). Every write the probes make is undone by the
-- `raise` at the end of each block, so nothing survives; run the whole file with
-- `node tools/db.mjs exec <file>`.
--
--   -- the columns, the default, the trigger
--   select column_name, is_nullable, column_default
--     from information_schema.columns
--    where table_name = 'marketplace_vendors'
--      and column_name in ('free_window_start', 'first_listing_at');
--
--   select tgname, pg_trigger.tgtype from pg_trigger
--    where tgrelid = 'public.marketplace_listings'::regclass
--      and tgname = 'market_free_window';
--
--   -- nobody was locked out on the day it landed: the earliest window ends in the future
--   select min(free_window_start) + interval '7 days' as first_lockout, now() as at
--     from public.marketplace_vendors;
--
-- Behaviour, against one Free shop at a time:
--
--   do $$
--   declare v uuid; probe text := ''; begin
--     select id into v from public.marketplace_vendors
--      where plan = 'free' order by created_at limit 1;
--
--     -- inside the week: a post is allowed and the mark lands
--     update public.marketplace_vendors set free_window_start = now() - interval '1 hour',
--                                          first_listing_at = null where id = v;
--     insert into public.marketplace_listings (vendor_id, title, price)
--       values (v, 'probe inside week', 100);
--     probe := probe || 'inside=' || (select first_listing_at is not null
--                                     from public.marketplace_vendors where id = v) || '(want true); ';
--
--     -- past the week, having posted: refused
--     update public.marketplace_vendors set free_window_start = now() - interval '8 days' where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, price)
--         values (v, 'probe too late', 100);
--       probe := probe || 'late-posted=ALLOWED(BAD); ';
--     exception when check_violation then probe := probe || 'late-posted=refused(ok); '; end;
--
--     -- past the week, but never posted: the one grace post is allowed
--     update public.marketplace_vendors set first_listing_at = null where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, price)
--         values (v, 'probe grace post', 100);
--       probe := probe || 'grace=ok; ';
--     exception when others then probe := probe || 'grace=REFUSED(' || sqlerrm || '); '; end;
--
--     -- the grace is spent: a second post after it is refused
--     begin
--       insert into public.marketplace_listings (vendor_id, title, price)
--         values (v, 'probe after grace', 100);
--       probe := probe || 'after-grace=ALLOWED(BAD); ';
--     exception when check_violation then probe := probe || 'after-grace=refused(ok); '; end;
--
--     raise exception 'PROBE %', probe;
--   end $$;
--
-- Note the probes write as the table owner, so `current_market_vendor_id()` is null
-- and the gate is skipped: they prove the mark is stamped, not the refusal. The
-- refusal is a browser-path rule and is proved by posting from a shop dashboard
-- whose `free_window_start` has been pushed into the past — set it back afterwards:
--
--   update public.marketplace_vendors set free_window_start = created_at where id = '<shop>';
--
-- A paid shop is verified separately: set `plan` to 'regular' with a future
-- `plan_expires_at`, push the window eight days back with `first_listing_at` set,
-- and post — it must go through.
--
-- Undo:
--   drop trigger if exists market_free_window on public.marketplace_listings;
--   drop function if exists public.guard_market_free_window();
--   alter table public.marketplace_vendors
--     drop column if exists free_window_start,
--     drop column if exists first_listing_at;
