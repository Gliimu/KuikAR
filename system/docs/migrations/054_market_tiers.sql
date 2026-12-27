-- ============================================================================
-- 054_market_tiers.sql
--
-- The shop plan splits into three: Free, Regular and Pro. What has been sold as
-- "Pro" until now — ten photos on a listing and a video — is what Regular buys;
-- Pro becomes the top tier at ₦1,500 a month and adds a second video, which is
-- the room a shop needs to show a property or a machine from two angles.
--
-- The rename is done here, in one transaction, in this order:
--
--   1. drop the two-word check,  2. move every 'pro' row to 'regular',
--   3. add the three-word check, 4. rewrite the function that answers the plan.
--
-- Rows are moved before the new check lands so no state ever holds a word the
-- next reader will not understand, and the whole thing is one commit so nothing
-- between the steps can be seen by a concurrent write.
--
-- Prices: `market_pro_monthly` keeps its name and keeps meaning "the top plan",
-- which after this file is Pro at ₦1,500. The ₦900 that column held until now
-- moves to a new `market_regular_monthly`, because that is what ₦900 buys today.
-- A console edit made between the two reads costs nothing: both columns carry the
-- same bounds.
--
-- Video is counted, not merely present. A listing keeps one ordered media list, so
-- a clip can sit in `images` as well as in `video_url` — the trigger adds both and
-- compares against the tier. `market_listings_video_cap` used to fire on video_url
-- alone, which is why a clip filed under photos was never counted as one.
--
-- `market_plan_payments.tier` records what each receipt bought. The two rows that
-- exist were both ₦900 grants, which is Regular, so the default is the truth.
--
-- Run with `node tools/db.mjs apply` AFTER the backend that reads three words is
-- live: a backend that only knows 'pro' reads a renamed shop as Free.
-- ============================================================================

begin;

-- 1-3. The word the shop holds -----------------------------------------------

alter table public.marketplace_vendors
  drop constraint if exists marketplace_vendors_plan_check;

update public.marketplace_vendors set plan = 'regular' where plan = 'pro';

alter table public.marketplace_vendors
  add constraint marketplace_vendors_plan_check
  check (plan in ('free', 'regular', 'pro'));

comment on column public.marketplace_vendors.plan is
  'the last plan bought: free, regular or pro; entitlement is that word AND plan_expires_at > now()';

comment on column public.marketplace_vendors.plan_expires_at is
  'end of the prepaid period for whichever plan was bought; null or past means Free';

-- 4. What a shop is on right now ---------------------------------------------
-- The same shape 038 used: expiry is a comparison rather than a stored flag, and
-- the answer is 'free' for a shop that does not exist, so a trigger never has to
-- notice a null.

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

-- 5. The prices --------------------------------------------------------------

alter table public.platform_settings
  add column if not exists market_regular_monthly int not null default 900
  check (market_regular_monthly between 100 and 100000);

comment on column public.platform_settings.market_regular_monthly is
  'naira per month for a Regular market shop: ten photos and one video a listing';

comment on column public.platform_settings.market_pro_monthly is
  'naira per month for a Pro market shop: ten photos, two videos, and the listings its owner marks for advertising';

-- ₦900 is what Regular costs, so the old price moves sideways rather than being
-- rewritten; the top tier then takes the number the product was sold at.
update public.platform_settings
  set market_regular_monthly = market_pro_monthly,
      market_pro_monthly = 1500
  where id = 1;

-- 6. The photos --------------------------------------------------------------
-- Ten on either paid tier: the extra room was never the thing that separates
-- Regular from Pro, and a shop that upgrades for video should not find its photo
-- allowance unchanged in a way that looks like a mistake.

create or replace function public.market_listings_photo_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan  text := public.market_vendor_plan(new.vendor_id);
  v_cap   int  := case when v_plan = 'free' then 3 else 10 end;
  v_count int  := case
                    when jsonb_typeof(new.images) = 'array'
                      then jsonb_array_length(new.images)
                    else 0
                  end;
begin
  if v_count > v_cap then
    raise exception 'A % shop can put up to % pictures and videos on one listing', v_plan, v_cap
      using errcode = 'check_violation',
            hint = 'A paid shop may put up to 10 items on one listing.';
  end if;
  return new;
end
$$;

-- 7. The videos --------------------------------------------------------------
-- Zero, one, two. `#>> '{}'` rather than the text array reader because an element
-- that is not a string must not fail the save for a reason the shop cannot act on;
-- a non-string never matches the extension anyway. `distinct` so a clip filed in
-- both places is one clip.

create or replace function public.market_listings_video_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan  text := public.market_vendor_plan(new.vendor_id);
  v_cap   int  := case v_plan when 'pro' then 2 when 'regular' then 1 else 0 end;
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
            hint = 'A Regular shop carries one video a listing, Pro carries two.';
  end if;
  return new;
