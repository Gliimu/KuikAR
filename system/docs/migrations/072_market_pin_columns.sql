-- ============================================================================
-- 072_market_pin_columns.sql
-- The shop may save its own pin.
--
-- 071 gave a shop and a company three new columns (latitude, longitude, pin_note) and the shape that keeps
-- them honest. It deliberately granted nothing, because the grant is a separate decision with a separate
-- history on this table — and because the two boards do not need the same sentence:
--
--   marketplace_vendors  table-level UPDATE was revoked from anon and authenticated by 039, which granted
--                        it back on exactly the columns the shop edits in a browser (053 restated the
--                        list, and 049 added to it). A column missing from that list is not ignored —
--                        the save fails. Measured on 2026-12-30, running an update as the login of
--                        finiks-gadgets-2 inside a transaction that was rolled back:
--                          ERROR: 42501 permission denied for table marketplace_vendors
--                          HINT:  Grant the required privileges to the current role with:
--                                 GRANT UPDATE ON public.marketplace_vendors TO authenticated;
--                        So the hint in that message is exactly what this file does, except narrowed to
--                        three columns rather than the whole table, which is the point of 039.
--   job_employers        needs nothing. Measured the same day, `has_table_privilege(…,'update')` is true
--                        for anon and authenticated and the column list already carries latitude,
--                        longitude and pin_note, because no migration ever revoked the table grant here.
--                        A company login can therefore already save its own pin. That asymmetry is not
--                        this file's business: the write grants on the board tables (including what
--                        `anon` holds) are a decision of their own, recorded as a task after 071 rather
--                        than settled quietly inside a migration about pins.
--
-- Nothing about who may write *which row* changes. `market_vendors_update_own` is `user_id = auth.uid()`,
-- which is the shop's own login, and 070 established that the login a business was created with is the
-- owner of its places. The account hub reaches a shop through that same login rather than by writing the
-- table with the service role, so the row still has exactly one door in the browser and one in the backend.
--
-- The shape stays in the database: `(latitude is null) = (longitude is null)` came from 071, so a save
-- that carries a latitude without a longitude is refused by `market_vendor_pin_shape` rather than
-- half-landing. The check covers every role, including the backend.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- The same list 053 left, with the pin's three columns added to it. Restating the whole list is what
-- makes this idempotent: revoke, then grant exactly what a browser edits, so a column dropped by an
-- earlier migration cannot silently come back.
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
  banner_url,
  app_icon_url,
  hide_from_directory,
  is_dealer,
  latitude,
  longitude,
  pin_note
) on public.marketplace_vendors to authenticated;

comment on column public.marketplace_vendors.latitude is
  'Where the shop is, set by the shop''s own login from the profile (071, granted in 072). Always with longitude; never with an address attached.';

comment on column public.marketplace_vendors.pin_note is
  'The shop''s own words about its position — a landmark, a gate, a junction. 160 characters, and it is what the map label and the directions sheet print (071, granted in 072).';

commit;

-- ============================================================================
-- Verification (read back after applying; the first block writes nothing that survives)
--
-- The privilege, as the shop's own login, inside a transaction that is rolled back at the end:
--
--   begin;
--   set role authenticated;
--   select set_config('request.jwt.claims',
--     '{"sub":"<a vendor''s own user_id>","role":"authenticated","exp":2000000000}', false);
--   update public.marketplace_vendors set latitude = 9.0762, longitude = 7.4760, pin_note = 'probe'
--    where id = '<that vendor''s own id>' returning shop_slug, latitude;      -- expect the row back
--   update public.marketplace_vendors set pin_note = 'probe'
--    where id = '<another vendor''s id>';                                     -- expect 0 rows: the policy
--   update public.marketplace_vendors set latitude = null, longitude = 7.5
--    where id = '<that vendor''s own id>';                                    -- expect 23514: 071's shape
--   rollback;
--
-- and the grant itself, which is what a role-switched probe cannot show about column lists:
--
--   select grantee, string_agg(column_name, ',' order by column_name)
--     from information_schema.role_column_grants
--    where table_name = 'marketplace_vendors' and privilege_type = 'update'
--    group by 1;
--
-- ============================================================================
-- Rollback
--
--   revoke update (latitude, longitude, pin_note) on public.marketplace_vendors from authenticated;
--   -- 071's columns and their check constraint stay; a shop simply cannot save a pin from the browser,
--   -- and the backend (service_role) is untouched by this file either way.
-- ============================================================================
