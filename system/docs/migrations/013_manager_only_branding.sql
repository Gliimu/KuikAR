-- 013_manager_only_branding.sql
-- Brand style belongs to the business owner. Staff admins keep every other
-- right (inventory, team, add-ons) but must not restyle the app the manager
-- owns. The frontend hides the form; this makes it hold in the database too.
--
-- Run in the Supabase SQL Editor. Safe to re-run.

-- 1. Guard the branding columns on organizations -----------------------------
create or replace function public.guard_org_branding()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_platform_admin boolean;
  columns text[] := array[
    'name', 'app_name', 'logo_url', 'primary_color', 'button_color',
    'layout', 'receipt_design', 'address', 'phone'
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

-- 2. Check -------------------------------------------------------------------
-- A staff admin editing only add-ons must still succeed, and editing a brand
-- colour must fail:
--
--   update public.organizations
--     set primary_color = '#123456'
--     where id = public.current_org_id();      -- expect: only the manager can...
