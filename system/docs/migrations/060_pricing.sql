-- ============================================================================
-- 060_pricing.sql
-- A bill a business can read, argue with, and be answered about.
--
-- Until today the till's price was worked out from whatever the console happened
-- to say at the instant somebody opened a page, multiplied by however many staff
-- were in the database at that same instant. That arithmetic has three faults, and
-- only the first is about money:
--
--   1. A price changed on the 27th repriced the 26 days before it. A customer's
--      accrued bill moved under them with no explanation possible, because nothing
--      recorded what the price had been.
--   2. Staff were counted at read time, so a business that deleted its team on the
--      27th paid the 28th for one person — and the Usage page promises the opposite
--      ("stops being charged on the next bill"). The past was editable by anyone
--      with a manager's login.
--   3. Nothing said what a settled bill was made of. `subscriptions` keeps a total
--      and two dates. A dispute about March in June could only be answered with
--      "trust us", which is not an acceptable answer in a product whose entire pitch
--      is that a dated fact cannot be quietly rewritten.
--
-- So this file adds the three things that fix them, and the new price list they
-- price:
--
--   * `kuikar_bill_days` — one row per day the business was actually open, holding
--     the headcount, the switches and the takings as they stood THAT day. Written at
--     the day's first use, never recomputed afterwards.
--   * `kuikar_invoices` — one row per billing window, holding a frozen copy of the
--     rates the window opened with, and becoming the statement when it closes. A
--     trigger refuses to let a closed invoice's numbers change, so "immutable" is a
--     constraint rather than an intention.
--   * `platform_settings` — the new dials: a flat base that includes some staff, a
--     flat price per add-on instead of per member, and a turnover charge with a cap.
--
-- What the new prices are, and why these shapes:
--
--   Base ₦3,000 a month including 3 staff, ₦700 each after. The old ₦1,000-per-
--   member-per-feature meant a 20-staff shop paid ₦60,000 for the same software as a
--   one-person kiosk, which is the number that made people stop reading.
--   Add-ons are flat per business (Management ₦2,500, Forum ₦1,000, Port ₦1,500):
--   a per-member price for a page two people open is not a price, it's a penalty.
--   Turnover ₦10 per ₦1,000 rung through the till — 1% — capped at ₦25,000 a month.
--   The cap is what makes a percentage safe to sell: the worst case is printed on the
--   page, so nobody has to trust a meter. Above ₦2.5m of monthly takings the cap
--   simply is the price, and the model behaves like a flat plan for the businesses big
--   enough to have accountants.
--
--   Charge by takings rather than by checkout deliberately: a fee per sale taxes the
--   act of writing a sale down, which is the one behaviour a recording device must
--   never buy. A cap keeps that from being true at scale.
--
-- `sales.source` exists because a Market order writes a row straight into `sales`
-- (attendant "KuikAR Market") for a shop that already pays up to ₦3,000 a month for
-- its plan. Without the word, a turnover charge bills the same money twice, and the
-- only thing distinguishing the two rows today is a display name.
--
-- The retired columns (`price_per_feature_member`, `price_per_addon_member`,
-- `min_monthly`) stay in the row and nothing reads them: dropping a column would be
-- the one destructive act in a file whose whole subject is not destroying history.
--
-- Both new tables are readable by service_role only — RLS enabled, no policies,
-- grants revoked. A business reaches its own bill through /api/subscription and
-- pay.kuikar.com, never by selecting these rows.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The published price list ---------------------------------------------------
alter table public.platform_settings
  add column if not exists price_base_business      int not null default 3000
    check (price_base_business between 100 and 1000000),
  add column if not exists members_included         int not null default 3
    check (members_included between 1 and 100),
  add column if not exists price_per_extra_member   int not null default 700
    check (price_per_extra_member between 0 and 100000),
  add column if not exists addon_management_monthly int not null default 2500
    check (addon_management_monthly between 0 and 1000000),
  add column if not exists addon_forum_monthly      int not null default 1000
    check (addon_forum_monthly between 0 and 1000000),
  add column if not exists addon_port_monthly       int not null default 1500
    check (addon_port_monthly between 0 and 1000000),
  add column if not exists turnover_rate_pct        int not null default 1
    check (turnover_rate_pct between 0 and 10),
  add column if not exists turnover_cap_monthly     int not null default 25000
    check (turnover_cap_monthly between 0 and 100000000),
  -- what counts as open: a day with a till sale, a signed-in manager, or a bill read
  add column if not exists days_per_window          int not null default 30
    check (days_per_window between 28 and 31);

comment on column public.platform_settings.price_base_business is
  'naira a month for the workspace, including the first members_included staff';
comment on column public.platform_settings.members_included is
  'how many staff the base price already covers';
comment on column public.platform_settings.price_per_extra_member is
  'naira a month for each staff member above members_included';
comment on column public.platform_settings.addon_management_monthly is
  'flat naira a month for Management, whatever the headcount';
comment on column public.platform_settings.addon_forum_monthly is
  'flat naira a month for Forum, whatever the headcount';
