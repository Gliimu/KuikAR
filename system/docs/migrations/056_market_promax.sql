-- ============================================================================
-- 056_market_promax.sql
--
-- A fourth shop plan: Promax at ₦3,000 a month. It does not add room on a
-- listing — ten photos and two videos are already what Pro buys — it adds the
-- three things a shop that is serious about selling actually asks for:
--
--   1. its shop page opens without the KuikAR bar, so a buyer who arrives
--      there is looking at the shop rather than at ways to leave it;
--   2. it is the only plan whose shop can be added to a phone's Home Screen
--      under the shop's own name and picture;
--   3. its listings are put in front of people by themselves, on the surfaces
--      advertising would otherwise sell — the market carousel and the partner
--      doors — with no campaign and no ad budget, for as long as the plan holds.
--
-- All three are read from the plan word rather than stored as flags. There is
-- no scheduler on this project (038 established that, and 055 kept to it), so
-- anything written as a boolean would still be true the morning after a plan
-- ran out. `market_vendor_plan()` answers the whole question — the word the shop
-- bought AND its prepaid time lasting — and everything else asks it.
--
-- The rotation is the only genuinely new object here: a function an anonymous
-- visitor may call, which picks each shop's newest live listing and orders the
-- shops by a number that changes with the visitor and the day. Nothing is
-- billed: an advertising campaign buys a spot with a budget, and this file hands
-- the same spots to a plan that has already been paid for. When a campaign does
-- hold a spot, the campaign is served first — money still comes before perk.
--
-- The old `market_listings_video_cap` compares one plan word at a time, so the
-- top tier has to be named in it or a Promax shop finds itself unable to attach
-- the second video it is paying for. The photo cap needs nothing: it only asks
-- whether the shop is Free.
--
-- Run with `node tools/db.mjs apply` AFTER the backend that knows the fourth
-- word is live. A backend that does not know it reads a Promax shop as Free,
-- which is the safe direction (nothing is given away) but would look like a
-- payment that did not land — the fault 054's note about the same order warns of.
-- ============================================================================

begin;

-- 1. The word the shop holds ---------------------------------------------------

alter table public.marketplace_vendors
  drop constraint if exists marketplace_vendors_plan_check;

alter table public.marketplace_vendors
  add constraint marketplace_vendors_plan_check
  check (plan in ('free', 'regular', 'pro', 'promax'));

comment on column public.marketplace_vendors.plan is
  'the last plan bought: free, regular, pro or promax; entitlement is that word AND plan_expires_at > now()';

-- 2. What a shop is on right now ----------------------------------------------
-- Promax is tested before Pro because it is the higher word: a shop that bought
-- Pro and then Promax holds one row, and the plan it paid for last is the one it
-- gets. Shape unchanged from 054 — a shop that does not exist answers 'free' so
-- no trigger has to notice a null.

create or replace function public.market_vendor_plan(p_vendor uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.marketplace_vendors v
      where v.id = p_vendor and v.plan = 'promax'
        and v.plan_expires_at is not null and v.plan_expires_at > now()
    ) then 'promax'
    when exists (
      select 1 from public.marketplace_vendors v
      where v.id = p_vendor and v.plan = 'pro'
        and v.plan_expires_at is not null and v.plan_expires_at > now()
    ) then 'pro'
    when exists (
      select 1 from public.marketplace_vendors v
      where v.id = p_vendor and v.plan = 'regular'
        and v.plan_expires_at is not null and v.plan_expires_at > now()
    ) then 'regular'
    else 'free'
  end
$$;

comment on function public.market_vendor_plan(uuid) is
  'free, regular, pro or promax — the bought word only while plan_expires_at lasts';

-- 3. The price ---------------------------------------------------------------

alter table public.platform_settings
  add column if not exists market_promax_monthly int not null default 3000
  check (market_promax_monthly between 100 and 100000);

