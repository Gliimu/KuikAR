-- ============================================================================
-- 051_ads_campaigns.sql
--
-- Advertising becomes a product: a member buys a number of eyes on their ad and
-- pays for the eyes that were actually opened.
--
-- The owner's brief for the ads platform was: "The member can upload what they
-- want to advertise and they leave their budget then it gets published after the
-- domain is checked to be sure that it isn't linking to any malicious platform.
-- They are given a shortened link that links to their ads to show them what the
-- ads would look like. There are different types of ad choices; pop ups and
-- sponsorships. Pop ups are short link ads and sponsorships are the types that
-- appear in partner websites, blogs, creative contents etc and also shorten
-- intercepted ad pages."
--
-- This file puts the money rules of that brief in the database. The two families
-- in the brief are the two values of `family`, and they differ in one thing only:
-- who pays for a view.
--
--   popup   — the advertiser's OWN short link. Its door (the page 043/044 built
--     for links) shows their creative, and every door render is a view they bought.
--   sponsor — somebody else's surface: the market carousel, an intercepted
--     short-link door, or a partner's page. One advertiser holds a placement at a
--     time, which is what "sponsorship" means.
--
-- The rules this file puts in the database:
--
--   1. A campaign is a creative plus a budget, not a wallet. `budget_naira` is the
--      most the campaign may ever cost and `cost_naira` is what it has cost, so
--      the row cannot hold an overspend: the CHECK refuses it, and the door below
--      stops serving when the next view would cross the line. Spend rides the one
--      post-paid bill (getBill in server.js), so there is no balance to top up and
--      nothing to refund.
--
--   2. A view is the billed unit, and a view means the ad was painted. `clicks`
--      are recorded because an advertiser wants to know, but no naira rides a
--      click: a click can be bought by anyone with a script, a painted door can
--      only be caused by a real visitor.
--
--   3. One person, one billed view per hour, per campaign. `ads_seen` holds
--      (campaign, visitor, hour) and the insert is the counter's gate — a refresh
--      is not five views. The visitor is an anonymous id the API supplies, never a
--      name, and the rows are swept after two days because an hour is the longest
--      window the dedupe needs.
--
--   4. The price is frozen when the campaign is published. `rate_per_mille` lives
--      on the row: a launch rate of ₦600 cannot become ₦900 mid-campaign and bill
--      someone for a change they never agreed to. `founding` records, on the row,
--      that this campaign was sold at the launch discount, so the discount a
--      customer was promised survives a console edit.
--
--   5. A live campaign has a clean destination. `state = 'live'` requires
--      screen_result = 'clean' in the database, not only in the API: the screening
--      in server.js (Safe Browsing, private-address, adult-page checks) answers a
--      question, and this CHECK is what makes a campaign un-publishable while that
--      answer is "flagged" or "unchecked".
--
--   6. Nobody is billed for a destination they were refused. Screening costs
--      nothing and a rejected campaign keeps its row so the advertiser can see why
--      (reject_reason) and fix it.
--
--   7. The rates themselves are columns on the one settings row the console
--      already edits (006/012/038/048), so a price change is an edit at
--      admin.kuikar.com and not a deploy. `ads_founding_left` is the count of
--      discounted launch seats; the API claims one with a single conditional
--      UPDATE, which is atomic, so two people cannot take the last seat.
--
--   8. No browser door. Row-level security is enabled on every table here and all
--      grants are revoked from anon and authenticated; the functions are executable
--      by service_role only. Advertiser numbers reach an advertiser through
--      /api/ads/campaigns, and a campaign's creative reaches a board through
--      /api/board/* — never by a visitor selecting these rows.
--
--   9. The picture in rule 2 is the advertiser's own file, in KuikAR's bucket. The
--      browser writes it straight into ads/<their id>/ (the folder the two storage
--      policies at the end of this file open), and the API accepts an image_url only
--      from that folder — an ad KuikAR renders must not depend on somebody else's
--      host staying up, or changing, under a visitor.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The published price list ---------------------------------------------------
-- Whole naira, the same convention as every other money column on this row.
alter table public.platform_settings
  add column if not exists ads_popup_per_mille   int not null default 600
    check (ads_popup_per_mille between 100 and 100000),
  add column if not exists ads_sponsor_per_mille int not null default 1500
    check (ads_sponsor_per_mille between 100 and 100000),
  add column if not exists ads_min_budget        int not null default 1500
    check (ads_min_budget between 100 and 1000000),
  add column if not exists ads_week_minimum      int not null default 3000
    check (ads_week_minimum between 100 and 1000000),
  add column if not exists ads_partner_share     int not null default 70
    check (ads_partner_share between 0 and 100),
  add column if not exists ads_founding_left     int not null default 20
    check (ads_founding_left between 0 and 10000),
  -- charged percentage, so 50 means "half price"; 0 would mean free advertising
  add column if not exists ads_founding_rate_pct int not null default 50
    check (ads_founding_rate_pct between 1 and 100);

comment on column public.platform_settings.ads_popup_per_mille is
  'naira per 1,000 painted ad doors on an advertiser''s own short link';
comment on column public.platform_settings.ads_sponsor_per_mille is
  'naira per 1,000 views of a sponsored placement (carousel, intercepted door, partner page)';
comment on column public.platform_settings.ads_min_budget is
  'the smallest budget a popup campaign may carry — below it the arithmetic of a per-mille price stops being meaningful';
comment on column public.platform_settings.ads_week_minimum is
  'the smallest budget a sponsorship may carry for a week, because a placement is held out of everyone else''s hands while it runs';
comment on column public.platform_settings.ads_partner_share is
  'the percentage of a partner-page view''s cost that belongs to the host carrying it; KuikAR keeps the rest';
comment on column public.platform_settings.ads_founding_left is
  'launch-rate seats still unclaimed; the API takes one with a conditional UPDATE so the seat cannot be double-sold';
comment on column public.platform_settings.ads_founding_rate_pct is
  'what a founding advertiser pays of the published rate, as a percentage';

-- 2. The campaign ----------------------------------------------------------------
create table if not exists public.ads_campaigns (
  id uuid primary key default gen_random_uuid(),

  -- Billed to a business: spend rides that business's one post-paid bill, which is
  -- why this is not null. A personal account with no business cannot run a paid
  -- campaign, so /api/ads/campaigns asks for one and the API proves the caller
  -- owns it before a row is written.
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- The person who made it, from the shared sign-in seal. ON DELETE SET NULL keeps a
  -- closed account's campaign history for the bill that still owes for it.
  owner_user_id uuid references auth.users (id) on delete set null,

  name text not null check (char_length(trim(name)) between 2 and 60),
  -- The advertiser's own door word: ads.kuikar.com/c/<slug>. Same shape 044 gave a
  -- link word, and reserved words are refused by the API, not here.
  slug text not null unique check (slug ~ '^[A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9]$'),
  target_url text not null check (char_length(target_url) between 8 and 2000
                                  and target_url ~* '^https?://'),

  family text not null check (family in ('popup', 'sponsor')),
  -- Only surfaces that exist today are sellable. The band above the market board
  -- belongs to the platform's own announcement (048) and the job board has no band,
  -- so neither is offered — an advertiser is never sold a place that is not there.
  placement text not null check (
    placement in ('own_door', 'intercept_door', 'market_carousel', 'partner_site')
  ),

  -- The creative. Mirrors ads_creatives (043) so the door renders one shape of
  -- object whether the ad is the house's or a member's.
  brand text not null default '' check (char_length(brand) <= 60),
  headline text not null default '' check (char_length(headline) <= 90),
  body text not null default '' check (char_length(body) <= 160),
  cta text not null default 'Open' check (char_length(cta) between 1 and 24),
  tone text not null default 'amber' check (tone in ('amber', 'teal', 'ink', 'purple')),
  image_url text check (image_url is null or char_length(image_url) <= 400),

  -- Money. rate_per_mille is frozen at publish, so nothing here reprices a campaign
  -- that is already running; cost_naira is written only by the counter below, always
  -- recomputed from the views it just raised, so the two cannot fall out of step.
  rate_per_mille int not null default 0 check (rate_per_mille between 0 and 100000),
  budget_naira int not null check (budget_naira between 0 and 100000000),
  cost_naira int not null default 0 check (cost_naira between 0 and budget_naira),
  founding boolean not null default false,
  -- only partner_site placements carry a share; the payout ledger is a later migration
  partner_share_pct int not null default 0 check (partner_share_pct between 0 and 100),

  views int not null default 0 check (views >= 0),
  clicks int not null default 0 check (clicks >= 0),

  -- draft → live → paused | spent | ended; rejected and binned come from the console.
  -- A campaign is spendable only while live, which is the whole reason this is one
  -- column: pausing must never lose the counts already earned.
  state text not null default 'draft'
    check (state in ('draft', 'live', 'paused', 'spent', 'ended', 'rejected', 'binned')),

  -- Screening (044's vocabulary, same four answers). Rule 5 lives here:
  screen_result text not null default 'unchecked'
    check (screen_result in ('unchecked', 'clean', 'flagged', 'off')),
  screened_at timestamptz,
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 240),

  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint ads_campaign_live_needs_clean check (state <> 'live' or screen_result = 'clean')
);

comment on table public.ads_campaigns is
  'one bought run of one creative: what it says, where it shows, what a view costs and what has been spent';
comment on column public.ads_campaigns.cost_naira is
  'what the views so far cost, written only by ads_campaign_bill(); cannot exceed budget_naira';
comment on column public.ads_campaigns.slug is
  'the advertiser''s door word (ads.kuikar.com/c/<word>) and the name a sponsored spot is reported under';

create index if not exists ads_campaign_owner_idx
  on public.ads_campaigns (owner_user_id, state, created_at desc);
create index if not exists ads_campaign_org_idx
  on public.ads_campaigns (organization_id, state);
-- "which sponsor holds this placement right now" is the query every board makes.
create index if not exists ads_campaign_placement_idx
  on public.ads_campaigns (placement, family, state);

-- Rule from the brief that cannot be written as a column: a sponsorship is one
-- advertiser per placement. A partial unique index is that rule — it only binds
-- rows that are actually live, so a paused sponsor and a draft competitor coexist.
create unique index if not exists ads_campaign_one_live_sponsor_per_placement
  on public.ads_campaigns (placement)
  where family = 'sponsor' and state = 'live';

-- 3. What was billed, per day ----------------------------------------------------
-- The bill reads this table rather than counting views: a bill must be able to
-- explain itself a month later, and "₦1,800 for Ads" has to decompose into days.
create table if not exists public.ads_usage (
  campaign_id uuid not null references public.ads_campaigns (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  day date not null default ((now() at time zone 'utc')::date),
  views int not null default 0 check (views >= 0),
  naira int not null default 0 check (naira >= 0),
  primary key (campaign_id, day)
);

create index if not exists ads_usage_org_day_idx
  on public.ads_usage (organization_id, day desc);

comment on table public.ads_usage is
  'daily billed views and naira per campaign; the accrual source for the post-paid bill';

-- 4. The one-hour dedupe ---------------------------------------------------------
create table if not exists public.ads_seen (
  campaign_id uuid not null references public.ads_campaigns (id) on delete cascade,
  -- an anonymous visitor id the API derives (its own cookie, else a salted
  -- ip+agent digest). Never a name, never stored anywhere else.
  visitor text not null check (char_length(visitor) between 8 and 64),
  hour_bucket bigint not null check (hour_bucket >= 0),
  first_seen_at timestamptz not null default now(),
  primary key (campaign_id, visitor, hour_bucket)
);

create index if not exists ads_seen_bucket_idx on public.ads_seen (hour_bucket);

comment on table public.ads_seen is
  'one row per campaign per visitor per hour; its insert is what lets a view be billed';

-- 5. The clock -------------------------------------------------------------------
-- No scheduler exists on this platform, so every door sweeps before it answers —
-- the same shape as ads_links_sweep() in 044. Ended campaigns stop, and the dedupe
-- table is emptied of windows it can no longer need.
create or replace function public.ads_campaigns_sweep()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ads_campaigns
     set state = 'ended',
         updated_at = now()
   where state in ('live', 'paused')
     and ends_at is not null
     and ends_at < now();

  -- A view can only be counted once per hour, so two days of rows is more than the
  -- rule can ever consult.
  delete from public.ads_seen
   where hour_bucket < (floor(extract(epoch from now()) / 3600)::bigint - 48);
end
$$;

-- 6. The bill itself -------------------------------------------------------------
-- One row is painted, one row is billed, and both happen inside the same function:
-- a number an advertiser is charged from must not be able to disagree with the
-- history behind it, which is why links got ads_link_click() in 043 and campaigns
-- get this. p_visitor null means "identity unusable", and the view still counts —
-- a door with no fingerprint is rarer than a refresh.
create or replace function public.ads_campaign_bill(p_campaign uuid, p_visitor text)
returns table (out_campaign uuid, out_target text, out_billed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_bucket bigint := floor(extract(epoch from now()) / 3600)::bigint;
  v_views int;
  v_cost int;
  v_delta int;
  v_counted boolean := false;
begin
  -- FOR UPDATE: two visitors arriving in the same millisecond must not both spend
  -- the naira the budget has left.
  select id, target_url, organization_id, views, cost_naira, budget_naira, rate_per_mille
    into r
    from public.ads_campaigns
   where id = p_campaign
     and state = 'live'
   for update;

  if not found then
    return;   -- no rows: nothing to show
  end if;

  -- The next view must fit inside the budget the owner set. A campaign that has
  -- reached it is closed here rather than in the API, so a race cannot spend the
  -- last naira twice, and an advertiser can never be billed past their own number.
  v_views := r.views + 1;
  v_cost := round(v_views * r.rate_per_mille / 1000.0)::int;
  if v_cost > r.budget_naira then
    update public.ads_campaigns
       set state = 'spent', updated_at = now()
     where id = r.id;
    return;
  end if;

  -- One person, one billed view per hour (rule 3). The insert is the gate: when it
  -- finds the row already there, the ad is shown but nothing moves.
  if p_visitor is not null and char_length(p_visitor) between 8 and 64 then
    insert into public.ads_seen (campaign_id, visitor, hour_bucket)
    values (r.id, left(p_visitor, 64), v_bucket)
    on conflict (campaign_id, visitor, hour_bucket) do nothing;
    v_counted := found;
  else
    v_counted := true;
  end if;

  if v_counted then
    -- The naira for this one view is what the rounded cost moved by, so a ₦600
    -- campaign still records every view and the days still add up to the campaign.
    v_delta := greatest(v_cost - r.cost_naira, 0);

    update public.ads_campaigns
       set views = v_views,
           cost_naira = v_cost,
           updated_at = now()
     where id = r.id;

    insert into public.ads_usage (campaign_id, organization_id, day, views, naira)
    values (r.id, r.organization_id, (now() at time zone 'utc')::date, 1, v_delta)
    on conflict (campaign_id, day)
      do update set views = public.ads_usage.views + 1,
                    naira = public.ads_usage.naira + excluded.naira;
  end if;

  return query select r.id, r.target_url, v_counted;
end
$$;

-- 7. The two ways a view happens --------------------------------------------------
-- By word, for an advertiser's own door; by placement, for a surface KuikAR or a
-- partner is hosting. Both sweep the clock first, so an ended or out-of-budget
-- campaign stops answering without a scheduler (the same shape as 044's doors).
create or replace function public.ads_campaign_open(p_slug text, p_visitor text)
returns table (out_campaign uuid, out_target text, out_billed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.ads_campaigns_sweep();

  select id into v_id
    from public.ads_campaigns
   where slug = p_slug
     and placement = 'own_door'
     and state = 'live';

  if v_id is null then
    return;
  end if;

  return query select * from public.ads_campaign_bill(v_id, p_visitor);
end
$$;

create or replace function public.ads_campaign_spot(p_placement text, p_visitor text)
returns table (out_campaign uuid, out_target text, out_billed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.ads_campaigns_sweep();

  -- One live sponsor per placement is enforced by the partial unique index, so
  -- "the" campaign here really is one row; the limit is belt and braces.
  select id into v_id
    from public.ads_campaigns
   where placement = p_placement
     and family = 'sponsor'
     and state = 'live'
   order by created_at
   limit 1;

  if v_id is null then
    return;
  end if;

  return query select * from public.ads_campaign_bill(v_id, p_visitor);
end
$$;

-- 8. Clicks, recorded but never billed -------------------------------------------
-- A click proves the ad worked and an advertiser wants the number, but a click can
-- be manufactured by anyone with a script, while a painted door can only be caused
-- by a real visitor. So the price rides views, and this only counts.
create or replace function public.ads_campaign_click(p_slug text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ads_campaigns
     set clicks = clicks + 1,
         updated_at = now()
   where slug = p_slug
     and state in ('live', 'spent');
end
$$;

-- 9. The last launch seat cannot be sold twice -----------------------------------
-- A single conditional UPDATE is atomic, so twenty people claiming twenty seats in
-- the same second leaves exactly twenty claims in total. Doing this in the API would
-- mean read-then-write, which is how a discount gets oversold.
create or replace function public.ads_founding_claim()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.platform_settings
     set ads_founding_left = ads_founding_left - 1
   where id = 1
     and ads_founding_left > 0;
  return found;
end
$$;

revoke execute on function public.ads_campaigns_sweep() from public, anon, authenticated;
revoke execute on function public.ads_campaign_bill(uuid, text) from public, anon, authenticated;
revoke execute on function public.ads_campaign_open(text, text) from public, anon, authenticated;
revoke execute on function public.ads_campaign_spot(text, text) from public, anon, authenticated;
revoke execute on function public.ads_campaign_click(text) from public, anon, authenticated;
revoke execute on function public.ads_founding_claim() from public, anon, authenticated;
grant execute on function public.ads_campaigns_sweep() to service_role;
grant execute on function public.ads_campaign_bill(uuid, text) to service_role;
grant execute on function public.ads_campaign_open(text, text) to service_role;
grant execute on function public.ads_campaign_spot(text, text) to service_role;
grant execute on function public.ads_campaign_click(text) to service_role;
grant execute on function public.ads_founding_claim() to service_role;

-- 10. No browser door -------------------------------------------------------------
alter table public.ads_campaigns enable row level security;
alter table public.ads_usage     enable row level security;
alter table public.ads_seen      enable row level security;

revoke all on public.ads_campaigns from anon, authenticated;
revoke all on public.ads_usage     from anon, authenticated;
revoke all on public.ads_seen      from anon, authenticated;

-- 11. The folder an advertiser uploads a picture into -----------------------------
-- The brief says a member uploads what they want to advertise. The file goes straight
-- from their browser into the existing public item_images bucket (050's brand folder is
-- the same shape), keyed to their own auth uid, so a large picture never passes through
-- the API and nobody can write into another advertiser's folder. The backend then accepts
-- an image_url only when it points inside the same advertiser's folder — see
-- adImageProblem() — so an ad can never hot-link a picture from a host that changes.

drop policy if exists kuikar_ads_insert on storage.objects;
create policy kuikar_ads_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'ads'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

-- Replacing a picture means writing the same path again, so the second upload needs the
-- update policy too. Deleting is not offered: an unreferenced file costs bucket space and
-- nothing else, which is how the avatars and brand folders already work.
drop policy if exists kuikar_ads_update on storage.objects;
create policy kuikar_ads_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'ads'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'ads'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

commit;

-- Verification (after applying):
--
--   select column_name, data_type, column_default from information_schema.columns
--    where table_schema = 'public' and table_name = 'platform_settings'
--      and column_name like 'ads_%' order by column_name;
--
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid = 'public.ads_campaigns'::regclass order by conname;
--
--   -- the partial index is the one-sponsor rule, and it must exist
--   select indexdef from pg_indexes
--    where tablename = 'ads_campaigns' and indexname = 'ads_campaign_one_live_sponsor_per_placement';
--
--   select count(*) from public.ads_campaign_open('no-such-word', 'visitor-0000000000');  -- 0
--   select count(*) from public.ads_campaign_spot('nowhere', 'visitor-0000000000');       -- 0
--   select public.ads_campaign_click('no-such-word');                                     -- nothing, no error
--
-- Behaviour, proved with one self-aborting DO block (no credential, nothing left
-- behind). Every rule a bill depends on is answered here rather than trusted: a
-- paint bills, a refresh does not, a second visitor does, the days add up, the
-- budget closes the campaign, a flagged destination cannot be live, one placement
-- holds one sponsor, an ended campaign stops answering, and the launch seats run out.
--
--   do $$
--   declare v_views int; v_cost int; v_state text; v_rows int; v_billed boolean; v_seat boolean;
--   begin
--     insert into public.ads_campaigns
--       (organization_id, name, slug, target_url, family, placement,
--        rate_per_mille, budget_naira, state, screen_result)
--     select o.id, 'Probe', 'probe-adv', 'https://kuikar.com/', 'popup', 'own_door',
--            1000, 5000, 'live', 'clean'
--       from public.organizations o order by o.id limit 1;
--
--     -- 1. first paint: served, and billed
--     select count(*), bool_and(out_billed) into v_rows, v_billed
--       from public.ads_campaign_open('probe-adv', 'visitor-one');
--     if v_rows <> 1 or not v_billed then raise exception 'PROBE first paint: % rows billed % (BAD)', v_rows, v_billed; end if;
--
--     -- 2. same visitor, same hour: still served, but NOT billed — a refresh is not a customer
--     select count(*), bool_and(out_billed) into v_rows, v_billed
--       from public.ads_campaign_open('probe-adv', 'visitor-one');
--     if v_rows <> 1 or v_billed then raise exception 'PROBE repeat paint billed again (BAD)'; end if;
--     select views, cost_naira into v_views, v_cost from public.ads_campaigns where slug = 'probe-adv';
--     if v_views <> 1 then raise exception 'PROBE repeat visitor billed % views (BAD)', v_views; end if;
--
--     -- 3. a second visitor: billed, and ads_usage moves with the campaign row
--     perform * from public.ads_campaign_open('probe-adv', 'visitor-two');
--     select views, cost_naira into v_views, v_cost from public.ads_campaigns where slug = 'probe-adv';
--     if v_views <> 2 or v_cost <> 2 then raise exception 'PROBE second visitor: % views / % naira (BAD)', v_views, v_cost; end if;
--     select views, naira into v_views, v_cost from public.ads_usage
--      where campaign_id = (select id from public.ads_campaigns where slug = 'probe-adv');
--     if v_views <> 2 or v_cost <> 2 then raise exception 'PROBE ads_usage says % views / % naira (BAD)', v_views, v_cost; end if;
--
--     -- 4. rule 5: a live campaign cannot carry a flagged destination
--     begin
--       update public.ads_campaigns set screen_result = 'flagged' where slug = 'probe-adv';
--       raise exception 'PROBE flagged destination stayed live (BAD)';
--     exception when check_violation then null;
--     end;
--
--     -- 5. rule 1: the budget cannot be crossed, and reaching it closes the campaign
--     update public.ads_campaigns set budget_naira = 2 where slug = 'probe-adv';
--     select count(*) into v_rows from public.ads_campaign_open('probe-adv', 'visitor-three');
--     if v_rows <> 0 then raise exception 'PROBE third view was served past the budget (BAD)'; end if;
--     select state into v_state from public.ads_campaigns where slug = 'probe-adv';
--     if v_state <> 'spent' then raise exception 'PROBE a spent campaign says % (BAD)', v_state; end if;
--
--     -- 6. one live sponsor per placement: the first is accepted, the rival refused
--     insert into public.ads_campaigns
--       (organization_id, name, slug, target_url, family, placement,
--        rate_per_mille, budget_naira, state, screen_result)
--     select o.id, 'Probe sponsor', 'probe-spon', 'https://kuikar.com/', 'sponsor', 'market_carousel',
--            1500, 30000, 'live', 'clean'
--       from public.organizations o order by o.id limit 1;
--     begin
--       insert into public.ads_campaigns
--         (organization_id, name, slug, target_url, family, placement,
--          rate_per_mille, budget_naira, state, screen_result)
--       select o.id, 'Probe rival', 'probe-riv', 'https://kuikar.com/', 'sponsor', 'market_carousel',
--              1500, 90000, 'live', 'clean'
--         from public.organizations o order by o.id limit 1;
--       raise exception 'PROBE two sponsors held one placement (BAD)';
--     exception when unique_violation then null;
--     end;
--
--     -- 7. the board asks by placement, not by word
--     select count(*) into v_rows from public.ads_campaign_spot('market_carousel', 'visitor-four');
--     if v_rows <> 1 then raise exception 'PROBE live sponsor did not answer its placement (BAD)'; end if;
--     select count(*) into v_rows from public.ads_campaign_spot('own_door', 'visitor-four');
--     if v_rows <> 0 then raise exception 'PROBE a door was served as a sponsorship (BAD)'; end if;
--
--     -- 8. an ended campaign stops answering, with no scheduler to tell it
--     update public.ads_campaigns set ends_at = now() - interval '1 hour' where slug = 'probe-spon';
--     select count(*) into v_rows from public.ads_campaign_spot('market_carousel', 'visitor-five');
--     if v_rows <> 0 then raise exception 'PROBE an ended campaign still served (BAD)'; end if;
--     select state into v_state from public.ads_campaigns where slug = 'probe-spon';
--     if v_state <> 'ended' then raise exception 'PROBE sweep left state % (BAD)', v_state; end if;
--
--     -- 9. the last launch seat is claimable once and only once
--     update public.platform_settings set ads_founding_left = 1 where id = 1;
--     v_seat := public.ads_founding_claim();
--     if not v_seat then raise exception 'PROBE first seat refused (BAD)'; end if;
--     v_seat := public.ads_founding_claim();
--     if v_seat then raise exception 'PROBE last seat sold twice (BAD)'; end if;
--     select ads_founding_left into v_rows from public.platform_settings where id = 1;
--     if v_rows <> 0 then raise exception 'PROBE seat count reads % (BAD)', v_rows; end if;
--
--     raise exception 'PROBE ads campaigns ok (rolled back on purpose)';
--   end $$;
--
--   -- a stranger's key cannot read the campaign table, or the bill rows behind it
--   begin;
--   set local role anon;
--   select count(*) as visible_to_a_stranger from public.ads_campaigns;   -- expect a refusal
--   rollback;
--
--   -- the upload folder exists and is keyed to the person, so a picture can be offered
--   -- at all (050's brand policies are the same shape)
--   do $$
--   declare n bigint;
--   begin
--     select count(*) into n from pg_policies
--       where schemaname = 'storage' and tablename = 'objects'
--         and policyname in ('kuikar_ads_insert', 'kuikar_ads_update');
--     if n <> 2 then raise exception 'PROBE ads upload policies=% (want 2)'; end if;
--     raise exception 'PROBE ads upload policies=% (want 2)', n;
--   end $$;
--
-- Rollback:
--   drop policy if exists kuikar_ads_update on storage.objects;
--   drop policy if exists kuikar_ads_insert on storage.objects;
--   drop function if exists public.ads_founding_claim();
--   drop function if exists public.ads_campaign_click(text);
--   drop function if exists public.ads_campaign_spot(text, text);
--   drop function if exists public.ads_campaign_open(text, text);
--   drop function if exists public.ads_campaign_bill(uuid, text);
--   drop function if exists public.ads_campaigns_sweep();
--   drop table if exists public.ads_seen;
--   drop table if exists public.ads_usage;
--   drop table if exists public.ads_campaigns;
--   alter table public.platform_settings drop column if exists ads_founding_rate_pct;
--   alter table public.platform_settings drop column if exists ads_founding_left;
--   alter table public.platform_settings drop column if exists ads_partner_share;
--   alter table public.platform_settings drop column if exists ads_week_minimum;
--   alter table public.platform_settings drop column if exists ads_min_budget;
--   alter table public.platform_settings drop column if exists ads_sponsor_per_mille;
--   alter table public.platform_settings drop column if exists ads_popup_per_mille;