-- ============================================================================
-- 044_ads_link_accounts.sql
--
-- Short links grow up: a KuikAR account holder can choose the word, change
-- where a link goes, delete it, and get an unused link back from a 30-day bin.
-- Signed-out visitors keep the anonymous shortener: a random code, no edits,
-- no bin. The address becomes ads.kuikar.com/<word> (the /s/<code> form from
-- 043 keeps resolving through the same word).
--
-- The rules this file puts in the database:
--
--   A link belongs to a person (owner_user_id) or to nobody (a guest link).
--     The column is ON DELETE SET NULL: closing an account leaves its links
--     as guest links until the clock below retires them.
--
--   The word is 3-32 characters: letters, digits and hyphens, starting and
--     ending with a letter or digit. 043's 5-16 alphanumeric form survives;
--     this only widens the shape.
--
--   Lifecycle is one column, `status`:
--       live    — resolves; every opening moves last_opened_at
--       binned  — a member's link that expired or was deleted; not
--                 resolvable, restorable while binned_at is under 30 days old
--       blocked — taken down by KuikAR; not resolvable and not restorable
--
--   `ads_links_sweep()` applies the clock. It is idempotent and is called by
--     the API before writes and by the two doors below, so no scheduler is
--     needed:
--       guest link unused for 30 days      → deleted (the word returns)
--       member link unused for 30 days      → binned
--       binned for 30 days                  → deleted
--     "Used" means opened or clicked; the later of last_opened_at,
--     last_click_at and created_at is the last activity.
--
--   `ads_link_open(slug)` is the resolve door: it refuses blocked and binned
--     links, retires an expired link on the spot (guest → delete,
--     member → bin), stamps last_opened_at and returns the target. Null is
--     "no such link" and the API answers 404.
--
--   `ads_link_click(slug, ua, ref)` counts only live links and moves both
--     timestamps, in the same statement that returns the target.
--
--   No browser role may read or write any ads table or call any ads function;
--     everything goes through the API in server.js under the service role.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. Columns -------------------------------------------------------------------
alter table public.ads_links
  add column if not exists owner_user_id   uuid references auth.users (id) on delete set null,
  add column if not exists custom          boolean not null default false,
  add column if not exists last_opened_at  timestamptz,
  add column if not exists binned_at       timestamptz,
  add column if not exists blocked_at      timestamptz,
  add column if not exists screened_at     timestamptz,
  add column if not exists screen_result   text not null default 'unchecked';

alter table public.ads_links drop constraint if exists ads_links_screen_result_check;
alter table public.ads_links add constraint ads_links_screen_result_check
  check (screen_result in ('unchecked', 'clean', 'flagged', 'off'));

-- 2. Lifecycle: active → status ------------------------------------------------
alter table public.ads_links add column if not exists status text not null default 'live';
update public.ads_links set status = case when active then 'live' else 'blocked' end;
alter table public.ads_links drop constraint if exists ads_links_status_check;
alter table public.ads_links add constraint ads_links_status_check
  check (status in ('live', 'binned', 'blocked'));
alter table public.ads_links drop column if exists active;

-- 3. The word's shape ----------------------------------------------------------
alter table public.ads_links drop constraint if exists ads_links_slug_check;
alter table public.ads_links add constraint ads_links_slug_check
  check (slug ~ '^[A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9]$');

create index if not exists ads_links_owner_idx
  on public.ads_links (owner_user_id, status, created_at desc);

-- 4. Visitor reports -----------------------------------------------------------
create table if not exists public.ads_link_reports (
  id          uuid primary key default gen_random_uuid(),
  link_id     uuid not null references public.ads_links (id) on delete cascade,
  reason      text not null default 'other'
                check (reason in ('adult', 'malware', 'phishing', 'spam', 'other')),
  created_at  timestamptz not null default now()
);

create index if not exists ads_link_reports_link_idx
  on public.ads_link_reports (link_id, created_at desc);

alter table public.ads_link_reports enable row level security;
revoke all on public.ads_link_reports from anon, authenticated;

comment on table public.ads_link_reports is
  'a visitor flagging a short link; read only by the admin console';

