-- ============================================================================
-- 057_market_notifications.sql
-- Notices for the people who are owed news: a buyer whose order moved, a shop
-- whose listing sold or was taken down, an owner whose plan is about to end or
-- whose bill is due. The bell lives in the database because the events do, and
-- because a shop's chat messages are written by its own browser straight to
-- PostgREST — application code never sees that write, so nothing upstream of it
-- could have raised the notice.
--
-- The rules this file puts in the database:
--   * One row per person per event. `to_user` is a Supabase account, so a
--     person's notices follow them across devices instead of sitting on the
--     device that caused them.
--   * A notice is written by a function, never by a client. There is no insert
--     policy: what someone may do is read their own rows and mark them read.
--   * `dedupe` makes a repeated call harmless. An order that is confirmed twice
--     by a retrying button produces one notice, and the plan-expiry notice is
--     keyed to the expiry day, so reading the dashboard forty times says it once.
--   * Nothing here needs a scheduler. A notice is raised at the moment the event
--     happens, and the ones that depend on a date are raised the next time the
--     person's own page asks (market_plan_notice) — same shape as 037, where the
--     lock is written by getBill() rather than by a job.
--   * A notice never breaks the thing that raised it: every function here
--     swallows its own failure, because losing an alert is better than losing an
--     order. The chat trigger is the exception it is not — it cannot fail either.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The inbox ---------------------------------------------------------------

create table if not exists public.market_notifications (
  id         uuid primary key default gen_random_uuid(),
  to_user    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('chat', 'order', 'payment', 'shop', 'listing', 'company')),
  tone       text not null default 'info' check (tone in ('info', 'trust', 'warn')),
  title      text not null check (char_length(title) between 1 and 140),
  body       text not null default '' check (char_length(body) <= 300),
  -- A whole address, not a path: one person can run a shop and a company, and the
  -- bell they read might be on either board, so a notice carries its own host.
  href       text not null default '' check (char_length(href) <= 400),
  dedupe     text check (char_length(dedupe) <= 200),
  chat_id    uuid,
  order_id   uuid,
  listing_id uuid,
  vendor_id  uuid,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);

-- One event, one row. The predicate has to be repeated in the conflict target of
-- every insert below for the unique partial index to be the one it infers.
create unique index if not exists market_notifications_dedupe_idx
  on public.market_notifications (to_user, dedupe) where dedupe is not null;
create index if not exists market_notifications_inbox_idx
  on public.market_notifications (to_user, created_at desc);
create index if not exists market_notifications_unread_idx
  on public.market_notifications (to_user) where read_at is null;

comment on column public.market_notifications.dedupe is
  'Same word, same event: a retry writes once. Null means every call is its own news.';

-- 2. The one writer ----------------------------------------------------------