comment on column public.platform_settings.addon_port_monthly is
  'flat naira a month for Port, whatever the headcount';
comment on column public.platform_settings.turnover_rate_pct is
  'the percentage of takings rung through the till that a month costs, charged by the day it was taken';
comment on column public.platform_settings.turnover_cap_monthly is
  'the most the turnover charge can add in one window — the printed worst case that makes a percentage safe to sell';
comment on column public.platform_settings.price_per_feature_member is
  'retired by 060: nothing reads it';
comment on column public.platform_settings.price_per_addon_member is
  'retired by 060: nothing reads it';
comment on column public.platform_settings.min_monthly is
  'retired 2026-12-28 at the owner''s word: there is no minimum on a bill';

comment on column public.platform_settings.days_per_window is
  'the length a month is divided by when a part window is prorated — the same number the bill page prints';

-- 2. Where a sale came from ------------------------------------------------------
-- The word is written by the door that makes the row, never asked of a browser.
alter table public.sales
  add column if not exists source text not null default 'till'
    check (source in ('till', 'market'));

comment on column public.sales.source is
  '''market'' rows are written by the board on a shop''s behalf and are already billed by its plan, so a turnover charge must not count them again';

-- A shop's order that reached the till was a market sale, whatever its attendant says.
update public.sales
  set source = 'market'
  where attendant_name = 'KuikAR Market'
    or payment_note like 'Market order %';

-- Plain columns, not `created_at::date`: the timestamp-to-date cast is only STABLE,
-- and Postgres refuses an index expression that is not IMMUTABLE. The day is resolved
-- by till_turnover_for_day() below, which is the one place that knows it.
create index if not exists sales_org_created_idx
  on public.sales (organization_id, created_at desc);

-- Which calendar day a sale belongs to, and what the till rang up on it.
-- Nigeria is UTC+1 year-round, so the day is stated as an offset rather than looked
-- up in a tz database the way `now()` would be. One function holds the rule because a
-- bill and a page that disagree about whether a 23:30 sale counts yesterday or today
-- are two different bills.
create or replace function public.till_turnover_for_day(
  p_organization_id uuid,
  p_day date
) returns table (turnover_naira bigint, sales_count int)
  language sql stable
  set search_path = public
as $fn$
  select coalesce(sum(total_amount), 0)::bigint,
         count(*)::int
    from sales
   where organization_id = p_organization_id
     and source = 'till'
     and (created_at at time zone 'UTC' + interval '1 hour')::date = p_day;
$fn$;

comment on function public.till_turnover_for_day(uuid, date) is
  'what the till rang up on one Nigerian calendar day, excluding sales whose source is not ''till'' — the only definition of a day a bill is allowed to use';

revoke all on function public.till_turnover_for_day(uuid, date) from anon, authenticated;
grant execute on function public.till_turnover_for_day(uuid, date) to service_role;

-- 3. One row per day the business was open ---------------------------------------
-- Facts as they stood that day, written on that day's first use. This is the copy
-- that makes headcount changes and add-on switches stop rewriting the past.
create table if not exists public.kuikar_bill_days (
  id              bigint generated by default as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  day             date not null,
  members         int not null default 0 check (members between 0 and 5000),
  features        text[] not null default '{}',
  turnover_naira  bigint not null default 0 check (turnover_naira >= 0),
  sales_count     int not null default 0 check (sales_count >= 0),
  counted_at      timestamptz not null default now(),
  unique (organization_id, day)
);

comment on table public.kuikar_bill_days is
  'the daily ledger a bill is built from: who was on the team, which switches were on, and what the till rang up — recorded on the day itself so no later edit can change a past window';
comment on column public.kuikar_bill_days.turnover_naira is
  'whole naira rung through the till that day, excluding sales whose source is not ''till''';
comment on column public.kuikar_bill_days.features is
  'the enabled feature list as it stood that day, so a switch turned off on the 20th bills twenty days and not none';

create index if not exists kuikar_bill_days_window_idx
  on public.kuikar_bill_days (organization_id, day desc);

-- 4. The statement ----------------------------------------------------------------
create table if not exists public.kuikar_invoices (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique check (code ~ '^INV-[0-9]{6}-[A-Z0-9][A-Z0-9-]{2,30}$'),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  org_name        text not null check (char_length(org_name) between 1 and 120),
  window_start    date not null,
  due_date        date not null,
  grace_end       date not null,
  -- The frozen price list. A window is priced by the rates it opened with, for the
  -- whole of its length, however the console moves underneath it.
  rates           jsonb not null,
  lines           jsonb not null default '[]',
  days_billed     int not null default 0 check (days_billed between 0 and 31),
  base_naira      bigint not null default 0 check (base_naira >= 0),
  members_naira   bigint not null default 0 check (members_naira >= 0),
  addons_naira    bigint not null default 0 check (addons_naira >= 0),
  turnover_naira  bigint not null default 0 check (turnover_naira >= 0),
  turnover_fee    bigint not null default 0 check (turnover_fee >= 0),
  ads_naira       bigint not null default 0 check (ads_naira >= 0),
  total_naira     bigint not null default 0 check (total_naira >= 0),
  state           text not null default 'open'
                    check (state in ('open', 'final', 'settled', 'waived')),
  opened_at       timestamptz not null default now(),
  finalised_at    timestamptz,
  settled_at      timestamptz,
  reference       text not null default '',
  -- Why money someone owed was not asked for. An enum, never prose: a free-text
  -- reason is where "waived, Adam asked nicely" would end up, and then the ledger
  -- stops being a record and starts being an opinion.
  waived_for      text check (waived_for is null or waived_for in ('launch_gift', 'goodwill', 'correction')),
  unique (organization_id, window_start),
  check (grace_end >= due_date and due_date >= window_start)
);

