-- ============================================================================
-- 053_market_property.sql
--
-- Two things the board has been asked for from the seller side.
--
-- A department for land and buildings. A plot in Ikorodu and a shortlet flat in
-- Lekki are not sold the way a bag of cement is, and until now a seller had
-- nowhere to put them: "Building materials" is what a buyer looking for blocks
-- reads, and "Something else" is where a real search goes to die.
--
-- One word a buyer has a right to hear before they start negotiating: whether
-- the shop in front of them owns what it is selling, or is dealing for someone
-- who does. It changes what a price means and who can be asked for documents.
--
-- `is_dealer` is a shop's own claim, not a verdict. Nothing about it is checked
-- and no seal is drawn for it, because a tick next to an unverified claim is
-- worse than the plain word: it would read as KuikAR having looked into the
-- matter. The board prints what the seller said and nothing more.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. Property joins the departments -------------------------------------------

-- The departments are rows the console already edits, so this adds one rather
-- than a table. Two numbers are pinned on purpose: the new department sits with
-- the other things a person buys once, and "Something else" stays last whatever
-- number it had been given.
insert into public.marketplace_categories (slug, name, sort_order)
values ('property', 'Property & real estate', 14)
on conflict (slug) do update set name = excluded.name;

update public.marketplace_categories set sort_order = 15 where slug = 'other';

-- 2. A shop can say it deals ---------------------------------------------------

alter table public.marketplace_vendors
  add column if not exists is_dealer boolean not null default false;

comment on column public.marketplace_vendors.is_dealer is
  'The shop''s own claim that it sells on behalf of an owner rather than out of its own stock. Not checked by anyone, and no seal is drawn for it.';

-- 3. The shop may write its own new column -------------------------------------

-- 039 revoked table-level UPDATE on this table and granted back exactly the
-- columns a browser edits, so a column left out here makes the shop's own save
-- fail with 42501 rather than quietly ignoring the box. The plan columns stay
-- out, as 039 and 038 left them: only a payment or the console moves a plan.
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
  is_dealer
) on public.marketplace_vendors to authenticated;

commit;

-- Verification (after applying). Each DO block ends in a raise so everything
-- rolls back; run the whole file with `node tools/db.mjs exec <file>`.
--
--   -- the department exists, active, and last-but-one
--   select slug, name, sort_order, active from public.marketplace_categories
--     where slug in ('property', 'other') order by sort_order;
--
--   -- as a shop's own sign-in: the dealer box is writable, the plan is not
--   do $$
--   declare v uuid; u uuid; ok text := '';
--   begin
--     select id, user_id into v, u from public.marketplace_vendors
--       where user_id is not null order by created_at limit 1;
--     set local role authenticated;
--     perform set_config('request.jwt.claims',
--       json_build_object('sub', u, 'role', 'authenticated')::text, true);
--     begin
--       update public.marketplace_vendors set is_dealer = is_dealer where id = v;
--       ok := ok || 'dealer=writable(ok); ';
--     exception when insufficient_privilege then ok := ok || 'dealer=REFUSED(BAD); '; end;
--     begin
--       update public.marketplace_vendors set plan = 'pro' where id = v;
--       ok := ok || 'plan=ALLOWED(BAD); ';
--     exception when insufficient_privilege then ok := ok || 'plan=refused(ok); '; end;
--     reset role;
--     raise exception 'PROBE %', ok;
--   end $$;
--
-- Rollback:
--   delete from public.marketplace_categories where slug = 'property';
--   update public.marketplace_categories set sort_order = 14 where slug = 'other';
--   alter table public.marketplace_vendors drop column if exists is_dealer;
--   (re-apply 039's grant list to drop the column grant again)