create or replace function public.market_notice(
  p_to      uuid,
  p_kind    text,
  p_title   text,
  p_body    text    default '',
  p_href    text    default '',
  p_tone    text    default 'info',
  p_key     text    default null,
  p_chat    uuid    default null,
  p_order   uuid    default null,
  p_listing uuid    default null,
  p_vendor  uuid    default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A notice is never worth an error on the page that raised it, so anything
  -- unexpected here is a silent no: the caller's own work already succeeded.
  if p_to is null or coalesce(p_title, '') = ''
     or p_kind not in ('chat', 'order', 'payment', 'shop', 'listing', 'company') then
    return false;
  end if;

  insert into public.market_notifications
    (to_user, kind, tone, title, body, href, dedupe, chat_id, order_id, listing_id, vendor_id)
  values
    (p_to, p_kind,
     case when p_tone in ('info', 'trust', 'warn') then p_tone else 'info' end,
     left(p_title, 140), left(coalesce(p_body, ''), 300), left(coalesce(p_href, ''), 400),
     p_key, p_chat, p_order, p_listing, p_vendor)
  on conflict (to_user, dedupe) where dedupe is not null do nothing;

  return found;
exception when others then
  return false;
end
$$;

-- 3. Money, written the way the board writes it ---------------------------------
-- Whole naira are said without kobo, the way a price reads on a card, so an alert
-- does not turn ₦45,000 into ₦45,000.00.

create or replace function public.market_naira(p_amount numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_amount is null then ''
    when p_amount = trunc(p_amount) then '₦' || to_char(p_amount, 'FM999,999,999,990')
    else '₦' || to_char(p_amount, 'FM999,999,999,990.00')
  end;
$$;

-- 4. Orders --------------------------------------------------------------------
-- The order row is the only argument, because everything the sentence needs —
-- whose shop, which buyer, how much — is already on it or one join away. Doing
-- the wording here rather than in the app means the till, the board and the
-- console all say the same thing about the same order.

create or replace function public.market_order_notice(
  p_order uuid,
  p_event text,
  p_actor uuid default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o        record;
  v_user   uuid;
  buyer    uuid;
  amount   text;
begin
  select mo.id, mo.code, mo.status, mo.payment_status, mo.subtotal, mo.buyer_name,
         mo.buyer_user_id, mo.vendor_id, mv.user_id as vendor_user, mv.shop_name,
         coalesce(mo.fulfilment, 'delivery') as fulfilment
    into o
    from public.market_orders mo
    join public.marketplace_vendors mv on mv.id = mo.vendor_id
   where mo.id = p_order;

  if not found then return; end if;

  v_user := o.vendor_user;
  buyer  := o.buyer_user_id;
  amount := public.market_naira(o.subtotal);

  if p_event = 'placed' then
    perform public.market_notice(v_user, 'order', 'New order ' || o.code,
      o.buyer_name || ' ordered for ' || amount || ' — ' || o.fulfilment || '.',
      'https://shop.kuikar.com/vendor/orders', 'trust', o.id::text || ':placed', null, o.id, null, o.vendor_id);

  elsif p_event in ('confirmed', 'ready', 'completed') then
    -- The shop's own page is where a person goes next, and only a shop with a
    -- login of its own can be told anything at all.
    perform public.market_notice(buyer, 'order', case p_event
        when 'confirmed' then o.shop_name || ' confirmed your order ' || o.code
        when 'ready'     then o.shop_name || ' says ' || o.code || ' is ready'
        else                  'Order ' || o.code || ' is complete'
      end,
      case p_event
        when 'confirmed' then 'The shop is preparing it.'
        when 'ready'     then 'Collect it or arrange delivery with the shop.'
        else                  'Thanks for trading on the board.'
      end,
      'https://shop.kuikar.com/orders', 'trust', o.id::text || ':' || p_event, null, o.id, null, o.vendor_id);

  elsif p_event = 'cancelled' then
    -- Whoever cancelled is reading their own screen already; the other side is
    -- the one who needs to hear it.
    if p_actor is distinct from v_user then
      perform public.market_notice(v_user, 'order', 'Order ' || o.code || ' was cancelled',
        o.buyer_name || ' cancelled it.', 'https://shop.kuikar.com/vendor/orders', 'warn',
        o.id::text || ':cancelled:shop', null, o.id, null, o.vendor_id);
    end if;
    if p_actor is distinct from buyer then
      perform public.market_notice(buyer, 'order', 'Order ' || o.code || ' was cancelled',
        o.shop_name || ' cancelled it. Nothing has been paid to anyone.',
        'https://shop.kuikar.com/orders', 'warn', o.id::text || ':cancelled:buyer', null, o.id, null, o.vendor_id);
    end if;

  elsif p_event = 'receipt' then
    perform public.market_notice(v_user, 'payment', 'Receipt sent for ' || o.code,
      o.buyer_name || ' says they have transferred ' || amount || '.',
      'https://shop.kuikar.com/vendor/orders', 'trust', null, null, o.id, null, o.vendor_id);

  elsif p_event = 'paid' then
    perform public.market_notice(buyer, 'payment', 'The shop marked ' || o.code || ' paid',
      amount || ' is settled with ' || o.shop_name || ' directly — KuikAR holds nothing.',
      'https://shop.kuikar.com/orders', 'info', o.id::text || ':paid', null, o.id, null, o.vendor_id);
  end if;
exception when others then
  return;
end
$$;

-- 5. Chat --------------------------------------------------------------------
-- A message is the one event this app cannot see: the shop's browser and the
-- buyer's browser write marketplace_chat_messages themselves under the 042
-- policies. So the notice is hung on the insert, which also means a message that
-- fails row-level security never generates an alert about itself.

create or replace function public.market_chat_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  thread  record;
  target  uuid;
  shop    text;
  from_wh text;
begin
  select mc.vendor_id, mc.buyer_user_id, mc.listing_title, mv.shop_name, mv.user_id as vendor_user
    into thread
    from public.marketplace_chats mc
    join public.marketplace_vendors mv on mv.id = mc.vendor_id
   where mc.id = new.chat_id;

  if not found then return new; end if;

  if new.sender = 'buyer' then
    target := thread.vendor_user;
    shop   := thread.shop_name;
    from_wh:= 'A buyer';
  else
    target := thread.buyer_user_id;
    shop   := thread.shop_name;
    from_wh:= shop;
  end if;

  -- Nobody is alerted about their own message, and a shop that answers itself
  -- (the same account on both sides of a sample shop) writes nothing.
  if target is null or target = new.sender_user_id then return new; end if;

  perform public.market_notice(target, 'chat',
    from_wh || ' wrote to ' || case
      when thread.listing_title is null or thread.listing_title = '' then 'your shop'
      else 'you about ' || left(thread.listing_title, 60)
    end,
    left(replace(btrim(new.body), chr(10), ' '), 160),
    'https://shop.kuikar.com/chat/' || new.chat_id::text, 'info', new.id::text, new.chat_id, null, null, thread.vendor_id);

  return new;
exception when others then
  return new;
end
$$;

drop trigger if exists market_chat_message_notice on public.marketplace_chat_messages;
create trigger market_chat_message_notice
  after insert on public.marketplace_chat_messages
  for each row
  execute function public.market_chat_notice();

-- 6. Plans and the till bill -----------------------------------------
-- Called whenever the person's own page asks what plan they are on, which is why
-- no job is needed: the notice exists by the time they look, and the key is the
-- day the plan ends so it is said once per period.

create or replace function public.market_plan_notice(p_vendor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v      record;
  days   int;
begin
  select id, user_id, shop_name, plan, plan_expires_at
    into v
    from public.marketplace_vendors
   where id = p_vendor;

  if not found or v.user_id is null then return; end if;

  if v.plan = 'free' or v.plan_expires_at is null then
    return;
  end if;

  if v.plan_expires_at <= now() then
    -- Paid for, then ran out. The day it ended is the key, so a period that has already
    -- fallen is not announced again on every load of the plan page — and a week of free
    -- posting starts from that same day, which is the rule the shop meets next.
    perform public.market_notice(v.user_id, 'payment',
      initcap(v.plan) || ' on ' || v.shop_name || ' has ended',
      'It ran to ' || to_char(v.plan_expires_at, 'FMDDth FMMonth FMYYYY') ||
        '. The shop is back on Free: a week of posting, then one listing until you renew.'
        || ' Renewing adds months to the end rather than starting again.',
      'https://shop.kuikar.com/dashboard/plan', 'warn',
      v.id::text || ':lapsed:' || to_char(v.plan_expires_at, 'YYYY-MM-DD'),
      null, null, null, v.id);
    return;
  end if;

  days := ceil(extract(epoch from (v.plan_expires_at - now())) / 86400)::int;

  if days > 7 then
    -- Bought or renewed with time still on the clock: said once, and the key is the
    -- day it ends, so the same paid period can never announce itself twice however
    -- many times the plan page is opened.
    perform public.market_notice(v.user_id, 'payment',
      initcap(v.plan) || ' is on ' || v.shop_name,
      'Paid up to ' || to_char(v.plan_expires_at, 'FMDDth FMMonth FMYYYY') ||
        '. Renewing later adds months to the end rather than starting again.',
      'https://shop.kuikar.com/dashboard/plan', 'trust',
      v.id::text || ':active:' || to_char(v.plan_expires_at, 'YYYY-MM-DD'),
      null, null, null, v.id);

  elsif days <= 7 then
    perform public.market_notice(v.user_id, 'payment',
      'Your shop plan ends in ' || days || case when days = 1 then ' day' else ' days' end,
      initcap(v.plan) || ' on ' || v.shop_name || ' runs to ' ||
        to_char(v.plan_expires_at, 'FMDDth FMMonth FMYYYY') || '. Renewing adds months to the end.',
      'https://shop.kuikar.com/dashboard/plan', 'warn',
      v.id::text || ':expiring:' || to_char(v.plan_expires_at, 'YYYY-MM-DD'),
      null, null, null, v.id);
  end if;
exception when others then
  return;
end
$$;

-- The till bill is the other money a person must be told about, and it is written by
-- getBill() itself rather than by a job: the bill is computed when the owner's own page
-- asks, so the notice exists by then. `p_period` is the month the bill belongs to and is
-- what the person reads; `p_key` is the day the window opened and is what stops a repeat,
-- because a business that pays and accrues again inside the same month has a second bill
-- to be warned about, not one that has already been announced.

create or replace function public.market_bill_notice(
  p_to     uuid,
  p_org    uuid,
  p_name   text,
  p_state  text,
  p_amount numeric,
  p_period text,
  p_key    text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_to is null or p_org is null or p_period is null then return; end if;

  if p_state = 'due' then
    perform public.market_notice(p_to, 'payment', p_name || ' has a bill due',
      public.market_naira(p_amount) || ' for ' || p_period ||
        '. Selling stops when the grace days run out.',
      'https://pay.kuikar.com', 'warn', p_org::text || ':bill-due:' || coalesce(p_key, p_period),
      null, null, null, null);

  elsif p_state = 'overdue' then
    perform public.market_notice(p_to, 'payment', p_name || ' is locked until the bill is paid',
      public.market_naira(p_amount) || ' for ' || p_period || ' is outstanding. The till is shut.',
      'https://pay.kuikar.com', 'warn', p_org::text || ':bill-overdue:' || coalesce(p_key, p_period),
      null, null, null, null);

  elsif p_state = 'paid' then
    perform public.market_notice(p_to, 'payment', 'Payment received for ' || p_name,
      public.market_naira(p_amount) || ' for ' || p_period || '. The till is open again.',
      'https://pay.kuikar.com', 'trust', p_org::text || ':bill-paid:' || coalesce(p_key, p_period),
      null, null, null, null);
  end if;
exception when others then
  return;
end
$$;

-- 7. The shop's standing and its listings ------------------------------------

create or replace function public.market_shop_notice(
  p_vendor uuid,
  p_event  text,
  p_note   text default ''
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v    record;
begin
  select id, user_id, shop_name, shop_slug into v from public.marketplace_vendors where id = p_vendor;
  if not found then return; end if;

  -- The hour sits inside the key so a double tap on "suspend" writes one notice,
  -- while a shop suspended and reinstated a month later is told both times.
  if p_event in ('approved', 'rejected', 'suspended') then
    perform public.market_notice(v.user_id, 'shop',
      case p_event
        when 'approved'  then v.shop_name || ' is open on the board'
        when 'rejected'  then v.shop_name || ' was not approved'
        else                  v.shop_name || ' is suspended'
      end,
      left(coalesce(p_note, ''), 300),
      case when p_event = 'approved' then 'https://shop.kuikar.com/dashboard' else 'https://shop.kuikar.com/support' end,
      case when p_event = 'approved' then 'trust' else 'warn' end,
      v.id::text || ':status:' || p_event || ':' || to_char(now(), 'YYYYMMDDHH'), null, null, null, v.id);

  elsif p_event = 'verified' then
    perform public.market_notice(v.user_id, 'shop', 'Your identity check came back',
      'KuikAR verified ' || v.shop_name || ', so buyers now see the tick beside your name.',
      'https://shop.kuikar.com/dashboard', 'trust', v.id::text || ':verified', null, null, null, v.id);

  elsif p_event = 'identity_rejected' then
    -- The other half of the same check. A person whose documents were refused has to
    -- send better ones, so the door is the support page rather than the dashboard.
    perform public.market_notice(v.user_id, 'shop', 'Your identity check was not accepted',
      left(coalesce(p_note, ''), 300),
      'https://shop.kuikar.com/support', 'warn', v.id::text || ':identity_rejected', null, null, null, v.id);
  end if;
exception when others then
  return;
end
$$;

create or replace function public.market_listing_notice(
  p_listing uuid,
  p_event   text,
  p_note    text default ''
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  l      record;
begin
  select ml.id, ml.title, ml.vendor_id, mv.user_id as vendor_user
    into l
    from public.marketplace_listings ml
    join public.marketplace_vendors mv on mv.id = ml.vendor_id
   where ml.id = p_listing;

  if not found then return; end if;

  if p_event = 'removed' then
    perform public.market_notice(l.vendor_user, 'listing', 'A listing was taken down',
      left(l.title, 100) || case when coalesce(p_note, '') = '' then ' is no longer on the board.'
                                 else ' — ' || left(p_note, 200) end,
      'https://shop.kuikar.com/dashboard/listings', 'warn',
      l.id::text || ':removed:' || to_char(now(), 'YYYYMMDDHH'), null, null, l.id, l.vendor_id);
  elsif p_event = 'restored' then
    perform public.market_notice(l.vendor_user, 'listing', 'Your listing is back on the board',
      left(l.title, 100) || ' is live again.', 'https://shop.kuikar.com/dashboard/listings', 'trust',
      l.id::text || ':restored:' || to_char(now(), 'YYYYMMDDHH'), null, null, l.id, l.vendor_id);
  end if;
exception when others then
  return;
end
$$;

-- 8. A company on the job board ------------------------------------------------
-- The same bell serves both boards, because one person can run a shop and hire from a
-- company. A company notice carries no vendor id: its own table is the only thing it knows.

create or replace function public.market_company_notice(
  p_company uuid,
  p_event   text,
  p_note    text default ''
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c    record;
begin
  select id, user_id, company_name into c from public.job_employers where id = p_company;
  if not found then return; end if;

  if p_event in ('approved', 'rejected', 'suspended') then
    perform public.market_notice(c.user_id, 'company',
      case p_event
        when 'approved'  then c.company_name || ' is open on the job board'
        when 'rejected'  then c.company_name || ' was not approved'
        else                  c.company_name || ' is on hold'
      end,
      case p_event
        when 'approved' then 'Vacancies can be posted and candidates can apply.'
        when 'rejected' then left(coalesce(p_note, ''), 300)
        else                 'Candidates can no longer see its vacancies.'
      end,
      case when p_event = 'approved'
           then 'https://jobs.kuikar.com/dashboard'
           else 'https://jobs.kuikar.com/support' end,
      case when p_event = 'approved' then 'trust' else 'warn' end,
      c.id::text || ':status:' || p_event || ':' || to_char(now(), 'YYYYMMDDHH'),
      null, null, null, null);

  elsif p_event = 'verified' then
    perform public.market_notice(c.user_id, 'company', 'Your identity check came back',
      'KuikAR verified ' || c.company_name || ', so candidates now see the tick beside it.',
      'https://jobs.kuikar.com/dashboard', 'trust', c.id::text || ':verified',
      null, null, null, null);

  elsif p_event = 'identity_rejected' then
    perform public.market_notice(c.user_id, 'company', 'Your identity check was not accepted',
      left(coalesce(p_note, ''), 300),
      'https://jobs.kuikar.com/dashboard/verify', 'warn',
      c.id::text || ':identity_rejected', null, null, null, null);
  end if;
exception when others then
  return;
end
$$;

-- An application is news on every arrival, so it carries no dedupe key: two people
-- applying for the same vacancy are two things to answer. No email mirror either — the
-- bell and the "new" count on the company's own list already say it, and a busy company
-- would find its inbox filled with the same line once per applicant.

create or replace function public.market_application_notice(
  p_employer  uuid,
  p_posting   text,
  p_applicant text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c    record;
begin
  select user_id, company_name into c from public.job_employers where id = p_employer;
  if not found or c.user_id is null then return; end if;

  perform public.market_notice(c.user_id, 'company',
    left(nullif(trim(coalesce(p_applicant, '')), ''), 60) || ' applied for ' ||
      left(nullif(trim(coalesce(p_posting, '')), ''), 80),
    'It is waiting in ' || c.company_name || '''s applications.',
    'https://jobs.kuikar.com/dashboard/applicants', 'trust', null,
    null, null, null, null);
exception when others then
  return;
end
$$;

-- 9. What a person may do with their own rows ----------------------------------
-- Reading and marking read only. Every write of a new notice goes through the
-- functions above, which are security definer, so no client can put words in
-- somebody's bell — and a buyer cannot watch the notices of a shop they chat to.

alter table public.market_notifications enable row level security;

drop policy if exists market_notifications_read_own on public.market_notifications;
create policy market_notifications_read_own on public.market_notifications
  for select to authenticated
  using (to_user = (select auth.uid()));

drop policy if exists market_notifications_update_own on public.market_notifications;
create policy market_notifications_update_own on public.market_notifications
  for update to authenticated
  using (to_user = (select auth.uid()))
  with check (to_user = (select auth.uid()));

drop policy if exists market_notifications_delete_own on public.market_notifications;
create policy market_notifications_delete_own on public.market_notifications
  for delete to authenticated
  using (to_user = (select auth.uid()));

-- There is deliberately no insert policy, and the grant says so out loud: a row can
-- only come from market_notice(), which is what makes the wording auditable.
revoke insert on table public.market_notifications from anon, authenticated;

-- The counts and the doors the bell needs, so the browser never reads another
-- person's rows to work out its own badge. No argument: the function answers for
-- whoever is asking and for nobody else, because it runs definer and would
-- otherwise hand a stranger somebody's unread counts.

create or replace function public.market_notifications_unread()
returns table (kind text, unread bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select n.kind, count(*)
    from public.market_notifications n
   where n.to_user = auth.uid()
     and n.read_at is null
   group by n.kind;
$$;

create or replace function public.market_notifications_mark_read(p_ids uuid[] default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  marked int;
  who uuid := auth.uid();
begin
  if who is null then return 0; end if;

  update public.market_notifications
     set read_at = now()
   where to_user = who
     and read_at is null
     and (p_ids is null or id = any (p_ids));
  get diagnostics marked = row_count;

  -- Housekeeping at the moment the person has already asked for, so the inbox
  -- cannot grow forever: what they have read is dropped after two months.
  delete from public.market_notifications
   where to_user = who and read_at is not null and read_at < now() - interval '60 days';

  return marked;
exception when others then
  return 0;
end
$$;

-- 10. Who may call what --------------------------------------------------------
-- Only the backend may put words in somebody's bell. `market_notice` and every
-- notice function are held back from `authenticated` on purpose: a signed-in buyer
-- with execute on it could write a fake "you have been paid" into a shop's inbox.
-- The chat trigger is the one authenticated call, and it is a trigger function —
-- the browser cannot call it, and it only ever writes about a message its own
-- insert policy already let through.

revoke all on function public.market_notice(uuid, text, text, text, text, text, text, uuid, uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.market_notice(uuid, text, text, text, text, text, text, uuid, uuid, uuid, uuid)
  to service_role;

revoke all on function public.market_naira(numeric) from public;
grant execute on function public.market_naira(numeric) to anon, authenticated, service_role;

revoke all on function public.market_chat_notice() from public, anon;
grant execute on function public.market_chat_notice() to authenticated, service_role;

revoke all on function public.market_order_notice(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.market_order_notice(uuid, text, uuid) to service_role;

revoke all on function public.market_plan_notice(uuid) from public, anon, authenticated;
grant execute on function public.market_plan_notice(uuid) to service_role;

revoke all on function public.market_bill_notice(uuid, uuid, text, text, numeric, text, text)
  from public, anon, authenticated;
grant execute on function public.market_bill_notice(uuid, uuid, text, text, numeric, text, text) to service_role;

revoke all on function public.market_shop_notice(uuid, text, text) from public, anon, authenticated;
grant execute on function public.market_shop_notice(uuid, text, text) to service_role;

revoke all on function public.market_listing_notice(uuid, text, text) from public, anon, authenticated;
grant execute on function public.market_listing_notice(uuid, text, text) to service_role;

revoke all on function public.market_company_notice(uuid, text, text) from public, anon, authenticated;
grant execute on function public.market_company_notice(uuid, text, text) to service_role;

revoke all on function public.market_application_notice(uuid, text, text) from public, anon, authenticated;
grant execute on function public.market_application_notice(uuid, text, text) to service_role;

revoke all on function public.market_notifications_unread() from public;
grant execute on function public.market_notifications_unread() to anon, authenticated, service_role;

revoke all on function public.market_notifications_mark_read(uuid[]) from public;
grant execute on function public.market_notifications_mark_read(uuid[]) to authenticated, service_role;

commit;

-- Verification (after applying):
--   select conname from pg_trigger where tgname = 'market_chat_message_notice';
--   select policyname, cmd from pg_policies where tablename = 'market_notifications' order by 1;
--   select proname from pg_proc where proname like 'market_notice%' or proname like 'market_%notice%' order by 1;
--   select indexname from pg_indexes where tablename = 'market_notifications';
--   select public.market_notice(null, 'order', 'should be nothing') as no_target_is_false;  -- expect false
--   select count(*) from public.market_notifications;                                       -- expect 0
--   select public.market_naira(45000) as whole, public.market_naira(45000.5) as kobo;        -- ₦45,000 / ₦45,000.50
--   -- expect 42882: a buyer with a session cannot write a notice of their own
--   --   (run as authenticated) select public.market_notice(auth.uid(), 'payment', 'fake', '', '', 'trust', 'x');
--
-- Rollback:
--   drop trigger if exists market_chat_message_notice on public.marketplace_chat_messages;
--   drop function if exists public.market_chat_notice();
--   drop function if exists public.market_notice(uuid, text, text, text, text, text, text, uuid, uuid, uuid, uuid);
--   drop function if exists public.market_naira(numeric);
--   drop function if exists public.market_order_notice(uuid, text, uuid);
--   drop function if exists public.market_plan_notice(uuid);
--   drop function if exists public.market_bill_notice(uuid, uuid, text, text, numeric, text, text);
--   drop function if exists public.market_shop_notice(uuid, text, text);
--   drop function if exists public.market_listing_notice(uuid, text, text);
--   drop function if exists public.market_company_notice(uuid, text, text);
--   drop function if exists public.market_application_notice(uuid, text, text);
--   drop function if exists public.market_notifications_unread();
--   drop function if exists public.market_notifications_mark_read(uuid[]);
--   drop table if exists public.market_notifications;
