-- ============================================================================
-- 047_market_contact.sql
--
-- A buyer never types an email or a phone number to reach a shop.
--
-- The doors around the board used to be: an enquiry form that hard-required
-- "Phone or email", a checkout that hard-required a phone number, and a shop
-- chat that only a Pro shop could answer. That made the buyer hand over contact
-- details just to ask a question. The flow is now the other way round: the SHOP
-- publishes its own number and address on its listings (015 always required a
-- phone from the seller and 046 keeps the shelf honest), anyone — signed in or
-- not — can use it, and the in-app conversation is open to every shop instead
-- of only Pro ones.
--
-- What this file changes:
--
--   1. public.market_chat_open() no longer asks the shop's plan. The thread
--      itself has always been free of the plan: 042 only gated the OPENING, so
--      threads written while a shop was Pro keep working and free shops simply
--      join them. The twelve-messages-a-minute trigger stays as spam control.
--
--   2. public.market_chat_open_order(uuid) lets the SHOP start the shop-wide
--      thread with a buyer about one of its orders. With no buyer phone on the
--      order, an in-app thread is the only way a shop can say "your item is
--      ready", so this is load-bearing rather than a perk. It is keyed to an
--      order the caller's own shop actually holds, so a shop cannot message
--      arbitrary accounts.
--
--   3. market_orders.buyer_phone stops being NOT NULL. The column keeps the
--      numbers already collected (a shop with an old order may still call it),
--      and new orders leave it empty because checkout no longer asks.
--
--   4. A thread's buyer label falls back to the account's username when nobody
--      set a display name, so a shop is never looking at a blank "A buyer".
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The buyer's label --------------------------------------------------------
-- One place decides what a shop sees as a name: the display name if the person
-- wrote one, otherwise the handle they signed up with.

create or replace function public.market_buyer_label(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif(a.display_name, ''),
    a.username,
    ''
  )
  from public.kuikar_accounts a
  where a.user_id = p_user
$$;

revoke execute on function public.market_buyer_label(uuid) from public, anon;
grant execute on function public.market_buyer_label(uuid) to authenticated, service_role;

-- 2. The buyer's door: every shop can be messaged ------------------------------

create or replace function public.market_chat_open(p_vendor uuid, p_listing uuid, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_chat uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to message a shop'
      using errcode = 'insufficient_privilege';
  end if;

  select c.id into v_chat
    from public.marketplace_chats c
   where c.vendor_id = p_vendor
     and c.buyer_user_id = v_uid
     and c.listing_id is not distinct from p_listing
   limit 1;
  if v_chat is not null then
    return v_chat;
  end if;

  begin
    insert into public.marketplace_chats (vendor_id, listing_id, listing_title, buyer_user_id, buyer_name)
    values (
      p_vendor,
      p_listing,
      left(coalesce(p_title, ''), 120),
      v_uid,
      coalesce(public.market_buyer_label(v_uid), '')
    )
    returning id into v_chat;
  exception when unique_violation then
    -- Two taps raced. The other one's thread is the answer either way.
    select c.id into v_chat
      from public.marketplace_chats c
     where c.vendor_id = p_vendor
       and c.buyer_user_id = v_uid
       and c.listing_id is not distinct from p_listing
     limit 1;
  end;
  return v_chat;
end
$$;

revoke execute on function public.market_chat_open(uuid, uuid, text) from public, anon;
grant execute on function public.market_chat_open(uuid, uuid, text) to authenticated, service_role;

-- 3. The shop's door: start the shop-wide thread about one of its orders -------
-- SECURITY DEFINER because the table has no insert policy at all (042), which
-- is what keeps both doors the only ways in. The caller must be the shop that
-- holds the order, and the buyer is taken from the order rather than from
-- anyone's argument.

create or replace function public.market_chat_open_order(p_order uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop  uuid := public.current_market_vendor_id();
  v_buyer uuid;
  v_vendor uuid;
  v_chat  uuid;
begin
  if v_shop is null then
    raise exception 'Sign in with the shop that holds this order'
      using errcode = 'insufficient_privilege';
  end if;

  select o.vendor_id, o.buyer_user_id into v_vendor, v_buyer
    from public.market_orders o
   where o.id = p_order
     and o.vendor_id = v_shop
   limit 1;
  if v_buyer is null then
    raise exception 'That order is not on your shop'
      using errcode = '42501';
  end if;

  select c.id into v_chat
    from public.marketplace_chats c
   where c.vendor_id = v_shop
     and c.buyer_user_id = v_buyer
     and c.listing_id is null
   limit 1;
  if v_chat is not null then
    return v_chat;
  end if;

  begin
    insert into public.marketplace_chats (vendor_id, listing_id, listing_title, buyer_user_id, buyer_name)
    values (v_shop, null, '', v_buyer, coalesce(public.market_buyer_label(v_buyer), ''))
    returning id into v_chat;
  exception when unique_violation then
    select c.id into v_chat
      from public.marketplace_chats c
     where c.vendor_id = v_shop
       and c.buyer_user_id = v_buyer
       and c.listing_id is null
     limit 1;
  end;
  return v_chat;
end
$$;

revoke execute on function public.market_chat_open_order(uuid) from public, anon;
grant execute on function public.market_chat_open_order(uuid) to authenticated, service_role;

comment on table public.marketplace_chats is
  'one buyer-to-shop thread; opened only by market_chat_open() (buyer side) or market_chat_open_order() (shop side)';

-- 4. An order no longer needs a buyer's number ---------------------------------

alter table public.market_orders
  alter column buyer_phone drop not null;

alter table public.market_orders
  alter column buyer_phone set default '';

comment on column public.market_orders.buyer_phone is
  'left empty: checkout stopped asking for a number, so the shop replies in chat';

commit;

-- Verification (after applying):
--
--   select column_name, is_nullable, column_default from information_schema.columns
--   where table_name = 'market_orders' and column_name = 'buyer_phone';
--
--   select proname, prosecdef from pg_proc
--   where proname in ('market_chat_open', 'market_chat_open_order', 'market_buyer_label');
--
-- The plan check is gone, so the function body must not name the plan:
--
--   select prosrc like '%market_vendor_plan%' as still_checks_plan
--   from pg_proc where proname = 'market_chat_open';
--
-- A shop must not be able to open a thread with a stranger through the order
-- door (a random uuid is refused) — proved from the browser, or with a
-- self-aborting rehearsal of the same shape 042 used.
