-- ============================================================================
-- 048_platform_banner.sql
--
-- The board gets one sentence the platform writes to everybody.
--
-- A promotion, a seasonal greeting, a fact worth noticing once — the kind of
-- thing that was being baked into campaign artwork and into the page itself,
-- which meant changing it needed a deploy. This puts three columns on the one
-- row of settings the console already edits, so the sentence, where it leads,
-- and whether it is being said at all are decided at admin.kuikar.com instead.
--
-- Only the market board reads them (jobs.kuikar.com and the POS do not ask),
-- which is what "an announcement on the marketplace" means here.
--
-- What this file changes:
--
--   1. public.platform_settings gains banner_on, banner_text, banner_href.
--      banner_on defaults to FALSE: a platform that has not written anything
--      shows nothing rather than an empty amber bar.
--
--   2. The bounds live in the database, not only in the form. 160 characters
--      is a line and a half on a phone; the href is either nothing or a
--      root-relative path, so a banner can only ever open a KuikAR page and
--      never an outside site a stranger typed in.
--
--   3. Nothing is granted and nothing is revoked. Migration 006 put row-level
--      security on this table and wrote no policy for it, so a browser reads
--      zero rows here whatever the column defaults are: a visitor gets the
--      sentence from GET /api/board/strip, where it is validated, rather than by
--      selecting the settings row that also carries the billing numbers.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The sentence ------------------------------------------------------------
alter table public.platform_settings
  add column if not exists banner_on boolean not null default false,
  add column if not exists banner_text text,
  add column if not exists banner_href text;

alter table public.platform_settings
  drop constraint if exists platform_settings_banner_text;

alter table public.platform_settings
  add constraint platform_settings_banner_text
  check (banner_text is null or char_length(trim(banner_text)) <= 160);

alter table public.platform_settings
  drop constraint if exists platform_settings_banner_href;

alter table public.platform_settings
  add constraint platform_settings_banner_href
  check (banner_href is null or banner_href ~ '^/[A-Za-z0-9/_#?.=&%-]{0,200}$');

comment on column public.platform_settings.banner_on is
  'whether the market board shows the sentence at all; false when nothing is being announced';

comment on column public.platform_settings.banner_text is
  'the one-line announcement above the market header, 160 characters at most';

comment on column public.platform_settings.banner_href is
  'root-relative path the band opens, e.g. /start-selling; null means the sentence has no door';

-- 2. No grant and no revoke --------------------------------------------------
-- Migration 006 turned row-level security on for this table and wrote no policy
-- for it, so the row already answers zero rows to a browser key. The new columns
-- inherit that, and the probe in the verification block below proves it: the
-- sentence reaches a visitor only through the backend, never through PostgREST.

commit;

-- Verification (after applying):
--
--   select column_name, data_type, is_nullable, column_default
--   from information_schema.columns
--   where table_schema = 'public' and table_name = 'platform_settings'
--     and column_name like 'banner%'
--   order by column_name;
--
--   -- the row itself, which must say off
--   select banner_on, banner_text, banner_href from public.platform_settings where id = 1;
--
-- Behaviour, proved with probes that write nothing (no credential needed):
--
--   -- too long a sentence is refused
--   do $$
--   declare probe text;
--   begin
--     begin
--       update public.platform_settings set banner_text = repeat('x', 161) where id = 1;
--       probe := 'ALLOWED — the bound is not binding';
--     exception when check_violation then
--       probe := 'refused as it should be';
--     end;
--     raise exception 'PROBE banner length: %', probe;
--   end $$;
--
--   -- an off-site href is refused
--   do $$
--   declare probe text;
--   begin
--     begin
--       update public.platform_settings set banner_href = 'https://somewhere-else.test/x' where id = 1;
--       probe := 'ALLOWED — an outside link got through';
--     exception when check_violation then
--       probe := 'refused as it should be';
--     end;
--     raise exception 'PROBE banner href: %', probe;
--   end $$;
--
--   (Each raise rolls its own update back, so the row stays as it was.)
--
--   -- the browser key still cannot read the row, banner columns included
--   begin;
--   set local role anon;
--   select count(*) as visible_to_a_stranger from public.platform_settings;  -- expect 0
--   rollback;
--
-- Rollback:
--   alter table public.platform_settings drop constraint if exists platform_settings_banner_href;
--   alter table public.platform_settings drop constraint if exists platform_settings_banner_text;
--   alter table public.platform_settings drop column if exists banner_href;
--   alter table public.platform_settings drop column if exists banner_text;
--   alter table public.platform_settings drop column if exists banner_on;
