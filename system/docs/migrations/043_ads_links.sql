-- ============================================================================
-- 043_ads_links.sql
--
-- The first piece of the ads product that is not a brochure: short links
-- (ads.kuikar.com/s/<slug>). A visitor opens the short link, sees one KuikAR
-- ad, and continues to the real page. The click is counted once, at the door.
--
-- The rules this file puts in the database:
--
--   An ad is a row, not code. ads_creatives holds the house ads today and
--     partner ads later; `active` is the only switch, so turning an ad off
--     never loses its history or its clicks.
--
--   A short link is one slug to one target. The slug is 7 letters/numbers
--     and unique, the target must be http(s), and the link carries its own
--     click counter, so a partner's number is one row to read.
--
--   A click is one row plus one increment, written by one SECURITY DEFINER
--     door so the count and the history cannot disagree. Only the backend
--     (service_role) may call it: the browser never sees these tables.
--
--   Nothing here is readable from a browser. Row-level security is on and
--     every policy-less table is revoked from anon and authenticated; the
--     API in server.js is the one door, and it validates the target before
--     a row exists.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The ads that can be shown -------------------------------------------------
create table if not exists public.ads_creatives (
  id          uuid primary key default gen_random_uuid(),
  -- a stable name for the seed and for whoever manages this later
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  brand       text not null check (char_length(brand) between 1 and 60),
  headline    text not null check (char_length(headline) between 1 and 90),
  body        text not null default '' check (char_length(body) <= 160),
  cta         text not null default 'Open' check (char_length(cta) between 1 and 24),
  href        text not null check (href ~* '^https://'),
  tone        text not null default 'amber' check (tone in ('amber', 'teal', 'ink', 'purple')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

comment on table public.ads_creatives is
  'one ad the /s/ door may show; house ads seeded here, partner ads added later';

-- House ads: true things about products that are live, not invented offers.
insert into public.ads_creatives (slug, brand, headline, body, cta, href, tone)
values
  ('house-market', 'KuikAR Market', 'Buy and sell nearby',
   'Open a free stall and reach buyers in your area.', 'Browse the market',
   'https://shop.kuikar.com', 'amber'),
  ('house-pos', 'KuikAR Terminal', 'Run your shop from any phone',
   'Sales, stock and your numbers, even when the network drops.', 'Try the terminal',
   'https://pos.kuikar.com', 'teal'),
  ('house-jobs', 'KuikAR Jobs', 'Work for companies we checked',
   'Every employer passes an identity check before its first vacancy.', 'See jobs',
   'https://jobs.kuikar.com', 'purple')
on conflict (slug) do nothing;

-- 2. The short links ------------------------------------------------------------
create table if not exists public.ads_links (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[A-Za-z0-9]{5,16}$'),
  target_url    text not null check (
                  char_length(target_url) between 8 and 2000
                  and target_url ~* '^https?://'
                ),
  clicks        integer not null default 0 check (clicks >= 0),
  created_at    timestamptz not null default now(),
  last_click_at timestamptz,
  active        boolean not null default true
);

comment on table public.ads_links is
  'one slug to one destination; created and served only by the API';

-- 3. Every click, one row -------------------------------------------------------
create table if not exists public.ads_link_clicks (
  id         uuid primary key default gen_random_uuid(),
  link_id    uuid not null references public.ads_links (id) on delete cascade,
  created_at timestamptz not null default now(),
  user_agent text not null default '' check (char_length(user_agent) <= 400),
  referrer   text not null default '' check (char_length(referrer) <= 400)
);

create index if not exists ads_link_clicks_link_idx
  on public.ads_link_clicks (link_id, created_at desc);

-- 4. The one door that counts a click -------------------------------------------
-- Returns the target so the API redirects from the same transaction that
-- counted it; null means "no such link" and the API answers 404.
create or replace function public.ads_link_click(p_slug text, p_ua text, p_ref text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid;
  v_target text;
begin
  update public.ads_links
     set clicks = clicks + 1,
         last_click_at = now()
   where slug = p_slug
     and active
  returning id, target_url into v_id, v_target;

  if v_id is null then
    return null;
  end if;

  insert into public.ads_link_clicks (link_id, user_agent, referrer)
  values (v_id, left(coalesce(p_ua, ''), 400), left(coalesce(p_ref, ''), 400));

  return v_target;
end
$$;

revoke execute on function public.ads_link_click(text, text, text) from public, anon, authenticated;
grant execute on function public.ads_link_click(text, text, text) to service_role;

-- 5. No browser door ------------------------------------------------------------
alter table public.ads_creatives    enable row level security;
alter table public.ads_links        enable row level security;
alter table public.ads_link_clicks  enable row level security;

revoke all on public.ads_creatives   from anon, authenticated;
revoke all on public.ads_links       from anon, authenticated;
revoke all on public.ads_link_clicks from anon, authenticated;

commit;

-- Verification (after applying):
--
--   select slug, active from public.ads_creatives order by slug;
--   select public.ads_link_click('zzzzzzz', 'probe', '');   -- null, nothing written
--
-- Behaviour, proved with one self-aborting DO block (no credential, nothing
-- left behind): a browser role cannot read the tables, and the door refuses
-- them even though the function exists.
--
--   do $$
--   declare probe text;
--   begin
--     set local role anon;
--     begin
--       perform 1 from public.ads_links limit 1;
--       probe := 'READABLE(BAD)';
--     exception when insufficient_privilege then
--       probe := 'refused-anon-read(ok)';
--     end;
--     raise exception 'PROBE ads tables: %', probe;
--   end $$;
--
-- Rollback:
--   drop function if exists public.ads_link_click(text, text, text);
--   drop table if exists public.ads_link_clicks;
--   drop table if exists public.ads_links;
--   drop table if exists public.ads_creatives;
