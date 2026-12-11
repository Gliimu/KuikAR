-- ============================================================================
-- 034_admin_item_categories.sql
--
-- A staff admin runs the shop floor: they add items, reprice them, enlist an
-- item on the Market and publish it. That was written down as a rule and only
-- half-built. `020_role_gating.sql` let an admin insert and delete an *item*,
-- and the market switch lives on the same rows — but the item's **category**
-- lives in `org_options`, and those two policies were left manager-only. So an
-- admin who types a brand-new category into the Inventory form gets a silent
-- failure, while choosing one that already exists works. The page cannot even
-- report it honestly, because row-level security refuses the insert without
-- saying why.
--
-- Categories are not branding and not the team roster. Migration 013 is what
-- reserves the cosmetic and staffing rights for the manager; this file simply
-- brings `org_options` in line with the items it files, so "admin runs the
-- catalogue" means the whole catalogue.
--
-- Run in the Supabase SQL Editor. Safe to re-run.
-- ============================================================================

begin;

-- 1. An admin may file the named options (categories) ------------------------
-- Roles and departments also live in org_options, so this widens all three at
-- once. That is deliberate: an admin already assigns a department to a person
-- from the Team page, and the choices they pick from have to be creatable by
-- somebody who is not the owner. Deleting is the same act as filing — an option
-- nobody can retire is a mistake kept forever.

drop policy if exists org_options_insert_owner on public.org_options;
create policy org_options_insert_owner on public.org_options
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.current_user_role() in ('manager', 'admin')
  );

drop policy if exists org_options_delete_owner on public.org_options;
create policy org_options_delete_owner on public.org_options
  for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.current_user_role() in ('manager', 'admin')
  );

-- Reading stays open to everyone in the business, exactly as it was: the POS
-- filters its list by category, so an attendant has to see them.

commit;

-- Verification (publishable key, after applying):
--   select policyname, cmd, qual from pg_policies
--   where tablename = 'org_options' and policyname like '%owner';
-- Expect both rows to mention 'manager', 'admin'.
--
-- Behaviour to look for in the app, signed in as an admin:
--   Inventory → add an item with a category nobody has typed before → the item
--   saves and the new category appears in the filter on reload. Before this
--   file, the item saved without its category or the insert failed quietly.