comment on column public.platform_settings.market_promax_monthly is
  'naira per month for a Promax market shop: a shop page with no KuikAR bar, an Home Screen install under the shop''s own name, and its listings marketed on the sponsored surfaces without a campaign';

update public.platform_settings
  set market_promax_monthly = 3000
  where id = 1;

-- 4. What each receipt bought -------------------------------------------------
-- The rows already written keep their words; the constraint only widens.

alter table public.market_plan_payments
  drop constraint if exists market_plan_payments_tier_check;

alter table public.market_plan_payments
  add constraint market_plan_payments_tier_check
  check (tier in ('regular', 'pro', 'promax'));

comment on column public.market_plan_payments.tier is
  'which paid tier the months bought. Rows predating the three-tier split are all Regular: ₦900 was its price and nothing else was sold.';

-- 5. The videos --------------------------------------------------------------
-- Two, the same as Pro: what Promax sells is reach and a shop of its own, not a
-- third clip. Written as its own branch rather than a fallthrough so the next
-- tier added here is a visible decision rather than an accident of ordering.

create or replace function public.market_listings_video_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan  text := public.market_vendor_plan(new.vendor_id);
  v_cap   int  := case v_plan
                    when 'promax' then 2
                    when 'pro' then 2
                    when 'regular' then 1
                    else 0
                  end;
  v_clips int  := (
    select count(distinct u) from (
      select new.video_url as u where new.video_url is not null
      union all
      select e.el #>> '{}'
        from jsonb_array_elements(
          case when jsonb_typeof(new.images) = 'array' then new.images else '[]'::jsonb end
        ) as e(el)
    ) as media(u)
    where u ~* '\.(mp4|m4v|webm|mov)(\?|#|$)'
  );
begin
  if v_clips > v_cap then
    raise exception 'A % shop can attach % video% to one listing', v_plan, v_cap,
      case when v_cap = 1 then '' else 's' end
      using errcode = 'check_violation',
            hint = 'A Regular shop carries one video a listing, Pro and Promax carry two.';
  end if;
  return new;
end
$$;

-- 6. The rotation ------------------------------------------------------------
-- One row per Promax shop — its newest live listing — because a board that
-- showed three items from one shop advertises that shop rather than the plan.
-- The order is a hash of the visitor and the date, so two people opening the
-- board see different shops and the same person sees the queue move each day
-- without anything having to run on a timer. `p_visitor` is the same anonymous
-- key the ad billing already uses (051): no account, no cookie, nothing that
-- follows a person between pages.
--
-- An example shop is never carried: its goods, pictures and phone number are
-- invented, and putting them in front of people on the surfaces that sell
-- advertising would be KuikAR advertising a fiction.

create or replace function public.market_promax_spots(p_visitor text, p_count int)
returns table (
  listing_id    uuid,
  title         text,
  price         numeric,
  price_type    text,
  kind          text,
  city          text,
  state         text,
  images        jsonb,
  vendor_id     uuid,
  shop_slug     text,
  shop_name     text,
  logo_url      text,
  app_icon_url  text
)
language sql
stable
security definer
set search_path = ''
as $$
  with newest as (
    select l.id as listing_id, l.title, l.price, l.price_type, l.kind, l.city, l.state, l.images,
           v.id as vendor_id, v.shop_slug, v.shop_name, v.logo_url, v.app_icon_url,
           row_number() over (partition by v.id order by l.created_at desc, l.id) as rn
      from public.marketplace_listings l
      join public.marketplace_vendors v on v.id = l.vendor_id
     where l.status = 'live'
       and v.status = 'approved'
       and coalesce(v.is_demo, false) = false
       and public.market_vendor_plan(v.id) = 'promax'
  )
  select listing_id, title, price, price_type, kind, city, state, images,
         vendor_id, shop_slug, shop_name, logo_url, app_icon_url
    from newest
   where rn = 1
   order by md5(coalesce(p_visitor, '') || current_date::text || listing_id::text)
   limit greatest(1, least(coalesce(p_count, 3), 12));
