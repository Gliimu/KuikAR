-- ============================================================================
-- 037_overdue_till_hold.sql
--
-- The bill has always been real money and the rule behind it is real: use the
-- till for a month, settle on the 28th, three grace days, then selling stops.
-- But the stop only happened on the screen. `is_active` is a number the backend
-- hands the browser, the router dims the till pages, and that is the whole
-- enforcement. Anyone holding a tab that was open when the grace days ran out —
-- or anyone who reads the API and posts to Supabase directly with their own
-- sign-in — could keep writing sales indefinitely, and the business keeps
-- accruing a bill the platform has no way to collect.
--
-- This moves the *result* of the bill into the database, where row-level
-- security can act on it:
--
--   organizations.till_locked_at — the instant new sales stop being accepted.
--
-- The rules stay in one place. They are computed in `getBill()` in
-- `system/backend/server.js` and nowhere else; this file only stores the verdict
-- that function reaches and lets the insert policy read it. There is no second
-- copy of "the 28th plus three days" in SQL, so the two cannot drift.
--
-- Storing an instant rather than a flag is what makes the hold bind without a
-- scheduled job: the deadline is written while the bill is still current, so it
-- fires at the right moment even if that business never opens the app again, and
-- the backend pushes it forward the day the bill is settled.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. Where the verdict lives ---------------------------------------------------
-- Nullable, so a business whose bill has never been computed is simply open.
-- The backend writes it with the service role on every `getBill()`.
alter table public.organizations add column if not exists till_locked_at timestamptz;

comment on column public.organizations.till_locked_at is
  'instant from which new sales are refused for this business; written by getBill() through the service role — null means no bill has been computed, which means open';

-- A manager may edit their own business row (org_update_admin), and column-level
-- grants are what narrow that. `enabled_features` was taken away the same way in
-- 036; the hold has to be unreachable from a browser too, otherwise the tenant
-- who is holding the bill unpaid is the one who clears the hold.
revoke update (till_locked_at) on public.organizations from authenticated;

-- 2. The one question the policy asks -----------------------------------------
-- security definer because the answer must not depend on whether the person
-- writing a sale is allowed to read the organizations row — an attendant is not.
-- The `<= now()` test is what makes the stored instant fire on its own.
create or replace function public.till_is_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.current_org_id() is null then true
    else not exists (
      select 1
      from public.organizations o
      where o.id = public.current_org_id()
        and o.till_locked_at is not null
        and o.till_locked_at <= now()
    )
  end
$$;

revoke all on function public.till_is_open() from public, anon;
grant execute on function public.till_is_open() to authenticated, service_role;

-- 3. The hold ------------------------------------------------------------------
-- Exactly the rule 001 wrote, plus the bill. Written as drop/create because
-- `alter policy` cannot add a condition to a WITH CHECK clause. Only INSERT is
-- gated: an unpaid business has nothing new to sell, and its history stays
-- readable and correct. Sales written by the platform itself — a completed
-- Market order landing in the seller's ledger — arrive through the service role,
-- which this policy does not cover.
drop policy if exists sales_insert_org on public.sales;

create policy sales_insert_org on public.sales
  for insert
  to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.till_is_open()
  );

commit;

-- Verification (after applying):
--
--   select column_name, data_type from information_schema.columns
--   where table_schema = 'public' and table_name = 'organizations'
--     and column_name = 'till_locked_at';
--
--   select polname, pg_get_expr(polqual, polrelid) from pg_policy
--   where polrelid = 'public.sales'::regclass;
--
-- Behaviour is proved with role-switched probes that roll themselves back, so no
-- sale is ever left behind and no credential is used:
--
--   -- past the instant: the till write is refused
--   do $$
--   declare o uuid; live uuid; probe text;
--   begin
--     select id into o from public.organizations order by created_at limit 1;
--     select id into live from public.profiles where organization_id = o limit 1;
--     update public.organizations set till_locked_at = now() - interval '1 hour' where id = o;
--     execute 'set local role authenticated';
--     perform set_config('request.jwt.claims', json_build_object('sub', live, 'role', 'authenticated')::text, true);
--     begin
--       insert into public.sales (organization_id, attendant_name, total_amount, items)
--       values (o, 'probe', 100, '[]');
--       probe := 'ALLOWED — the hold is not binding';
--     exception when insufficient_privilege then
--       probe := 'refused 42501 as it should be';
--     end;
--     reset role;
--     update public.organizations set till_locked_at = null where id = o;
--     raise exception 'PROBE locked till: %', probe;
--   end $$;
--
--   The same file with `now() + interval '1 day'`, and with null, must answer
--   ALLOWED. A third probe sets the column as `authenticated` and expects
--   42501, which is the proof a tenant cannot lift their own hold.
--
-- Rollback, one statement (the browser gate goes back to being a screen rule):
--   drop policy if exists sales_insert_org on public.sales;
-- then re-create 001's version without the hold:
--   create policy sales_insert_org on public.sales for insert to authenticated
--     with check (organization_id = public.current_org_id());
-- and optionally
--   alter table public.organizations drop column if exists till_locked_at;
--   drop function if exists public.till_is_open();
