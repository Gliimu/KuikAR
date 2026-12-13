-- ============================================================================
-- 039_tenant_update_columns.sql
--
-- 036, 037 and 038 each protected one sensitive column with
-- `revoke update (<column>) … from authenticated`. That sentence does not do
-- what it looks like when the role also holds table-level UPDATE: the column
-- revoke removes a column grant that was never the one in force, and the
-- table grant still covers every column. A role-switched probe run on
-- 2026-12-13 after 038 landed wrote `plan` from the vendor's own sign-in and
-- did not raise — the proof this file exists.
--
-- So the protection moves to where it binds: table-level UPDATE is revoked,
-- and UPDATE is granted back on exactly the columns a tenant edits in the
-- browser. Everything sensitive — enabled_features, till_locked_at, plan,
-- plan_expires_at, and every column nobody edits from a browser — keeps no
-- column grant, and the backend (service_role) is untouched because it never
-- relied on these grants.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The business row ---------------------------------------------------------
-- The columns settings.js writes today (branding), nothing else. 004 already
-- revoked UPDATE here once; whatever re-issued the grant since, this makes the
-- position explicit. anon keeps no write at all.
revoke update on public.organizations from anon, authenticated;

grant update (
  name,
  app_name,
  primary_color,
  button_color,
  layout,
  receipt_design,
  receipt_name,
  address,
  phone,
  logo_url,
  app_icon_url
) on public.organizations to authenticated;

-- 2. The shop row -------------------------------------------------------------
-- The columns shop-details.js writes (the shop's own card, its logo and the
-- directory opt-out), nothing else.
revoke update on public.marketplace_vendors from anon, authenticated;

grant update (
  shop_name,
  owner_name,
  phone,
  email,
  city,
  state,
  category,
  description,
  logo_url,
  hide_from_directory
) on public.marketplace_vendors to authenticated;

comment on column public.marketplace_vendors.plan is
  'the last plan bought; written only by the backend — table UPDATE is revoked and no column grant includes plan';

commit;

-- Verification (after applying). Each DO block ends in a raise so everything
-- rolls back; run the whole file with `node tools/db.mjs exec <file>`.
--
--   -- as a vendor's own sign-in: plan is refused, the shop card still saves
--   do $$
--   declare v uuid; u uuid; ok text := '';
--   begin
--     select id, user_id into v, u from public.marketplace_vendors order by created_at limit 1;
--     set local role authenticated;
--     perform set_config('request.jwt.claims',
--       json_build_object('sub', u, 'role', 'authenticated')::text, true);
--     begin
--       update public.marketplace_vendors set plan = 'pro' where id = v;
--       ok := ok || 'plan=ALLOWED(BAD); ';
--     exception when insufficient_privilege then ok := ok || 'plan=refused(ok); '; end;
--     begin
--       update public.marketplace_vendors set shop_name = shop_name where id = v;
--       ok := ok || 'shop_name=writable(ok); ';
--     exception when insufficient_privilege then ok := ok || 'shop_name=REFUSED(BAD); '; end;
--     reset role;
--     raise exception 'PROBE %', ok;
--   end $$;
--
--   -- as a manager: features and the till hold are refused, branding saves
--   do $$
--   declare u uuid; o uuid; ok text := '';
--   begin
--     select id, organization_id into u, o from public.profiles
--       where role = 'manager' and organization_id is not null limit 1;
--     set local role authenticated;
--     perform set_config('request.jwt.claims',
--       json_build_object('sub', u, 'role', 'authenticated')::text, true);
--     begin
--       update public.organizations set enabled_features = enabled_features where id = o;
--       ok := ok || 'features=ALLOWED(BAD); ';
--     exception when insufficient_privilege then ok := ok || 'features=refused(ok); '; end;
--     begin
--       update public.organizations set till_locked_at = now() where id = o;
--       ok := ok || 'lock=ALLOWED(BAD); ';
--     exception when insufficient_privilege then ok := ok || 'lock=refused(ok); '; end;
--     begin
--       update public.organizations set name = name where id = o;
--       ok := ok || 'name=writable(ok); ';
--     exception when insufficient_privilege then ok := ok || 'name=REFUSED(BAD); '; end;
--     reset role;
--     raise exception 'PROBE %', ok;
--   end $$;
--
-- Rollback:
--   grant update on public.organizations to authenticated;
--   grant update on public.marketplace_vendors to anon, authenticated;
--   (the column grants may be left in place; the table grant covers them)
