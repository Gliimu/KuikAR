-- ============================================================================
-- 040_market_video.sql
--
-- The second Pro shop feature: one video on a listing. The bytes live in
-- Cloudflare R2 (the backend signs the upload); the listing row keeps only the
-- public address and how long the clip runs.
--
-- The rule this file puts in the database:
--
--   A listing may carry video_url only while its shop is Pro at the moment of
--     the write. A lapsed shop keeps the videos already on the board — the
--     trigger looks at the row being written, never at rows already saved —
--     but editing such a listing while Free fails until the video is removed,
--     which is the same rule the photo cap (038) already applies.
--
-- Why a trigger rather than the form: the listing row is written by the
-- browser through PostgREST, so the browser could skip the form. The trigger
-- is the copy that binds.
--
-- The number 040 was reserved for the shared-cookie revocation in the handoff
-- notes; video took the next applied slot, so that revocation is renumbered
-- 041. Nothing has been applied at 040 before this file.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. What the listing keeps ---------------------------------------------------
alter table public.marketplace_listings
  add column if not exists video_url text;

alter table public.marketplace_listings
  add column if not exists video_seconds int;

-- Re-runnable: the constraint is dropped and added rather than "add if not
-- exists", which constraints do not support.
alter table public.marketplace_listings
  drop constraint if exists marketplace_listings_video_seconds_check;

alter table public.marketplace_listings
  add constraint marketplace_listings_video_seconds_check
  check (video_seconds is null or video_seconds between 1 and 600);

comment on column public.marketplace_listings.video_url is
  'public R2 address of the listing video; only a Pro shop may have one set (trigger below)';

comment on column public.marketplace_listings.video_seconds is
  'length of the attached video, written by the form and bounded by the same trigger era';

-- 2. The gate -----------------------------------------------------------------
-- security definer for the same reason as 038: the answer must not depend on
-- who is asking, and market_vendor_plan already folds plan + expiry into one
-- word. An update that keeps a video while the shop is Free fails; an update
-- that clears the video always passes.
create or replace function public.market_listings_video_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.video_url is not null
     and public.market_vendor_plan(new.vendor_id) <> 'pro' then
    raise exception 'Video is a Pro shop feature'
      using errcode = 'check_violation',
            hint = 'A Pro shop can attach a video to a listing.';
  end if;
  return new;
end
$$;

drop trigger if exists market_listings_video_cap on public.marketplace_listings;
create trigger market_listings_video_cap
  before insert or update of video_url, vendor_id on public.marketplace_listings
  for each row execute function public.market_listings_video_cap();

commit;

-- Verification (after applying):
--
--   select column_name, data_type from information_schema.columns
--   where table_schema = 'public' and table_name = 'marketplace_listings'
--     and column_name in ('video_url', 'video_seconds');
--
-- Behaviour, proved with one self-aborting DO block (no credential, nothing
-- left behind):
--
--   do $$
--   declare v uuid; probe text;
--   begin
--     select id into v from public.marketplace_vendors order by created_at limit 1;
--     begin
--       insert into public.marketplace_listings (vendor_id, title, video_url)
--       values (v, 'probe video', 'https://example.invalid/v.mp4');
--       probe := 'ALLOWED(BAD)';
--     exception when check_violation then
--       probe := 'refused(ok)';
--     end;
--     raise exception 'PROBE free video: %', probe;
--   end $$;
--
-- Then, with the shop set Pro (plan = 'pro', plan_expires_at in the future)
-- the same insert must pass, and with the expiry in the past it must refuse
-- again. A listing saved with a video while Pro, edited while Free, must
-- refuse until video_url is cleared.
--
-- Rollback:
--   drop trigger if exists market_listings_video_cap on public.marketplace_listings;
--   drop function if exists public.market_listings_video_cap();
--   alter table public.marketplace_listings drop constraint if exists marketplace_listings_video_seconds_check;
--   alter table public.marketplace_listings drop column if exists video_seconds;
--   alter table public.marketplace_listings drop column if exists video_url;
