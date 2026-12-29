-- ============================================================================
-- 063_seal_reference.sql
-- Reading back the reference the seal just wrote.
--
-- 062 puts the proof code on the sale row itself, because a slip is printed once and the
-- link between a receipt and its witness has to outlive the paper. For the till to print
-- that code it must read the row it just inserted — and 020 deliberately closed `sales`
-- reading to managers and admins, on the sound ground that a cashier should not be able to
-- browse the shop's takings.
--
-- That rule still stands. What it accidentally also does is hide a cashier's OWN row from
-- themselves, which is where the reference lives, so an attendant's receipt would print
-- without one. Reading back is the only honest way to attach a code to the exact sale it
-- covers: guessing by "the newest proof I can see" would print a wrong reference the first
-- time a seal failed, and a wrong reference on a receipt is worse than none.
--
-- So this adds one policy, and it is narrower than the one it sits beside: your own sales,
-- nobody else's, and nothing about reading is granted to a role that could not already
-- insert.
-- ============================================================================

begin;

drop policy if exists sales_select_own on public.sales;
create policy sales_select_own on public.sales
  for select to authenticated
  using (attendant_id = auth.uid());

comment on policy sales_select_own on public.sales is
  'a member reads the sales they stood behind — needed so the slip can print its own proof reference (063), and no wider than that';

commit;

-- Verification:
--   select polname, polcmd, pg_get_expr(polqual, polrelid) from pg_policy
--     where polrelid = 'public.sales'::regclass;
--   -- as an attendant, after one sale:
--   --   insert into sales (...) values (...) returning id, proof_code;   => the new row
--   --   select count(*) from sales where attendant_id <> auth.uid();    => 0
--
-- Rollback:
--   drop policy if exists sales_select_own on public.sales;
