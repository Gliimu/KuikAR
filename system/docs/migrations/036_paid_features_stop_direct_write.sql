-- ============================================================================
-- 036_paid_features_stop_direct_write.sql
--
-- The add-on switch on the Usage page used to write `enabled_features` straight
-- into the database from the browser. `006_platform_control_and_features.sql`
-- handed that column to every signed-in member of every business, because the
-- person who decides what features they want is not necessarily the manager who
-- owns the row — and the guard added later (013) protects the cosmetic columns,
-- not this one. That makes a paid switch free to flip: an attendant with a
-- laptop can open Management, Forum or Port without paying for them, and the bill
-- KuikAR raises is calculated from the very column they just changed. The only
-- thing standing in the way was a line of JavaScript that hides a button.
--
-- The application now asks the backend instead (POST /api/features), which
-- checks the sign-in, the role and the business before writing anything. That
-- route shipped first and, while this column is still writable directly, it
-- falls back to the old path — so the two releases are in the safe order and
-- this file only closes the door behind them.
--
-- `button_color` and the rest of the branding columns are not touched here: they
-- stay as 006 and 013 set them up, with the manager-only trigger doing the work.
--
-- Run in the Supabase SQL Editor. Safe to re-run.
-- ============================================================================

begin;

revoke update (enabled_features) on public.organizations from authenticated;

-- Belt to the same braces: an organization row can still be updated by a
-- member for the columns they are allowed to change, so make sure the feature
-- list cannot ride along through a trigger-visible path either. Reading is
-- untouched — the app shows which tabs a business has.
comment on column public.organizations.enabled_features is
  'which KuikAR features this business is billed for; written only by the backend service role';

commit;

-- Verification (publishable key, after applying):
--   1. An authenticated write must now be refused. In the SQL Editor, as a
--      non-service role:
--        update public.organizations set enabled_features = array['pos'] where id = 0;
--      must fail with 42501 (insufficient privilege). An anonymous read must
--      still work through the app.
--   2. Usage → add-ons → "Add add-on" as a manager. The card flips to Active and
--      reloads with the change kept. That round trip goes through the backend, so
--      if the route were missing this is where it would show.
--   3. The same toggle as an attendant or a member of another business must be
--      refused (403 from the API, not a silent success).
--
-- If a business ever reports the toggle failing, the recovery is one statement —
--   grant update (enabled_features) on public.organizations to authenticated;
-- which reopens the hole but restores the page while the route is being fixed.
