-- ============================================================================
-- 028_platform_admin_permissions.sql
-- What each platform admin may open in the console.
--
-- "all" is a full admin. The rest map one-to-one onto the console's tabs:
--   companies, team, messages, queries, pricing, market, jobs, identity,
--   pages, admins
-- Every row that exists today keeps full access. The backend still checks the
-- list for every /api/admin request, so hiding a tab is not the only gate.
-- ============================================================================

begin;

alter table public.platform_admins
  add column if not exists permissions text[] not null default '{all}',
  add column if not exists added_by uuid references auth.users(id) on delete set null;

alter table public.platform_admins drop constraint if exists platform_admins_permissions_check;
alter table public.platform_admins add constraint platform_admins_permissions_check
  check (permissions <@ array['all', 'companies', 'team', 'messages', 'queries',
                              'pricing', 'market', 'jobs', 'identity', 'pages', 'admins']::text[]);

commit;

-- Verification:
--   select user_id, permissions, added_by, created_at from public.platform_admins order by created_at;
