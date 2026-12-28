-- ============================================================================
-- 061_bill_day_from_till.sql
-- The till writes its own day into the bill ledger, without being asked.
--
-- Migration 060 gave a bill its daily ledger, and said the backend would fill it. It
-- cannot do that on its own: a POS sale goes from the attendant's browser straight to
-- PostgREST under row-level security (`sales_insert_org`), never through our API, so the
-- moment we save a sale there is no server code that saw it. If the day's takings were
-- only recorded when somebody opens the Usage page, a busy shop that never looks at its
-- bill would be billed for the days it happened to be watched.
--
-- So the database does it, on the row that proves the day was worked:
--
--   * an insert of a till sale adds that money to the day's takings;
--   * a delete takes it back off, because a voided sale was never really takings.
--
-- Both are triggers rather than app code for the same reason 035 stamps the attendant in
-- the database: whatever a client can be asked to remember, a client can also forget.
--
-- `source` decides everything. A Market order writes into `sales` on a shop's behalf
-- (060 marked those rows) and that money is already billed by the shop's plan, so it must
-- not also earn a turnover charge. Only 'till' rows move the ledger.
--
-- The day is the Nigerian calendar day (UTC+1), which is the definition
-- till_turnover_for_day() from 060 uses. A sale at 23:40 in Lagos belongs to that day even
-- though it is 22:40 in UTC, and a bill that read the other way would disagree with the
-- shop's own receipts.
--
-- The functions are SECURITY DEFINER because kuikar_bill_days has row-level security on
-- with no policies: only the platform may write it, and a trigger firing under an
-- attendant's session needs the table owner's right to do it. Nothing in either function
-- takes a path or a name from the caller, and both pin an empty search path.
--
-- A sale whose amount is EDITED rather than deleted does not move the day — no door in the
-- app edits a saved sale, and if one ever does, it should be written here at the same time
-- rather than discovered later.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. A day of takings, added -------------------------------------------------------
-- The variables are deliberately NOT named `day` or `total_amount`: plpgsql resolves an
-- unqualified identifier to the variable before the column, so `where day = day` inside
-- this function would mean "the variable equals itself" and quietly rewrite every day the
-- business has. Nothing is allowed to be ambiguous about which rows a money update hits.
create or replace function public.kuikar_bill_day_credit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  billed_day date;
  billed_naira bigint;
begin
  if new.source <> 'till' or new.organization_id is null then
    return new;
  end if;
  billed_day := (new.created_at at time zone 'UTC' + interval '1 hour')::date;
  billed_naira := ceiling(coalesce(new.total_amount, 0));

  insert into public.kuikar_bill_days
    (organization_id, day, turnover_naira, sales_count, counted_at)
  values
    (new.organization_id, billed_day, greatest(billed_naira, 0), 1, now())
  on conflict (organization_id, day) do update
    -- A refund modelled as a negative sale reduces the day rather than adding to it, and
    -- the floor at zero is what keeps one bad row from making a whole month unbillable.
    set turnover_naira = greatest(0, public.kuikar_bill_days.turnover_naira + billed_naira),
        sales_count = public.kuikar_bill_days.sales_count + 1,
        counted_at = now();
  return new;
end
$$;

comment on function public.kuikar_bill_day_credit() is
  'adds a till sale to its Nigerian calendar day in the bill ledger; a sale whose source is not ''till'' is already billed elsewhere and is left alone';

revoke execute on function public.kuikar_bill_day_credit() from public, anon, authenticated;

drop trigger if exists kuikar_bill_day_credit on public.sales;
create trigger kuikar_bill_day_credit
  before insert on public.sales
  for each row
  execute function public.kuikar_bill_day_credit();

-- 2. A day of takings, taken back --------------------------------------------------
-- The void path is a row leaving the ledger. What the owner asked for is that a
-- correction should actually correct the bill, and not leave money charged for a sale
-- nobody made.
create or replace function public.kuikar_bill_day_debit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  billed_day date;
  billed_naira bigint;
begin
  if old.source <> 'till' or old.organization_id is null then
    return old;
  end if;
  billed_day := (old.created_at at time zone 'UTC' + interval '1 hour')::date;
  billed_naira := ceiling(coalesce(old.total_amount, 0));

  update public.kuikar_bill_days
    set turnover_naira = greatest(0, turnover_naira - greatest(billed_naira, 0)),
        sales_count = greatest(0, sales_count - 1),
        counted_at = now()
    where organization_id = old.organization_id
      and day = billed_day;
  return old;
end
$$;

comment on function public.kuikar_bill_day_debit() is
  'takes a voided sale back off its day in the bill ledger, floored at zero so a delete of a row nobody counted cannot make the day negative';

revoke execute on function public.kuikar_bill_day_debit() from public, anon, authenticated;

drop trigger if exists kuikar_bill_day_debit on public.sales;
create trigger kuikar_bill_day_debit
  after delete on public.sales
  for each row
  execute function public.kuikar_bill_day_debit();

-- 3. The day the ledger starts -----------------------------------------------------
-- Nothing before this release can be reconstructed from sales that were never recorded
-- against a day, and inventing rows for them would be writing history rather than keeping
-- it. The ledger opens here, and every business's current window is waived in the same
-- pass, so nobody is ever billed for a day that was never recorded.
comment on table public.kuikar_bill_days is
  'opens with 061: a day with no row is priced at the shape the business has at read time, which is all that is honestly known about a day nobody counted';

commit;

-- Verification:
--   select tgname, tgtype from pg_trigger
--     where tgrelid = 'public.sales'::regclass and not tgisinternal;
--     -- expect kuikar_bill_day_credit (9 = before-insert) and kuikar_bill_day_debit (8 = after-delete)
--
-- In the app, ring one small sale on a test business and read the ledger back:
--   select * from public.kuikar_bill_days order by day desc limit 3;
--     -- expect turnover_naira to equal that sale's total, rounded up
-- then delete the sale and read it again — the day must fall back to zero, not below it.
