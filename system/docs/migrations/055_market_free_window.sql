-- ============================================================================
-- 055_market_free_window.sql
--
-- A Free shop may post for seven days, and once more only if it posted nothing in
-- them. Regular and Pro are untouched.
--
-- The week is not stored. It runs from the later of two dates the shop row already
-- carries — the day the shop opened, and the day its last paid month ended — so a
-- shop whose plan expires falls back into the free rule with a week of its own
-- rather than meeting a deadline it was never given. A shop that pays again is not
-- Free, and a shop that lets that renewal run out gets a fresh week from that date.
-- No scheduler is involved, which is the same shape as the expiry rules of 038 and
-- 054: the answer is computed whenever it is asked for.
--
-- One column is added, and it is the one thing that cannot be derived:
--
--   `last_post_at` — the moment this shop last put a live listing on the board.
--
-- It is a column rather than a count of `marketplace_listings` because
-- `removeListing` deletes a row outright: a rule built on "does this shop have any
-- listings" would hand the grace back to anyone who posted, deleted, and posted
-- again. The row keeps the fact even after the listing is gone.
--
-- "Posted in them" is measured against the current week, not against the shop's
-- whole life, so the listings a shop put up while it was paying do not spend a free
-- grace it never used.
--
-- Enforcement lives here rather than in the page, for the same reason the caps of
-- 021 and 038 do: every write the board makes goes through this table, and a browser
-- is the one thing that cannot be trusted to count its own posts. Like
-- `guard_market_listing_cap`, the gate skips a caller with no shop session, so the
-- console can still put an item back on the board for a shop it manages.
--
-- Apply with `node tools/db.mjs apply` alongside 054. Nothing here depends on the
-- three-tier rename: it asks `market_vendor_plan()` whether the shop is Free, a
-- question both the two-word and the three-word versions answer the same way.
-- ============================================================================

begin;

-- 1. The mark ------------------------------------------------------------------

alter table public.marketplace_vendors
  add column if not exists last_post_at timestamptz;

-- Shops that have already posted keep that fact, so the rule does not arrive as a
-- fresh grace. Deleted listings cannot be recovered here; the worst this does is
-- treat a shop as newer than it is, which is the generous side.
update public.marketplace_vendors v
  set last_post_at = s.newest
  from (select vendor_id, max(created_at) as newest
          from public.marketplace_listings
         group by vendor_id) s
 where s.vendor_id = v.id
   and v.last_post_at is null;

comment on column public.marketplace_vendors.last_post_at is
  'the last time this shop put a live listing on the board, including listings since deleted; compared against the current free week, not against the shop''s whole life';

-- 2. The gate ------------------------------------------------------------------

create or replace function public.guard_market_free_window()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_free boolean;
  v_from timestamptz;   -- the day this shop's free week began
  v_last timestamptz;
begin
  if new.status <> 'live' then
    return new;                          -- a listing taken down posts nothing
  end if;

  select public.market_vendor_plan(v.id) = 'free',
         case when v.plan_expires_at is not null
                   and v.plan_expires_at < now()
                   and v.plan_expires_at > v.created_at
              then v.plan_expires_at
              else v.created_at end,
         v.last_post_at
    into v_free, v_from, v_last
    from public.marketplace_vendors v
   where v.id = new.vendor_id;

  if not found then
    return new;                          -- the console, or a listing with no shop behind it
  end if;

  if v_free
     and public.current_market_vendor_id() is not null
     and now() >= v_from + interval '7 days'
     and v_last is not null
     and v_last >= v_from then
    raise exception 'A free shop posts for 7 days, and once more if it posted nothing in them. This shop''s week is used up — Regular and Pro post without a limit.'
      using errcode = '23514',
            hint = 'Buy a plan on the shop''s plan page to keep posting.';
  end if;

  -- Stamped on every path that stores a live listing, including the console's, so a
  -- post made anywhere spends the week the same way.
  update public.marketplace_vendors
    set last_post_at = now()
    where id = new.vendor_id;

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

