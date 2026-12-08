-- ============================================================================
-- 002_org_defaults_removed.sql
-- Removes the temporary KuikAR default from organization_id.
--
-- RUN ONLY AFTER the org-aware frontend and backend are deployed: from then
-- on every insert sends organization_id explicitly.
--
-- profiles keeps a NULLABLE organization_id: the auth.users trigger (not
-- managed by this repo) inserts the profile row before the backend can
-- attach the org, and RLS hides rows with a NULL org until the backend
-- upsert fills it in (which happens in the same request).
-- ============================================================================

begin;

alter table public.items         alter column organization_id drop default;
alter table public.sales         alter column organization_id drop default;
alter table public.messages      alter column organization_id drop default;
alter table public.subscriptions alter column organization_id drop default;

alter table public.profiles      alter column organization_id drop default;
alter table public.profiles      alter column organization_id drop not null;

commit;

-- Verification:
--   select table_name, is_nullable, column_default
--   from information_schema.columns
--   where table_schema = 'public' and column_name = 'organization_id'
--   order by 1;
--
-- Expected: items/sales/messages/subscriptions NOT NULL with no default;
-- profiles YES (nullable) with no default.