end
$$;

-- `images` joins the trigger column list: that is where a second clip lives.
drop trigger if exists market_listings_video_cap on public.marketplace_listings;
create trigger market_listings_video_cap
  before insert or update of video_url, images, vendor_id on public.marketplace_listings
  for each row execute function public.market_listings_video_cap();

-- 8. What each receipt bought ------------------------------------------------

alter table public.market_plan_payments
  add column if not exists tier text not null default 'regular'
  check (tier in ('regular', 'pro'));

comment on column public.market_plan_payments.tier is
  'which paid tier the months bought. Rows predating the three-tier split are all Regular: ₦900 was its price and nothing else was sold.';

commit;

-- Verification (after applying). Each probe ends in a raise so nothing it writes
-- survives; run the whole file with `node tools/db.mjs exec <file>`.
--
--   -- the words, the prices, what the video trigger watches
--   select
--     (select string_agg(plan, ',') from (select distinct plan from public.marketplace_vendors) s) as words,
--     market_regular_monthly, market_pro_monthly
--   from public.platform_settings where id = 1;
--
--   select tgname, pg_get_triggerdef(oid) from pg_trigger
--    where tgrelid = 'public.marketplace_listings'::regclass and tgname = 'market_listings_video_cap';
--
-- Behaviour, one paid shop at a time:
--
--   do $$
--   declare v uuid; probe text := '';
--   begin
--     select id into v from public.marketplace_vendors order by created_at limit 1;
--
--     -- free: one clip refused
--     update public.marketplace_vendors set plan = 'free', plan_expires_at = null where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, video_url)
--       values (v, 'probe free clip', 'https://example.invalid/a.mp4');
--       probe := probe || 'free-clip=ALLOWED(BAD); ';
--     exception when check_violation then probe := probe || 'free-clip=refused(ok); '; end;
--
--     -- regular: one clip, two refused
--     update public.marketplace_vendors set plan = 'regular', plan_expires_at = now() + interval '1 day' where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, video_url)
--       values (v, 'probe regular clip', 'https://example.invalid/a.mp4');
--       probe := probe || 'regular-one=ok; ';
--     exception when others then probe := probe || 'regular-one=REFUSED(' || sqlerrm || '); '; end;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, images)
--       values (v, 'probe regular two', '["https://example.invalid/a.mp4","https://example.invalid/b.mp4"]'::jsonb);
--       probe := probe || 'regular-two=ALLOWED(BAD); ';
--     exception when check_violation then probe := probe || 'regular-two=refused(ok); '; end;
--
--     -- pro: two clips, three refused
--     update public.marketplace_vendors set plan = 'pro', plan_expires_at = now() + interval '1 day' where id = v;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, video_url, images)
--       values (v, 'probe pro two', 'https://example.invalid/a.mp4',
--               '["https://example.invalid/b.mp4"]'::jsonb);
--       probe := probe || 'pro-two=ok; ';
--     exception when others then probe := probe || 'pro-two=REFUSED(' || sqlerrm || '); '; end;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, images)
--       values (v, 'probe pro three',
--               '["https://example.invalid/a.mp4","https://example.invalid/b.mp4","https://example.invalid/c.mp4"]'::jsonb);
--       probe := probe || 'pro-three=ALLOWED(BAD); ';
--     exception when check_violation then probe := probe || 'pro-three=refused(ok); '; end;
--
--     -- an expired Regular shop is Free again, and its word survives for the plan page
--     update public.marketplace_vendors set plan = 'regular', plan_expires_at = now() - interval '1 hour' where id = v;
--     probe := probe || 'lapsed=' || public.market_vendor_plan(v) || '(want free); ';
--
--     raise exception 'PROBE %', probe;
--   end $$;
--
-- The shop the probe picked must be handed back by the rollback of the raise only if it
-- was Free; if it was a paying shop, restore its own plan and expiry afterwards from
-- `market_plan_payments` before running it.
--
-- Rollback:
--   update public.marketplace_vendors set plan = 'pro' where plan = 'regular';
--   alter table public.marketplace_vendors drop constraint if exists marketplace_vendors_plan_check;
--   alter table public.marketplace_vendors
--     add constraint marketplace_vendors_plan_check check (plan in ('free', 'pro'));
--   drop trigger if exists market_listings_video_cap on public.marketplace_listings;
--   drop function if exists public.market_listings_video_cap();
--   drop function if exists public.market_listings_photo_cap();
--   -- re-apply 038 for the two-word function and its trigger
--   alter table public.market_plan_payments drop column if exists tier;
--   update public.platform_settings set market_pro_monthly = market_regular_monthly where id = 1;
--   alter table public.platform_settings drop column if exists market_regular_monthly;
