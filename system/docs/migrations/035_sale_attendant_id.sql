-- ============================================================================
-- 035_sale_attendant_id.sql
--
-- Every sale remembers the *name* of whoever ringed it up, and a name is not an
-- identity. Two things break because of that:
--
--   * Analytics groups the ledger by `attendant_name`, so a second "Ibrahim
--     Musa" — or anyone who edits their display name — merges two people's takings
--     into one figure, or splits one person's across two.
--   * The name is whatever the browser typed. Nothing ties a sale to the account
--     that was actually signed in, so the numbers cannot be relied on when a
--     business starts paying people by what they sold.
--
-- This file gives a sale a real foreign key to the person who made it. The
-- column is filled by the database from the sign-in itself, so the app cannot
-- forget to set it and a member cannot claim someone else's sales.
--
-- `attendant_name` stays exactly as it is and keeps being written: it is what a
-- printed receipt shows, and it is what a sale made by the Market (which has no
-- attendant at a till) still needs to be labelled.
--
-- Run in the Supabase SQL Editor. Safe to re-run.
-- ============================================================================

begin;

-- 1. The column --------------------------------------------------------------
alter table public.sales add column if not exists attendant_id uuid;
comment on column public.sales.attendant_id is
  'auth.users id of whoever was signed in when the sale was recorded; null for a sale written by the platform itself';

create index if not exists sales_org_attendant_idx on public.sales (organization_id, attendant_id);

-- 2. Stamp it from the session, never from the caller ------------------------
-- A column default would work for the app's own inserts, but the backend writes
-- sales too (a completed Market order lands in the seller's ledger) and that
-- goes through the service role, which has no sign-in. A trigger covers both:
-- whoever is authenticated owns the row, and an authenticated caller who tries
-- to name somebody else is quietly overwritten with their own id.

create or replace function public.stamp_sale_attendant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.attendant_id := auth.uid();
  end if;
  return new;
end
$$;

revoke execute on function public.stamp_sale_attendant() from public, anon;
grant execute on function public.stamp_sale_attendant() to authenticated;

drop trigger if exists sale_attendant_stamp on public.sales;
create trigger sale_attendant_stamp
  before insert on public.sales
  for each row
  execute function public.stamp_sale_attendant();

-- 3. Name history, where the name is unambiguous -----------------------------
-- Sales made before this file only carry a display name. Match it to a profile
-- inside the same business — but only where exactly one person has that name.
-- Guessing between two "Ibrahim Musa"s would put money on the wrong payslip, so
-- those rows stay null and the app falls back to the name for them.

update public.sales s
set attendant_id = p.id
from public.profiles p
where s.attendant_id is null
  and p.organization_id = s.organization_id
  and p.full_name = s.attendant_name
  and (
    select count(*) from public.profiles q
    where q.organization_id = s.organization_id
      and q.full_name = s.attendant_name
  ) = 1;

commit;

-- Verification (publishable key, after applying):
--   GET /rest/v1/sales?select=id,attendant_name,attendant_id&limit=3
-- Expect a 200 whose rows carry an `attendant_id` key (value may be null on old,
-- ambiguous or Market rows). A 42703 means the column is not there yet.
--
-- Then make one sale from the POS as an attendant and read it back: its
-- `attendant_id` must equal the `id` of that person's row in `profiles`, no
-- matter what they typed as a display name.
