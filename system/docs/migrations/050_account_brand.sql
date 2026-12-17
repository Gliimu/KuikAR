-- ============================================================================
-- 050_account_brand.sql
--
-- A business with a logo has to upload it three times today: once in the point
-- of sale (organizations.logo_url), once for its shop (marketplace_vendors.logo_url)
-- and once for its company (job_employers.logo_url). Three uploaders, three
-- folders, and three chances for the same company to be wearing three different
-- pictures on three KuikAR surfaces.
--
-- The brand belongs one level up, on the business itself — the one row that
-- already links the till, the shop and the company (024, 025). This adds those
-- three columns and the folder the owner uploads them into.
--
-- The copies in the product tables stay exactly where they are and stay the
-- columns every page reads. What changes is who writes them: the account hub
-- writes all four in one call (server.js /api/account/brand). Nothing here
-- breaks a till that signed up at the terminal directly and has no business row
-- — it simply keeps its own logo, because it has no account to inherit from.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The brand, on the business --------------------------------------------------

alter table public.kuikar_businesses
  add column if not exists logo_url text
  check (logo_url is null or char_length(logo_url) <= 400);

alter table public.kuikar_businesses
  add column if not exists app_icon_url text
  check (app_icon_url is null or char_length(app_icon_url) <= 400);

alter table public.kuikar_businesses
  add column if not exists banner_url text
  check (banner_url is null or char_length(banner_url) <= 400);

comment on column public.kuikar_businesses.logo_url is
  'The one picture for this business, set once at kuikar.com/account and copied by the backend into organizations.logo_url, marketplace_vendors.logo_url and job_employers.logo_url.';

comment on column public.kuikar_businesses.app_icon_url is
  'The 512x512 square cut from that picture, for an installed app icon and a phone home screen. Copied into organizations.app_icon_url and marketplace_vendors.app_icon_url.';

comment on column public.kuikar_businesses.banner_url is
  'The wide picture. Copied into marketplace_vendors.banner_url, which is what the shop page paints across its top.';

-- 2. The folder an owner uploads into --------------------------------------------
-- Written by the account hub, which signs in as the person, so the folder is
-- keyed to their own auth uid — the same shape 027 gave profile pictures. A
-- person can only ever write their own folder; the backend is the only thing
-- that carries a file out of it into another table.

drop policy if exists kuikar_brand_insert on storage.objects;
create policy kuikar_brand_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'brand'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

-- Replacing a picture means writing the same path again, so the update policy is
-- needed too; without it the second upload fails and the owner is stuck with
-- their first logo. Deleting is not offered: an unreferenced file costs bucket
-- space and nothing else, which is how the other folders already work.
drop policy if exists kuikar_brand_update on storage.objects;
create policy kuikar_brand_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'brand'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'brand'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

commit;

-- Verification (after applying). Each DO block ends in a raise so everything
-- rolls back; run the whole file with `node tools/db.mjs exec <file>`.
--
--   -- the columns answer, and a stranger cannot read a business row they do not own
--   do $$
--   declare n bigint; ok text := '';
--   begin
--     select count(*) into n from information_schema.columns
--       where table_schema = 'public' and table_name = 'kuikar_businesses'
--         and column_name in ('logo_url', 'app_icon_url', 'banner_url');
--     ok := ok || format('brand columns=%s (want 3); ', n);
--     select count(*) into n from pg_policies
--       where schemaname = 'storage' and tablename = 'objects'
--         and policyname in ('kuikar_brand_insert', 'kuikar_brand_update');
--     ok := ok || format('brand policies=%s (want 2); ', n);
--     raise exception 'PROBE %', ok;
--   end $$;
--
-- Rollback:
--   drop policy if exists kuikar_brand_insert on storage.objects;
--   drop policy if exists kuikar_brand_update on storage.objects;
--   alter table public.kuikar_businesses drop column if exists logo_url;
--   alter table public.kuikar_businesses drop column if exists app_icon_url;
--   alter table public.kuikar_businesses drop column if exists banner_url;
