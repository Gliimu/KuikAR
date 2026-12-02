-- ============================================================================
-- 004_platform_admins.sql
-- Platform admin role + protection of commercial columns on organizations.
-- ============================================================================

begin;

create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;

drop policy if exists platform_admins_select_self on public.platform_admins;
create policy platform_admins_select_self on public.platform_admins
  for select to authenticated
  using (user_id = auth.uid());

-- Tenant managers may edit branding only; plan and status are platform-controlled
-- (the backend writes them with the service role, which is unaffected).
revoke update on public.organizations from authenticated, anon;
grant update (name, app_name, logo_url, primary_color) on public.organizations to authenticated;

commit;

-- Grant yourself platform admin (replace the username, run separately):
--   insert into public.platform_admins (user_id)
--   select id from auth.users where email = 'yourusername@pos.kuikar.com'
--   on conflict do nothing;

-- Verification:
--   select * from public.platform_admins;
--   select grantee, string_agg(column_name, ', ' order by column_name) as updatable_columns
--   from information_schema.column_privileges
--   where table_schema = 'public' and table_name = 'organizations' and privilege_type = 'UPDATE'
--   group by grantee;