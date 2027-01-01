-- ============================================================================
-- 077_ads_partner_earnings.sql
--
-- Earn stops being a page that explains itself and becomes a page that can say a
-- number. A partner puts one line of KuikAR's markup on a site they already run,
-- KuikAR counts the sponsorship when it is painted, and the share of the naira
-- that view earned becomes money the partner can see, agree and be paid.
--
-- The owner's brief for this file, in their words: "i want it done automatically
-- and with earnings chart in their earnings page so they know how much they made
-- and from what", owed "when the report is agreed", paid "as credit against their
-- kuikar bill and via bank transfer and paystack transfers", with "no floor — pay
-- what is owed".
--
-- The rules this file puts in the database:
--
--   1. A partner is a site, held by a KuikAR account, and it carries nothing until
--      KuikAR approves it. `state` runs pending → approved → paused | refused.
--      Approval is a person's decision, because an ad KuikAR serves from somebody's
--      page vouches for that page: the same reasoning that screens an advertiser's
--      destination before a campaign goes live (051 rule 5).
--
--   2. The counter knows a site by its embed key, never by a name or an account id.
--      `token` is 16 hex characters, unique, and rotatable from the console — a
--      leaked key is replaced, not apologised for. A stranger reading a partner's
--      HTML learns a key that can only ever cause a view to be counted.
--
--   3. A view is earned only when the advertiser is billed, and the share is a
--      percentage of the naira that one view actually moved. This is the whole
--      design in one line: the partner's money is a slice of the advertiser's
--      money, taken from the same increment, so the two can never add up to more
--      than KuikAR has sold. 051's ads_campaign_bill() stays the only place a view
--      is priced — this file reads the campaign row's cost before and after that
--      call, under the lock that call takes, and keeps the difference.
--
--   4. The dedupe is 051's, not a second one. ads_seen already allows one billed
--      view per person per hour per campaign, so the same visitor meeting the same
--      sponsorship on two partner sites within the hour bills the advertiser once
--      and pays one partner — whichever paint moved the naira. A second dedupe
--      table would be a second rule, and two rules drift.
--
--   5. The share percentage lives on the campaign, not on the partner. It is frozen
--      with the campaign in 051 (`partner_share_pct`), because that is the number
--      the advertiser agreed to when they bought the run. Repricing a partner
--      mid-campaign would silently reprice an advertiser.
--
--   6. Daily accrual per partner per campaign (`ads_partner_usage`) is what the
--      earnings page draws its chart from, and what a statement is built out of.
--      It is the partner-side twin of ads_usage (051 rule "the bill must be able to
--      explain itself a month later").
--
--   6a. A share is rounded once, over the whole naira a partner has earned on a
--      campaign — never per view. Rounding each increment is where money leaks:
--      at ₦1,500 per thousand a view moves ₦1 or ₦2, and 70% of ₦1 rounds up to ₦1,
--      so a per-view rounding would pay the partner the advertiser's entire naira
--      and the totals would drift further from the campaign the longer it ran.
--      Instead the ledger keeps the partner's cumulative gross and books the
--      difference between the truncated share before this view and after it, which
--      is 051's own idiom for a campaign's cost (`v_delta := v_cost - r.cost_naira`).
--      The sub-naira remainder stays with KuikAR, so a partner's share can never
--      exceed their percentage of what was actually charged. This truncation is
--      arithmetic, not a payout floor: rule 8 still owes whatever is agreed.
--
--   7. A statement freezes a period, and a figure becomes owed only when the report
--      is agreed. Closing a period copies the per-campaign lines into
--      `ads_partner_statement_items`, so a later edit of a campaign cannot move a
--      number a partner has already been shown. `open` is KuikAR's arithmetic;
--      `agreed` is the point a sum becomes owed, because a count nobody has accepted
--      is a claim, not a debt. `paid` closes it.
--
--   8. There is no floor and no wallet. Whatever is agreed is owed in full — the
--      owner's word — so nothing here holds a balance to be topped up, and no naira
--      is parked in a column waiting to reach a threshold.
--
--   9. Three ways out, recorded on the statement when it is paid: `credit` (the
--      share is applied against the partner's own KuikAR bill, which is the rail
--      that moves no money at all), `bank` (a transfer KuikAR sends by hand and
--      records with its reference) and `paystack` (a transfer the gateway makes).
--      The partner states a preference on their own row; the statement keeps what
--      was actually used, so a change of mind is history rather than an overwrite.
--
--  10. No browser door. Row-level security is on for every table here and all
--      grants are revoked from anon and authenticated; every function is executable
--      by service_role only. A partner reads their own numbers through
--      /api/ads/partner/*, and a stranger's key reaches only the counter.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The site that carries the ad ------------------------------------------------
create table if not exists public.ads_partners (
  id uuid primary key default gen_random_uuid(),

  -- The person who owns the site. A KuikAR account, not a POS staff login: money
  -- has to reach somebody who can sign in everywhere. ON DELETE CASCADE is safe
  -- because usage rows hang off this row, and a closed account's earnings are the
  -- kind of history nobody should inherit.
  user_id uuid not null references auth.users (id) on delete cascade,

  label text not null check (char_length(trim(label)) between 2 and 60),
  -- The address or channel name as the partner wrote it. Kept even after approval
  -- because a site moves, and the sentence "you carry ads on X" must stay readable.
  site text not null check (char_length(trim(site)) between 4 and 200),
  audience text check (audience is null or char_length(audience) <= 1200),

  -- Rule 2: the embed key. Generated by the API, never typed by a person.
  token text not null unique check (token ~ '^[0-9a-f]{16}$'),

  state text not null default 'pending'
    check (state in ('pending', 'approved', 'paused', 'refused')),
  -- What a person said when they approved or refused it. This is a relationship
  -- between two people, and the note is what makes the decision explainable later.
  note text check (note is null or char_length(note) <= 400),

  -- Rule 9: how this person wants to be paid, and what they would be paid into.
  -- These are read back only to their own sign-in, through /api/ads/partner/sites.
  payout_rail text not null default 'bank'
    check (payout_rail in ('credit', 'bank', 'paystack')),
  payout_bank text check (payout_bank is null or char_length(payout_bank) <= 60),
  payout_account text check (payout_account is null or char_length(payout_account) <= 40),
  payout_name text check (payout_name is null or char_length(payout_name) <= 60),

  applied_naira int not null default 0 check (applied_naira >= 0),
  -- charged against their own bill so far (rule 9, the credit rail); getBill() in
  -- server.js is the only arithmetic, this column is only ever the sum it reads.
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,

  -- An approved site is a site with an address on it, and a decision with a date.
  constraint ads_partner_approved_needs_a_site
    check (state <> 'approved' or (char_length(trim(site)) >= 4 and approved_at is not null))
);

comment on table public.ads_partners is
  'a site a person runs and KuikAR has agreed to place sponsorships on, with how that person wants to be paid';
comment on column public.ads_partners.token is
  'the embed key: how the counter knows which site painted the ad, and the only part of this row a stranger ever sees';
comment on column public.ads_partners.applied_naira is
  'credit already applied against this person''s own KuikAR bill; the credit rail never pays out twice because of this column';

create index if not exists ads_partner_user_idx on public.ads_partners (user_id, state);
-- One person may run several sites, but not an aisle of them: the API counts against
-- this number rather than trusting a form.
create index if not exists ads_partner_site_idx on public.ads_partners (site);

-- 2. What was earned, per day, per campaign --------------------------------------
create table if not exists public.ads_partner_usage (
  partner_id uuid not null references public.ads_partners (id) on delete cascade,
  campaign_id uuid not null references public.ads_campaigns (id) on delete cascade,
  day date not null default ((now() at time zone 'utc')::date),

  -- Only views that moved naira are recorded, so "views" here always means "views
  -- you were paid for" rather than "times something was painted".
  views int not null default 0 check (views >= 0),
  clicks int not null default 0 check (clicks >= 0),

  -- gross is what the advertiser was charged for these views; share is the partner's
  -- percentage of exactly that, so the two columns can be checked against each other.
  gross_naira int not null default 0 check (gross_naira >= 0),
  share_naira int not null default 0 check (share_naira <= gross_naira),

  primary key (partner_id, campaign_id, day)
);

create index if not exists ads_partner_usage_day_idx
  on public.ads_partner_usage (partner_id, day desc);

comment on table public.ads_partner_usage is
  'daily counted views and naira per partner per campaign; the earnings chart and every statement are built from this table';

-- 3. A closed period, agreed, then paid ------------------------------------------
create table if not exists public.ads_partner_statements (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.ads_partners (id) on delete cascade,

  starts_on date not null,
  ends_on date not null,
  views int not null default 0 check (views >= 0),
  gross_naira int not null default 0 check (gross_naira >= 0),
  share_naira int not null default 0 check (share_naira >= 0),

  -- open → agreed → paid | void. Rule 7: owed begins at agreed.
  state text not null default 'open'
    check (state in ('open', 'agreed', 'paid', 'void')),

  -- Rule 9: the rail actually used, and whatever identifies the payment.
  rail text check (rail is null or rail in ('credit', 'bank', 'paystack')),
  reference text check (reference is null or char_length(reference) <= 120),

  created_at timestamptz not null default now(),
  agreed_at timestamptz,
  paid_at timestamptz,

  constraint ads_partner_statement_period check (ends_on >= starts_on),
  -- A payment without a rail and a date is not a payment.
  constraint ads_partner_statement_paid_complete
    check (state <> 'paid' or (paid_at is not null and rail is not null))
);

create index if not exists ads_partner_statement_partner_idx
  on public.ads_partner_statements (partner_id, created_at desc);

comment on table public.ads_partner_statements is
  'one closed period of a partner''s earnings: the frozen figures, whether the partner has agreed them, and how they were paid';

-- The numbers a statement was built from are copied, not referenced: a campaign that
-- is edited or binned next month must not be able to move a figure a partner saw.
create table if not exists public.ads_partner_statement_items (
  statement_id uuid not null references public.ads_partner_statements (id) on delete cascade,
  campaign_id uuid references public.ads_campaigns (id) on delete set null,
  -- The campaign's own words, frozen, so a statement still says what ran even after
  -- the campaign row is gone.
  campaign_name text not null,
  views int not null default 0 check (views >= 0),
  gross_naira int not null default 0 check (gross_naira >= 0),
  share_pct int not null default 0 check (share_pct between 0 and 100),
  share_naira int not null default 0 check (share_naira >= 0),
  primary key (statement_id, campaign_id)
);

comment on table public.ads_partner_statement_items is
  'what a statement is made of, per campaign, with the campaign''s name and share frozen at close';

-- One period open at a time per partner: two open statements would mean a partner
-- agreeing one and being paid the other twice.
create unique index if not exists ads_partner_statement_one_open
  on public.ads_partner_statements (partner_id) where state = 'open';

-- 4. The counter -----------------------------------------------------------------
-- One call answers "what should this page show" and, in the same breath, earns the
-- naira if showing it bills the advertiser. It is the partner-side twin of
-- ads_campaign_open() in 051, and it deliberately does not re-price anything.
create or replace function public.ads_partner_slot(p_token text, p_visitor text)
returns table (out_partner uuid, out_campaign uuid, out_brand text, out_headline text, out_body text,
              out_cta text, out_tone text, out_image text, out_target text, out_share_pct int,
              out_billed boolean, out_share_naira int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_partner public.ads_partners%rowtype;
  v_campaign public.ads_campaigns%rowtype;
  v_before int;
  v_after int;
  v_delta int;
  v_pct int := 0;
  v_was int := 0;
  v_now int := 0;
  v_billed boolean := false;
  v_share int := 0;
begin
  -- 051's clock: an ended or out-of-budget campaign stops answering with no scheduler.
  perform public.ads_campaigns_sweep();

  select * into v_partner
    from public.ads_partners
   where token = p_token
     and state = 'approved';

  if not found then
    return;
  end if;

  -- One live sponsor per placement is 051's rule; partner_site is one of those
  -- placements, so "the" campaign here really is one row.
  select * into v_campaign
    from public.ads_campaigns
   where placement = 'partner_site'
     and family = 'sponsor'
     and state = 'live'
   order by created_at
   limit 1;

  if v_campaign.id is null then
    return;
  end if;

  -- Rule 3, and the reason for the lock: take the row's lock before reading its
  -- cost, so the cost read and the cost written belong to the same instant. Without
  -- this, two visitors in the same millisecond can both claim the same naira moved.
  select cost_naira into v_before
    from public.ads_campaigns
   where id = v_campaign.id
     for update;

  -- `b.` is not decoration: this function's own OUT column is named out_billed, and an
  -- unqualified reference to it across the call is ambiguous to plpgsql — which is the
  -- error this function carried the first time it was applied.
  select b.out_billed into v_billed
    from public.ads_campaign_bill(v_campaign.id, p_visitor) as b;

  v_billed := coalesce(v_billed, false);

  select cost_naira into v_after
    from public.ads_campaigns
   where id = v_campaign.id;

  if v_billed then
    v_delta := greatest(coalesce(v_after, v_before) - v_before, 0);
  else
    v_delta := 0;
  end if;

  if v_delta > 0 then
    -- Rule 6a: the share is the difference between the truncated percentage before this
    -- view's naira and after it, measured over every day this partner has earned on this
    -- campaign. Reading the cumulative gross is what makes the arithmetic telescope, so
    -- the rows' shares always add up to trunc(total gross x pct / 100) and the leftover
    -- sub-naira remainder stays with KuikAR instead of rounding up into a payment.
    v_pct := coalesce(v_campaign.partner_share_pct, 0);

    select coalesce(sum(u.gross_naira), 0) into v_was
      from public.ads_partner_usage u
     where u.partner_id = v_partner.id
       and u.campaign_id = v_campaign.id;

    v_now := v_was + v_delta;
    v_share := (floor(v_now::numeric * v_pct / 100) - floor(v_was::numeric * v_pct / 100))::int;

    insert into public.ads_partner_usage
      (partner_id, campaign_id, day, views, gross_naira, share_naira)
    values (v_partner.id, v_campaign.id, (now() at time zone 'utc')::date, 1, v_delta, v_share)
    on conflict (partner_id, campaign_id, day)
      do update set views = public.ads_partner_usage.views + 1,
                    gross_naira = public.ads_partner_usage.gross_naira + excluded.gross_naira,
                    share_naira = public.ads_partner_usage.share_naira + excluded.share_naira;
  end if;

  return query select
    v_partner.id,
    v_campaign.id,
    v_campaign.brand,
    v_campaign.headline,
    v_campaign.body,
    v_campaign.cta,
    v_campaign.tone,
    v_campaign.image_url,
    -- The door is the campaign's own page, which is where a click must go: the
    -- advertiser's destination is screened, an ad's landing page is not a second
    -- promise made to a visitor.
    'https://ads.kuikar.com/c/' || v_campaign.slug,
    coalesce(v_campaign.partner_share_pct, 0),
    coalesce(v_billed, false),
    v_share;
end
$$;

-- A click is reported by the embed. It raises the partner's own count for today and
-- the campaign's click count, and it never moves naira (051 rule 2: a click can be
-- bought by anyone with a script).
create or replace function public.ads_partner_click(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ads_partner_usage u
     set clicks = u.clicks + 1
    from public.ads_partners p
   where p.token = p_token
     and u.partner_id = p.id
     and u.day = (now() at time zone 'utc')::date;

  update public.ads_campaigns c
     set clicks = c.clicks + 1,
         updated_at = now()
   where c.placement = 'partner_site'
     and c.state = 'live';
end
$$;

-- 5. Closing a period ------------------------------------------------------------
-- KuikAR closes it, the partner agrees it, KuikAR pays it. The copy out of
-- ads_partner_usage is what makes the statement a frozen document rather than a
-- query that changes when a campaign is edited.
create or replace function public.ads_partner_statement_close(p_partner uuid, p_until date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_since date;
  v_id uuid;
begin
  if not exists (select 1 from public.ads_partners where id = p_partner) then
    return null;
  end if;

  -- A period starts where the last closed one ended, so a day is never counted in
  -- two statements. Days that were never in a statement are simply still open.
  select max(ends_on) + 1 into v_since
    from public.ads_partner_statements
   where partner_id = p_partner
     and state <> 'void';

  if v_since is null then
    select min(day) into v_since from public.ads_partner_usage where partner_id = p_partner;
  end if;

  if v_since is null or v_since > p_until then
    return null;   -- nothing to say yet
  end if;

  insert into public.ads_partner_statements (partner_id, starts_on, ends_on, views, gross_naira, share_naira)
  select p_partner, v_since, p_until,
         coalesce(sum(u.views), 0), coalesce(sum(u.gross_naira), 0), coalesce(sum(u.share_naira), 0)
    from public.ads_partner_usage u
   where u.partner_id = p_partner
     and u.day between v_since and p_until
  returning id into v_id;

  insert into public.ads_partner_statement_items
    (statement_id, campaign_id, campaign_name, views, gross_naira, share_pct, share_naira)
  select v_id, c.id, c.name,
         coalesce(sum(u.views), 0), coalesce(sum(u.gross_naira), 0),
         coalesce(max(c.partner_share_pct), 0), coalesce(sum(u.share_naira), 0)
    from public.ads_partner_usage u
    join public.ads_campaigns c on c.id = u.campaign_id
   where u.partner_id = p_partner
     and u.day between v_since and p_until
   group by c.id, c.name;

  return v_id;
end
$$;

-- Rule 7 in one statement: this is the moment a figure becomes owed.
create or replace function public.ads_partner_statement_agree(p_statement uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ads_partner_statements
     set state = 'agreed', agreed_at = now()
   where id = p_statement
     and state = 'open';
  return found;
end
$$;

-- Paid, by one of the three rails. The credit rail also raises the partner's own
-- applied total, because that is the number getBill() reads and the only thing that
-- stops the same credit being applied to two months of bills.
create or replace function public.ads_partner_statement_pay(p_statement uuid, p_rail text, p_reference text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share int;
  v_partner uuid;
begin
  if p_rail not in ('credit', 'bank', 'paystack') then
    return false;
  end if;

  select partner_id, share_naira into v_partner, v_share
    from public.ads_partner_statements
   where id = p_statement
     and state = 'agreed'
   for update;

  if not found then
    return false;
  end if;

  update public.ads_partner_statements
     set state = 'paid',
         rail = p_rail,
         reference = left(coalesce(p_reference, ''), 120),
         paid_at = now()
   where id = p_statement;

  if p_rail = 'credit' then
    update public.ads_partners
       set applied_naira = applied_naira + v_share,
           updated_at = now()
     where id = v_partner;
  end if;

  return true;
end
$$;

revoke execute on function public.ads_partner_slot(text, text) from public, anon, authenticated;
revoke execute on function public.ads_partner_click(text) from public, anon, authenticated;
revoke execute on function public.ads_partner_statement_close(uuid, date) from public, anon, authenticated;
revoke execute on function public.ads_partner_statement_agree(uuid) from public, anon, authenticated;
revoke execute on function public.ads_partner_statement_pay(uuid, text, text) from public, anon, authenticated;
grant execute on function public.ads_partner_slot(text, text) to service_role;
grant execute on function public.ads_partner_click(text) to service_role;
grant execute on function public.ads_partner_statement_close(uuid, date) to service_role;
grant execute on function public.ads_partner_statement_agree(uuid) to service_role;
grant execute on function public.ads_partner_statement_pay(uuid, text, text) to service_role;

-- 6. No browser door -------------------------------------------------------------
alter table public.ads_partners              enable row level security;
alter table public.ads_partner_usage         enable row level security;
alter table public.ads_partner_statements    enable row level security;
alter table public.ads_partner_statement_items enable row level security;

revoke all on public.ads_partners              from anon, authenticated;
revoke all on public.ads_partner_usage         from anon, authenticated;
revoke all on public.ads_partner_statements    from anon, authenticated;
revoke all on public.ads_partner_statement_items from anon, authenticated;

commit;

-- Verification (after applying):
--
--   select table_name from information_schema.tables
--    where table_schema = 'public' and table_name like 'ads_partner%' order by table_name;
--      -- ads_partner_statement_items, ads_partner_statements, ads_partner_usage, ads_partners
--
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid = 'public.ads_partners'::regclass order by conname;
--
--   select indexdef from pg_indexes
--    where tablename = 'ads_partner_statements' and indexname = 'ads_partner_statement_one_open';
--
--   -- a stranger's key answers nothing, and answers it without an error
--   select count(*) from public.ads_partner_slot('0000000000000000', 'visitor-0000000000');   -- 0
--   select public.ads_partner_click('0000000000000000');                                      -- nothing, no error
--
-- Behaviour, proved with one self-aborting DO block (nothing left behind). Every rule a
-- partner's figure depends on is answered here rather than trusted: an unapproved site
-- earns nothing, a painted ad earns the campaign's share of exactly the naira the
-- advertiser was charged, a refresh in the same hour earns nothing twice, the days add
-- up to the campaign's own cost, a period closes once and only once, a figure is not
-- owed until it is agreed, and the credit rail cannot be applied twice.
--
--   do $$
--   declare v_org uuid; v_user uuid; v_partner uuid; v_campaign uuid; v_statement uuid;
--           v_rows int; v_share int; v_gross int; v_views int; v_state text; v_ok boolean;
--   begin
--     select id into v_org from public.organizations order by id limit 1;
--     select id into v_user from auth.users order by created_at limit 1;
--
--     insert into public.ads_partners (user_id, label, site, token, state)
--       values (v_user, 'Probe site', 'probe.example', 'aaaaaaaaaaaaaaaa', 'pending')
--       returning id into v_partner;
--
--     -- 1. a pending site is not a surface
--     select count(*) into v_rows from public.ads_partner_slot('aaaaaaaaaaaaaaaa', 'visitor-one');
--     if v_rows <> 0 then raise exception 'PROBE a pending site was served (BAD)'; end if;
--
--     insert into public.ads_campaigns
--       (organization_id, name, slug, target_url, family, placement,
--        rate_per_mille, budget_naira, state, screen_result, partner_share_pct)
--     values (v_org, 'Probe partner', 'probe-partner', 'https://kuikar.com/', 'sponsor', 'partner_site',
--             1000, 30000, 'live', 'clean', 70)
--       returning id into v_campaign;
--
--     update public.ads_partners set state = 'approved', approved_at = now() where id = v_partner;
--
--     -- 2. first paint: served, billed to the advertiser, and 70% of that naira is the partner's
--     select count(*), coalesce(bool_or(out_billed), false), coalesce(sum(out_share_naira), 0)
--       into v_rows, v_ok, v_share
--       from public.ads_partner_slot('aaaaaaaaaaaaaaaa', 'visitor-one');
--     if v_rows <> 1 or not v_ok then raise exception 'PROBE first paint: % rows billed % (BAD)', v_rows, v_ok; end if;
--     if v_share not in (0, 1) then raise exception 'PROBE first view share is % (BAD)', v_share; end if;
--
--     -- 3. the same person, the same hour: still served, earns nothing again (051 rule 3)
--     select count(*), coalesce(bool_or(out_billed), false) into v_rows, v_ok
--       from public.ads_partner_slot('aaaaaaaaaaaaaaaa', 'visitor-one');
--     if v_rows <> 1 or v_ok then raise exception 'PROBE repeat paint earned again (BAD)'; end if;
--
--     -- 4. a second visitor earns, and the partner's day reconciles with the campaign
--     perform * from public.ads_partner_slot('aaaaaaaaaaaaaaaa', 'visitor-two');
--     select views, gross_naira, share_naira into v_views, v_gross, v_share
--       from public.ads_partner_usage where partner_id = v_partner;
--     if v_views <> 2 then raise exception 'PROBE usage views is % (BAD)', v_views; end if;
--     if v_gross <> (select cost_naira from public.ads_campaigns where id = v_campaign) then
--       raise exception 'PROBE gross % does not equal the advertiser''s cost (BAD)', v_gross;
--     end if;
--     if v_share <> floor(v_gross * 70 / 100.0)::int then
--       raise exception 'PROBE share % is more than 70%% of % (BAD)', v_share, v_gross;
--     end if;
--
--     -- 5. a period closes once, freezes its lines, and refuses to close twice
--     v_statement := public.ads_partner_statement_close(v_partner, (now() at time zone 'utc')::date);
--     if v_statement is null then raise exception 'PROBE nothing to close (BAD)'; end if;
--     select count(*) into v_rows from public.ads_partner_statement_items where statement_id = v_statement;
--     if v_rows <> 1 then raise exception 'PROBE statement holds % lines (BAD)', v_rows; end if;
--     if public.ads_partner_statement_close(v_partner, (now() at time zone 'utc')::date) is not null then
--       raise exception 'PROBE one period closed twice (BAD)';
--     end if;
--
--     -- 6. rule 7: nothing is owed, and nothing can be paid, until it is agreed
--     if public.ads_partner_statement_pay(v_statement, 'bank', 'REF-1') then
--       raise exception 'PROBE an open statement was paid without being agreed (BAD)';
--     end if;
--     if not public.ads_partner_statement_agree(v_statement) then
--       raise exception 'PROBE agreement refused (BAD)';
--     end if;
--     if not public.ads_partner_statement_pay(v_statement, 'credit', 'BILL-1') then
--       raise exception 'PROBE an agreed statement could not be paid (BAD)';
--     end if;
--     select state into v_state from public.ads_partner_statements where id = v_statement;
--     if v_state <> 'paid' then raise exception 'PROBE statement says % (BAD)', v_state; end if;
--     select applied_naira into v_gross from public.ads_partners where id = v_partner;
--     if v_gross <= 0 then raise exception 'PROBE the credit rail left applied_naira at % (BAD)', v_gross; end if;
--
--     -- 7. the same credit cannot be applied a second time
--     if public.ads_partner_statement_pay(v_statement, 'credit', 'BILL-2') then
--       raise exception 'PROBE one statement paid twice (BAD)';
--     end if;
--
--     raise exception 'PROBE partner earnings ok (rolled back on purpose)';
--   end $$;
--
--   -- a stranger's key cannot read a partner's numbers
--   begin;
--   set local role anon;
--   select count(*) as visible_to_a_stranger from public.ads_partners;      -- expect a refusal
--   rollback;
--
-- Rollback:
--   drop function if exists public.ads_partner_statement_pay(uuid, text, text);
--   drop function if exists public.ads_partner_statement_agree(uuid);
--   drop function if exists public.ads_partner_statement_close(uuid, date);
--   drop function if exists public.ads_partner_click(text);
--   drop function if exists public.ads_partner_slot(text, text);
--   drop table if exists public.ads_partner_statement_items;
--   drop table if exists public.ads_partner_statements;
--   drop table if exists public.ads_partner_usage;
--   drop table if exists public.ads_partners;