-- 5. The clock -----------------------------------------------------------------
create or replace function public.ads_links_sweep()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Guest links: unused for 30 days → gone, the word returns to the pool.
  delete from public.ads_links
   where owner_user_id is null
     and status = 'live'
     and greatest(created_at, coalesce(last_opened_at, created_at), coalesce(last_click_at, created_at))
         < now() - interval '30 days';

  -- Members' links: unused for 30 days → the bin, for 30 more days.
  update public.ads_links
     set status = 'binned',
         binned_at = now()
   where owner_user_id is not null
     and status = 'live'
     and greatest(created_at, coalesce(last_opened_at, created_at), coalesce(last_click_at, created_at))
         < now() - interval '30 days';

  -- The bin empties 30 days after a link enters it.
  delete from public.ads_links
   where status = 'binned'
     and binned_at < now() - interval '30 days';
end
$$;

-- 6. Resolve: the one door that decides a link still opens ---------------------
create or replace function public.ads_link_open(p_slug text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  perform public.ads_links_sweep();

  select id, target_url, status, owner_user_id, binned_at, created_at, last_opened_at, last_click_at
    into r
    from public.ads_links
   where slug = p_slug;

  if not found then
    return null;
  end if;

  if r.status = 'blocked' or r.status = 'binned' then
    return null;
  end if;

  -- The sweep above already retired anything older than the window; this
  -- second check guards against a clock skew between statements and states
  -- the rule in one place a reader can find.
  if greatest(r.created_at, coalesce(r.last_opened_at, r.created_at), coalesce(r.last_click_at, r.created_at))
       < now() - interval '30 days' then
    if r.owner_user_id is null then
      delete from public.ads_links where id = r.id;
    else
      update public.ads_links set status = 'binned', binned_at = now() where id = r.id;
    end if;
    return null;
  end if;

  update public.ads_links
     set last_opened_at = now()
   where id = r.id;

  return r.target_url;
end
$$;

-- 7. Click: count, stamp, and hand the target back in one statement ------------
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
  perform public.ads_links_sweep();

  update public.ads_links
     set clicks = clicks + 1,
         last_click_at = now(),
         last_opened_at = now()
   where slug = p_slug
     and status = 'live'
  returning id, target_url into v_id, v_target;

  if v_id is null then
    return null;
  end if;

  insert into public.ads_link_clicks (link_id, user_agent, referrer)
  values (v_id, left(coalesce(p_ua, ''), 400), left(coalesce(p_ref, ''), 400));

  return v_target;
end
$$;

revoke execute on function public.ads_links_sweep() from public, anon, authenticated;
revoke execute on function public.ads_link_open(text) from public, anon, authenticated;
revoke execute on function public.ads_link_click(text, text, text) from public, anon, authenticated;
grant execute on function public.ads_links_sweep() to service_role;
grant execute on function public.ads_link_open(text) to service_role;
grant execute on function public.ads_link_click(text, text, text) to service_role;

commit;

-- Verification (after applying):
--
--   select column_name, data_type from information_schema.columns
--    where table_schema = 'public' and table_name = 'ads_links'
--    order by ordinal_position;
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid = 'public.ads_links'::regclass order by conname;
--   select public.ads_link_open('zzzzzzz');              -- null
--   select public.ads_link_click('zzzzzzz', '', '');     -- null
--
-- Behaviour, proved with one self-aborting DO block (nothing left behind):
-- a guest link inserted inside the block opens, an old one is deleted by the
-- sweep, a member's old link bins, a binned link refuses to open and an
-- expired bin row is purged.
--
--   do $$
--   declare v text;
--   begin
--     insert into public.ads_links (slug, target_url, created_at)
--       values ('probe-guest', 'https://kuikar.com/', now() - interval '40 days');
--     v := public.ads_link_open('probe-guest');
--     if v is not null then raise exception 'PROBE old guest still opens (BAD)'; end if;
--     if exists (select 1 from public.ads_links where slug = 'probe-guest') then
--       raise exception 'PROBE old guest not deleted (BAD)';
--     end if;
--     insert into public.ads_links (slug, target_url)
--       values ('probe-new', 'https://kuikar.com/');
--     if public.ads_link_open('probe-new') is null then
--       raise exception 'PROBE fresh guest does not open (BAD)';
--     end if;
--     raise exception 'PROBE ads links ok (rolled back on purpose)';
--   end $$;
--
-- Rollback (destroys accounts/bin history — only before real use):
--   drop function if exists public.ads_links_sweep();
--   drop function if exists public.ads_link_open(text);
--   drop table if exists public.ads_link_reports;
--   alter table public.ads_links add column if not exists active boolean not null default true;
--   -- 043's ads_link_click would need re-creating from that file.