-- Verification. Each block ends in a `raise`, so nothing it writes survives; the
-- live rows it touches must be handed back afterwards from the same read that
-- picked them. Run with `node tools/db.mjs exec <file>`.
--
--   -- the column, the trigger, and the date each shop's week ends on
--   select shop_slug, plan,
--          greatest(created_at, coalesce(case when plan_expires_at < now() then plan_expires_at end, created_at))
--            + interval '7 days' as free_posts_until,
--          last_post_at
--     from public.marketplace_vendors order by created_at;
--
--   select tgname from pg_trigger where tgname = 'market_free_window';
--
-- The branches below are the whole rule. Note `set local role authenticated` and the
-- faked claim: the gate only binds a caller that has a shop session, so a probe run
-- as the table owner proves the stamp but never the refusal.
--
--   do $$
--   declare v uuid; owner uuid; probe text := '';
--   begin
--     select id, user_id into v, owner from public.marketplace_vendors
--      where user_id is not null order by created_at limit 1;
--     perform set_config('request.jwt.claims', json_build_object('sub', owner)::text, true);
--
--     -- 1. inside the week: allowed, and the post is recorded
--     update public.marketplace_vendors set plan = 'free', plan_expires_at = null,
--            created_at = now() - interval '1 hour', last_post_at = null where id = v;
--     insert into public.marketplace_listings (vendor_id, title, price) values (v, 'probe055 inside', 100);
--     probe := probe || 'inside=ok stamp=' || (select last_post_at is not null
--                                             from public.marketplace_vendors where id = v) || '; ';
--
--     -- 2. eight days in, having posted inside the week: refused
--     update public.marketplace_vendors set created_at = now() - interval '8 days' where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, price) values (v, 'probe055 late', 100);
--       probe := probe || 'late-posted=ALLOWED(BAD); ';
--     exception when check_violation then probe := probe || 'late-posted=refused(ok); '; end;
--
--     -- 3. eight days in but nothing posted inside the week: the one grace post
--     update public.marketplace_vendors set last_post_at = now() - interval '9 days' where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, price) values (v, 'probe055 grace', 100);
--       probe := probe || 'grace=ok; ';
--     exception when others then probe := probe || 'grace=REFUSED(' || sqlerrm || '); '; end;
--
--     -- 4. the grace spent: refused again
--     begin
--       insert into public.marketplace_listings (vendor_id, title, price) values (v, 'probe055 after', 100);
--       probe := probe || 'after-grace=ALLOWED(BAD); ';
--     exception when check_violation then probe := probe || 'after-grace=refused(ok); '; end;
--
--     -- 5. a paid shop posts whatever the calendar says
--     update public.marketplace_vendors set plan = 'pro', plan_expires_at = now() + interval '20 days' where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, price) values (v, 'probe055 paid', 100);
--       probe := probe || 'paid=ok; ';
--     exception when others then probe := probe || 'paid=REFUSED(' || sqlerrm || '); '; end;
--
--     -- 6. the month ran out yesterday: Free again, with a week of its own starting then
--     update public.marketplace_vendors set plan = 'pro', plan_expires_at = now() - interval '1 day',
--            created_at = now() - interval '300 days', last_post_at = now() - interval '2 days' where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, price) values (v, 'probe055 lapsed', 100);
--       probe := probe || 'lapsed-week=ok; ';
--     exception when others then probe := probe || 'lapsed-week=REFUSED(' || sqlerrm || '); '; end;
--
--     -- 7. eight days after that lapse, with a post inside the new week: refused
--     update public.marketplace_vendors set plan_expires_at = now() - interval '8 days' where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, price) values (v, 'probe055 lapsed-over', 100);
--       probe := probe || 'lapsed-over=ALLOWED(BAD); ';
--     exception when check_violation then probe := probe || 'lapsed-over=refused(ok); '; end;
--
--     raise exception 'PROBE %', probe;
--   end $$;
--
-- Undo:
--   drop trigger if exists market_free_window on public.marketplace_listings;
--   drop function if exists public.guard_market_free_window();
--   alter table public.marketplace_vendors drop column if exists last_post_at;
