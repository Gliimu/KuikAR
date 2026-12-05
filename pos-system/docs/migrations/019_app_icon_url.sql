-- 019_app_icon_url.sql
-- Chrome and Edge take the icon and the name for an installed app from the web
-- manifest, which until now was one static KuikAR file shared by every business.
-- The manifest is now built per business, but an arbitrary company logo is often a
-- wide banner: a launcher crops it to a circle or squircle and the wordmark is cut
-- off. So when a manager uploads a logo, the app also builds a clean square version
-- and stores its address here. Nothing is backfilled — a business without one keeps
-- the KuikAR icon, exactly as before.
--
-- Run in the Supabase SQL Editor. Safe to re-run.

-- 1. The column --------------------------------------------------------------
alter table public.organizations
  add column if not exists app_icon_url text;

comment on column public.organizations.app_icon_url is
  'Public URL of the 512x512 square built from the logo, used as the installed app icon. Empty means: use the KuikAR icon.';

grant update (app_icon_url) on public.organizations to authenticated;

-- 2. Teach the branding guard about it ---------------------------------------
-- 013 made the brand columns manager-only by comparing a fixed list of them.
-- A new brand column that is not in that list is a hole in that rule, so the
-- function is recreated with it. Grants are restated afterwards because
-- CREATE OR REPLACE leaves the function with default privileges, and the trigger
-- is re-declared so this file also works on a database that has never had 013.
create or replace function public.guard_org_branding()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_platform_admin boolean;
  columns text[] := array[
    'name', 'app_name', 'receipt_name', 'logo_url', 'app_icon_url', 'primary_color',
    'button_color', 'layout', 'receipt_design', 'address', 'phone'
  ];
  changed text;
begin
  -- Only a staff admin is restricted. Managers, the platform owner and the
  -- backend (service role, no profile) pass through.
  if coalesce(public.current_user_role(), '') <> 'admin' then
    return new;
  end if;

  select exists (
    select 1 from public.platform_admins pa where pa.user_id = auth.uid()
  ) into is_platform_admin;
  if coalesce(is_platform_admin, false) then
    return new;
  end if;

  select col into changed
  from unnest(columns) as col
  where (to_jsonb(new) ->> col) is distinct from (to_jsonb(old) ->> col);

  if changed is not null then
    raise exception 'Only the business manager can change brand settings'
      using errcode = '42501';
  end if;

  return new;
end
$$;

revoke execute on function public.guard_org_branding() from public, anon;
grant execute on function public.guard_org_branding() to authenticated;

drop trigger if exists org_branding_guard on public.organizations;
create trigger org_branding_guard
  before update on public.organizations
  for each row
  execute function public.guard_org_branding();

-- 3. Check -------------------------------------------------------------------
-- The column exists and no business has an icon yet:
--
--   select slug, name, app_name, logo_url, app_icon_url from public.organizations order by created_at;
