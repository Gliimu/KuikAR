-- 020_role_gating.sql
-- The sidebar already hid Analytics, Inventory, Management and Usage from a POS
-- attendant, but hiding is not blocking: their signed-in key could still read and
-- write those tables through the API. This moves each rule into row-level security
-- so what a role is not shown is also what that role cannot reach.
--
-- It also makes Management the manager's alone. An admin runs the floor and the
-- stock, but the roster, the roles, the departments and the item categories belong
-- to the business owner.
--
-- Run in the Supabase SQL Editor. Safe to re-run.

-- 1. The catalogue: read by the till, changed by the back office --------------
-- items SELECT stays open to every member of the business — the POS cannot sell a
-- list it cannot read. Prices and stock move only for a manager or an admin.

drop policy if exists items_insert_org on public.items;
create policy items_insert_manage on public.items
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.current_user_role() in ('manager', 'admin')
  );

drop policy if exists items_update_org on public.items;
create policy items_update_manage on public.items
  for update to authenticated
  using (
    organization_id = public.current_org_id()
    and public.current_user_role() in ('manager', 'admin')
  )
  with check (
    organization_id = public.current_org_id()
    and public.current_user_role() in ('manager', 'admin')
  );

drop policy if exists items_delete_org on public.items;
create policy items_delete_manage on public.items
  for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.current_user_role() in ('manager', 'admin')
  );

-- 2. Sales: the till writes one, the back office reads the ledger -------------
-- An attendant records the sale they just made; reading every sale in the business
-- is the Analytics page, which is not theirs.

drop policy if exists sales_select_org on public.sales;
create policy sales_select_manage on public.sales
  for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.current_user_role() in ('manager', 'admin')
  );

-- 3. Management: the manager only --------------------------------------------
-- org_options holds the named roles, the departments and the item categories. All
-- three are added from the Management page, so all three answer to the manager.
-- Reading them stays open: the POS filters its list by category.

drop policy if exists org_options_insert_managers on public.org_options;
create policy org_options_insert_owner on public.org_options
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.current_user_role() = 'manager'
  );

drop policy if exists org_options_delete_managers on public.org_options;
create policy org_options_delete_owner on public.org_options
  for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.current_user_role() = 'manager'
  );

-- Somebody else's job title, department or role is edited on the same page. People
-- keep editing their own profile, which is how the avatar upload works.

drop policy if exists profiles_update_org on public.profiles;
create policy profiles_update_self_or_owner on public.profiles
  for update to authenticated
  using (
    organization_id = public.current_org_id()
    and (id = auth.uid() or public.current_user_role() = 'manager')
  )
  with check (organization_id = public.current_org_id());

-- 4. Check -------------------------------------------------------------------
-- The rules are in place and nothing changed for a manager:
--
--   select tablename, policyname, cmd from pg_policies
--     where schemaname = 'public' and tablename in ('items', 'sales', 'org_options', 'profiles')
--     order by tablename, cmd;
--
-- Then sign in as a POS attendant and confirm the app still sells, while these
-- three fail with a 42501 / "row-level security" error:
--
--   insert into public.items (organization_id, name, price) values (public.current_org_id(), 'gate test', 100);
--   select id from public.sales limit 1;
--   insert into public.org_options (organization_id, kind, name) values (public.current_org_id(), 'category', 'gate test');
--
-- As an admin the first must succeed and the third must fail.