$$;

revoke execute on function public.market_promax_spots(text, int) from public;
grant execute on function public.market_promax_spots(text, int) to anon, authenticated, service_role;

comment on function public.market_promax_spots(text, int) is
  'one live listing per Promax shop, rotated by visitor and day — the automatic marketing the plan buys without a campaign';

commit;

-- Verification (after applying). Every probe ends in a raise so nothing it writes
-- survives; run the whole block with `node tools/db.mjs exec <file>`.
--
--   -- the four words, the new price, what the video trigger allows
--   select market_promax_monthly, market_pro_monthly, market_regular_monthly
--     from public.platform_settings where id = 1;
--
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid in ('public.marketplace_vendors'::regclass, 'public.market_plan_payments'::regclass)
--      and conname in ('marketplace_vendors_plan_check', 'market_plan_payments_tier_check');
--
--   select prosrc like '%promax%' as knows_promax from pg_proc where proname = 'market_listings_video_cap';
--
-- Behaviour, against the shop the probe picks (restore its own plan afterwards —
-- these updates only survive the rollback of the final raise):
--
--   do $$
--   declare v uuid; probe text := '';
--   begin
--     select id into v from public.marketplace_vendors where status = 'approved' order by created_at limit 1;
--
--     -- a Promax shop is answered as Promax, and two videos on its listing pass
--     update public.marketplace_vendors set plan = 'promax', plan_expires_at = now() + interval '1 day' where id = v;
--     probe := probe || 'plan=' || public.market_vendor_plan(v) || '(want promax); ';
--     begin
--       insert into public.marketplace_listings (vendor_id, title, video_url, images)
--       values (v, 'probe promax two clips', 'https://example.invalid/a.mp4',
--               '["https://example.invalid/b.mp4"]'::jsonb);
--       probe := probe || 'two-clips=ok; ';
--     exception when others then probe := probe || 'two-clips=REFUSED(' || sqlerrm || '); '; end;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, images)
--       values (v, 'probe promax three clips',
--               '["https://example.invalid/a.mp4","https://example.invalid/b.mp4","https://example.invalid/c.mp4"]'::jsonb);
--       probe := probe || 'three-clips=ALLOWED(BAD); ';
--     exception when check_violation then probe := probe || 'three-clips=refused(ok); '; end;
--
--     -- the rotation answers while the plan holds, and goes quiet when it lapses
--     probe := probe || 'spots=' || (select count(*) from public.market_promax_spots('probe-visitor', 3)) || '; ';
--     update public.marketplace_vendors set plan_expires_at = now() - interval '1 hour' where id = v;
--     probe := probe || 'lapsed=' || public.market_vendor_plan(v) || '(want free)'
--           || ' spots-after-lapse=' || (select count(*) from public.market_promax_spots('probe-visitor', 3)) || '(want 0); ';
--
--     -- an expired Promax shop keeps its word for the plan page's Expired badge
--     probe := probe || 'held-word=' || (select plan from public.marketplace_vendors where id = v) || '(want promax); ';
--
--     raise exception 'PROBE %', probe;
--   end $$;
--
-- Rollback:
--   drop function if exists public.market_promax_spots(text, int);
--   -- re-apply 054's market_listings_video_cap (two videos for 'pro' only)
--   alter table public.market_plan_payments drop constraint if exists market_plan_payments_tier_check;
--   alter table public.market_plan_payments
--     add constraint market_plan_payments_tier_check check (tier in ('regular', 'pro'));
--   update public.marketplace_vendors set plan = 'pro' where plan = 'promax';
--   alter table public.marketplace_vendors drop constraint if exists marketplace_vendors_plan_check;
--   alter table public.marketplace_vendors
--     add constraint marketplace_vendors_plan_check check (plan in ('free', 'regular', 'pro'));
--   -- re-apply 054's market_vendor_plan (three words)
--   alter table public.platform_settings drop column if exists market_promax_monthly;
