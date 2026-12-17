-- ============================================================================
-- 049_market_shop_banner.sql
--
-- A shop's page gets the shape every shop on every board has: a wide picture
-- across the top, the mark sitting on its bottom edge, then the words. That
-- picture has nowhere to live yet — `marketplace_vendors` carries `logo_url`
-- only, so the shop page has always had to make do with one row of text.
--
-- `app_icon_url` comes along for the same reason from the other direction.
-- shop.kuikar.com is becoming installable, and a launcher crops an icon to a
-- circle or a squircle. A shop logo is usually a wide banner, so it cannot be
-- used as-is — this is exactly the problem 019 solved for the point of sale,
-- and the answer is the same: keep the square that was cut from the logo
-- beside the logo itself.
--
-- Neither column is backfilled. A shop with no banner shows a plain band with
-- its own initials, and a shop with no square installs under KuikAR Market.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The two columns -----------------------------------------------------------

alter table public.marketplace_vendors
  add column if not exists banner_url text
  check (banner_url is null or char_length(banner_url) <= 400);

alter table public.marketplace_vendors
  add column if not exists app_icon_url text
  check (app_icon_url is null or char_length(app_icon_url) <= 400);

comment on column public.marketplace_vendors.banner_url is
  'Wide picture across the top of the shop page. Public URL in item_images — either under market/<vendor>/ when the shop set it itself, or under brand/<account>/ when it came from the owner''s KuikAR account (050).';

comment on column public.marketplace_vendors.app_icon_url is
  'Public URL of the 512x512 square built from the logo, used as the installed app icon for this shop. Empty means: install as KuikAR Market.';

-- 2. The shop may write its own two new columns --------------------------------
-- 039 revoked table-level UPDATE here and granted back exactly the columns the
-- browser edits, so a new column a shop edits has to be named again or the save
-- silently fails with 42501. The plan columns stay out, as 039 left them.

revoke update on public.marketplace_vendors from anon, authenticated;

grant update (
  shop_name,
  owner_name,
  phone,
  email,
  city,
  state,
  category,
  description,
  logo_url,
  banner_url,
  app_icon_url,
  hide_from_directory
) on public.marketplace_vendors to authenticated;

commit;

-- Verification (after applying). Each DO block ends in a raise so everything
-- rolls back; run the whole file with `node tools/db.mjs exec <file>`.
--
--   -- as a shop's own sign-in: the two new columns are writable, the plan is not
--   do $$
--   declare v uuid; u uuid; ok text := '';
--   begin
--     select id, user_id into v, u from public.marketplace_vendors
--       where user_id is not null order by created_at limit 1;
--     set local role authenticated;
--     perform set_config('request.jwt.claims',
--       json_build_object('sub', u, 'role', 'authenticated')::text, true);
--     begin
--       update public.marketplace_vendors set banner_url = banner_url where id = v;
--       ok := ok || 'banner=writable(ok); ';
--     exception when insufficient_privilege then ok := ok || 'banner=REFUSED(BAD); '; end;
--     begin
--       update public.marketplace_vendors set app_icon_url = app_icon_url where id = v;
--       ok := ok || 'icon=writable(ok); ';
--     exception when insufficient_privilege then ok := ok || 'icon=REFUSED(BAD); '; end;
--     begin
--       update public.marketplace_vendors set plan = 'pro' where id = v;
--       ok := ok || 'plan=ALLOWED(BAD); ';
--     exception when insufficient_privilege then ok := ok || 'plan=refused(ok); '; end;
--     reset role;
--     raise exception 'PROBE %', ok;
--   end $$;
--
-- Rollback:
--   alter table public.marketplace_vendors drop column if exists banner_url;
--   alter table public.marketplace_vendors drop column if exists app_icon_url;
--   (re-apply 039's grant list to drop the two column grants again)