comment on table public.kuikar_invoices is
  'one billing window per business: the rates it opened with, the lines it closed on, and what became of it. A closed row is the artefact a dispute is settled with.';
comment on column public.kuikar_invoices.rates is
  'the platform settings copied at window open — a console change afterwards must not reprice a window already running';
comment on column public.kuikar_invoices.lines is
  'the statement as printed: [{ label, naira }], built from the columns above so the page and the row cannot disagree';
comment on column public.kuikar_invoices.days_billed is
  'how many days of the window had a kuikar_bill_days row — the bill is for the days the business was open';

create index if not exists kuikar_invoices_org_idx
  on public.kuikar_invoices (organization_id, window_start desc);

-- 5. The number on a closed statement does not move ------------------------------
-- Settling may stamp a date and a reference; waiving may change the state and its
-- reason. Nothing may change what was owed. Written as a trigger rather than left to
-- the backend's good behaviour, because service_role bypasses every policy and this
-- is the one rule that has to hold even against our own code.
create or replace function public.kuikar_invoice_guard() returns trigger
  language plpgsql as $fn$
begin
  if old.state <> 'open' then
    if new.base_naira      is distinct from old.base_naira     or
       new.members_naira   is distinct from old.members_naira  or
       new.addons_naira     is distinct from old.addons_naira    or
       new.turnover_naira   is distinct from old.turnover_naira  or
       new.turnover_fee     is distinct from old.turnover_fee    or
       new.ads_naira        is distinct from old.ads_naira       or
       new.total_naira      is distinct from old.total_naira     or
       new.days_billed      is distinct from old.days_billed     or
       new.lines            is distinct from old.lines           or
       new.rates            is distinct from old.rates           or
       new.window_start     is distinct from old.window_start    or
       new.due_date         is distinct from old.due_date        or
       new.grace_end        is distinct from old.grace_end       or
       new.organization_id  is distinct from old.organization_id or
       new.code             is distinct from old.code then
      raise exception 'invoice % is %, and its numbers are closed', old.code, old.state
        using errcode = '42000';
    end if;
    -- open -> final -> settled | waived, and never backwards
    if new.state = 'open' or
       (new.state = 'final' and old.state in ('settled', 'waived')) then
      raise exception 'invoice % cannot go back to %', old.code, new.state
        using errcode = '42000';
    end if;
    if new.state <> old.state and new.finalised_at is null then
      new.finalised_at := coalesce(old.finalised_at, now());
    end if;
    if new.state = 'settled' and new.settled_at is null then
      new.settled_at := now();
    end if;
  end if;
  return new;
end;
$fn$;

drop trigger if exists kuikar_invoice_guard on public.kuikar_invoices;
create trigger kuikar_invoice_guard
  before update on public.kuikar_invoices
  for each row execute function public.kuikar_invoice_guard();

-- 6. Nobody selects a bill --------------------------------------------------------
alter table public.kuikar_bill_days enable row level security;
alter table public.kuikar_invoices enable row level security;

revoke all on table public.kuikar_bill_days from anon, authenticated;
revoke all on table public.kuikar_invoices from anon, authenticated;
grant all on table public.kuikar_bill_days to service_role;
grant all on table public.kuikar_invoices to service_role;

-- 7. The rule, stated where it can be found ---------------------------------------
comment on function public.kuikar_invoice_guard() is
  'the rule that makes a closed invoice an artefact: its money cannot change, and its state cannot go backwards';

commit;

-- Verification:
--   select column_name, column_default from information_schema.columns
--     where table_name = 'platform_settings' order by 1;
--   select source, count(*) from public.sales group by 1 order by 2 desc;
--   select relname, relrowsecurity from pg_class
--     where relname in ('kuikar_bill_days', 'kuikar_invoices');
--   select tgname from pg_trigger where tgrelid = 'public.kuikar_invoices'::regclass
--     and not tgisinternal;
--   -- the guard actually refuses a rewrite:
--   --   insert into public.kuikar_invoices
--   --     (code, organization_id, org_name, window_start, due_date, grace_end,
--   --      rates, state)
--   --   values ('INV-202601-PROBE9', '<an org id>', 'probe', '2026-01-01',
--   --           '2026-01-28', '2026-01-31', '{}'::jsonb, 'settled');
--   --   update public.kuikar_invoices set total_naira = 1 where code = 'INV-202601-PROBE9';
--   --   => "invoice INV-202601-PROBE9 is settled, and its numbers are closed"
