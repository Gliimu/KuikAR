-- ============================================================================
-- 045_ads_host_namespaces.sql
--
-- Each short host is its own namespace. l.kuikar.com/44444, s.kuikar.com/44444
-- and sl.kuikar.com/44444 are three different links, so `host` moves from a
-- display detail into the row itself and the word is unique per host, not
-- globally. The host is stored when the link is made (chosen at random), so
-- resolution is one exact lookup and never derived from the code.
--
-- What changes here:
--
--   ads_links.host           text, one of s./l./sl.kuikar.com, required
--   ads_links unique         (slug) → (host, slug)
--   ads_link_open(p_host, p_slug)
--   ads_link_click(p_host, p_slug, p_ua, p_ref)
--
-- The two doors now match on host AND slug; everything else about them (sweep,
-- 30-day guest delete, 30-day member bin, bin purge, click counting) is 044's
-- behaviour, unchanged. The old one-argument/three-argument versions are
-- dropped so there is exactly one door per action.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The host column -----------------------------------------------------------
alter table public.ads_links add column if not exists host text not null default 's.kuikar.com';
alter table public.ads_links alter column host drop default;

alter table public.ads_links drop constraint if exists ads_links_host_check;
alter table public.ads_links add constraint ads_links_host_check
  check (host in ('s.kuikar.com', 'l.kuikar.com', 'sl.kuikar.com'));

comment on column public.ads_links.host is
  'which short host this link lives on; namespaces are per host';

-- 2. One word per host, not one word overall ----------------------------------
alter table public.ads_links drop constraint if exists ads_links_slug_key;
create unique index if not exists ads_links_host_slug_key
  on public.ads_links (host, slug);

-- 3. Replace the two doors with host-aware versions ---------------------------
drop function if exists public.ads_link_open(text);
drop function if exists public.ads_link_click(text, text, text);

create or replace function public.ads_link_open(p_host text, p_slug text)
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
   where host = p_host
     and slug = p_slug;

  if not found then
    return null;
  end if;

  if r.status = 'blocked' or r.status = 'binned' then
    return null;
  end if;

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

create or replace function public.ads_link_click(p_host text, p_slug text, p_ua text, p_ref text)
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
   where host = p_host
     and slug = p_slug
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

revoke execute on function public.ads_link_open(text, text) from public, anon, authenticated;
revoke execute on function public.ads_link_click(text, text, text, text) from public, anon, authenticated;
grant execute on function public.ads_link_open(text, text) to service_role;
grant execute on function public.ads_link_click(text, text, text, text) to service_role;

commit;

-- Verification (after applying):
--
--   select column_name, data_type from information_schema.columns
--    where table_schema = 'public' and table_name = 'ads_links' and column_name = 'host';
--   select indexname, indexdef from pg_indexes
--    where schemaname = 'public' and tablename = 'ads_links' order by indexname;
--   select public.ads_link_open('s.kuikar.com', 'zzzzz');                     -- null
--   select public.ads_link_click('s.kuikar.com', 'zzzzz', '', '');            -- null
--
-- Behaviour, proved with a self-aborting DO block (nothing left behind):
-- the same word on two hosts is two links, each host resolves its own target,
-- and a click on one host counts only that host's row.
--
--   do $$
--   declare v text;
--   begin
--     insert into public.ads_links (host, slug, target_url) values
--       ('s.kuikar.com', 'probe1', 'https://kuikar.com/s'),
--       ('l.kuikar.com', 'probe1', 'https://kuikar.com/l');
--     if public.ads_link_open('s.kuikar.com', 'probe1') <> 'https://kuikar.com/s' then
--       raise exception 'PROBE s host wrong (BAD)';
--     end if;
--     if public.ads_link_open('l.kuikar.com', 'probe1') <> 'https://kuikar.com/l' then
--       raise exception 'PROBE l host wrong (BAD)';
--     end if;
--     if public.ads_link_open('sl.kuikar.com', 'probe1') is not null then
--       raise exception 'PROBE sl host should be empty (BAD)';
--     end if;
--     perform public.ads_link_click('l.kuikar.com', 'probe1', 'ua', '');
--     if (select clicks from public.ads_links where host = 'l.kuikar.com' and slug = 'probe1') <> 1 then
--       raise exception 'PROBE l click not counted (BAD)';
--     end if;
--     if (select clicks from public.ads_links where host = 's.kuikar.com' and slug = 'probe1') <> 0 then
--       raise exception 'PROBE s click moved (BAD)';
--     end if;
--     raise exception 'PROBE host namespaces ok (rolled back on purpose)';
--   end $$;
--
-- Rollback (before real per-host links exist):
--   drop index if exists public.ads_links_host_slug_key;
--   alter table public.ads_links add constraint ads_links_slug_key unique (slug);
--   alter table public.ads_links drop constraint if exists ads_links_host_check;
--   alter table public.ads_links drop column if exists host;
--   drop function if exists public.ads_link_open(text, text);
--   drop function if exists public.ads_link_click(text, text, text, text);
--   -- then re-create 044's ads_link_open(text) / ads_link_click(text,text,text)
