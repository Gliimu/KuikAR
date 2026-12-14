-- ============================================================================
-- 042_market_chat.sql
--
-- The third Pro shop feature: chat between a signed-in buyer and a shop.
-- The plan copy on /dashboard/plan promises it and 038's header named it;
-- this file is the schema it lands on. The number 041 stays reserved for the
-- shared-cookie revocation (task #239) named in the handoff notes.
--
-- The rules this file puts in the database:
--
--   A thread belongs to one buyer and one shop, and optionally to one listing.
--     The listing is a snapshot (id + title), NOT a foreign key: a deleted
--     listing must neither delete the conversation nor bend the uniqueness of
--     "one thread per buyer per shop", which a set-null would do.
--
--   Only a Pro shop can be messaged. The one door that opens a thread is
--     public.market_chat_open(), which asks market_vendor_plan (038). There is
--     deliberately no insert policy on the table, so the browser cannot open a
--     thread any other way. A thread that already exists stays readable and
--     writable if the shop lapses: cutting a buyer off mid-deal would be a
--     worse deal than the one being sold.
--
--   Only the two parties read a thread or its messages, and each side may only
--     write messages wearing its own name on them.
--
--   A sender is capped at twelve messages a minute by a trigger. Chat is free
--     of charge once the shop is Pro, so the cap is spam control, not billing.
--
--   Seen marks are the only update a party may make to a thread, enforced with
--     column grants the same way 038 keeps the plan out of the browser's hands.
--
-- No backend endpoint exists for chat: signed-in readers and writers go
-- through PostgREST under these policies, which is how the vendor dashboard
-- already writes listings.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The thread ---------------------------------------------------------------
create table if not exists public.marketplace_chats (
  id              uuid primary key default gen_random_uuid(),
  vendor_id       uuid not null references public.marketplace_vendors (id) on delete cascade,
  -- snapshot, not a reference: see the header. Nullable = a question about the
  -- shop itself rather than about one thing on the shelf.
  listing_id      uuid,
  listing_title   text not null default '' check (char_length(listing_title) <= 120),
  buyer_user_id   uuid not null references auth.users (id) on delete cascade,
  buyer_name      text not null default '' check (char_length(buyer_name) <= 80),
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  buyer_seen_at   timestamptz,
  vendor_seen_at  timestamptz
);

comment on table public.marketplace_chats is
  'one buyer-to-shop thread; opened only by market_chat_open(), which requires a Pro shop';

create index if not exists marketplace_chats_vendor_idx
  on public.marketplace_chats (vendor_id, last_message_at desc);
create index if not exists marketplace_chats_buyer_idx
  on public.marketplace_chats (buyer_user_id, last_message_at desc);

-- One thread per buyer per listing, and one shop-wide thread per buyer. Two
-- partial indexes rather than one unique constraint because a null listing_id
-- would otherwise repeat (Postgres treats nulls as distinct in unique keys).
create unique index if not exists marketplace_chats_shop_uq
  on public.marketplace_chats (vendor_id, buyer_user_id)
  where listing_id is null;
create unique index if not exists marketplace_chats_listing_uq
  on public.marketplace_chats (vendor_id, buyer_user_id, listing_id)
  where listing_id is not null;

-- 2. The messages -------------------------------------------------------------
create table if not exists public.marketplace_chat_messages (
  id              uuid primary key default gen_random_uuid(),
  chat_id         uuid not null references public.marketplace_chats (id) on delete cascade,
  sender          text not null check (sender in ('buyer', 'vendor')),
  sender_user_id  uuid not null references auth.users (id) on delete cascade,
  body            text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at      timestamptz not null default now()
);

create index if not exists marketplace_chat_messages_chat_idx
  on public.marketplace_chat_messages (chat_id, created_at);

-- 3. The one door that opens a thread ----------------------------------------
-- SECURITY DEFINER for two reasons: the Pro answer comes from
-- market_vendor_plan (revoked from browsers), and the thread row is written
-- even though no insert policy exists on the table. The buyer is always
-- auth.uid() — never an argument.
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
  if public.market_vendor_plan(p_vendor) <> 'pro' then
    raise exception 'Shop chat is a Pro feature'
      using errcode = 'check_violation',
            hint = 'Leave a buyer enquiry instead; the shop can still reach you.';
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
      coalesce((select a.display_name from public.kuikar_accounts a where a.user_id = v_uid), '')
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

-- 4. Every message moves the thread and counts the minute --------------------
create or replace function public.marketplace_chat_message_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*)
        from public.marketplace_chat_messages m
       where m.sender_user_id = new.sender_user_id
         and m.created_at > now() - interval '1 minute') >= 12 then
    raise exception 'Slow down — twelve messages a minute is the ceiling'
      using errcode = 'check_violation';
  end if;
  update public.marketplace_chats
     set last_message_at = greatest(last_message_at, now())
   where id = new.chat_id;
  return new;
end
$$;

drop trigger if exists market_chat_message_stamp on public.marketplace_chat_messages;
create trigger market_chat_message_stamp
  before insert on public.marketplace_chat_messages
  for each row execute function public.marketplace_chat_message_stamp();

-- 5. Row-level security -------------------------------------------------------
alter table public.marketplace_chats enable row level security;
alter table public.marketplace_chat_messages enable row level security;

drop policy if exists market_chats_party on public.marketplace_chats;
create policy market_chats_party on public.marketplace_chats
  for select to authenticated
  using (
    buyer_user_id = (select auth.uid())
    or vendor_id = (select public.current_market_vendor_id())
  );

-- Seen marks only: the column grants below make every other column untouchable
-- from a browser, so a buyer cannot rewrite the shop a thread hangs on.
drop policy if exists market_chats_seen on public.marketplace_chats;
create policy market_chats_seen on public.marketplace_chats
  for update to authenticated
  using (
    buyer_user_id = (select auth.uid())
    or vendor_id = (select public.current_market_vendor_id())
  )
  with check (
    buyer_user_id = (select auth.uid())
    or vendor_id = (select public.current_market_vendor_id())
  );

revoke update on public.marketplace_chats from anon, authenticated;
grant update (buyer_seen_at, vendor_seen_at) on public.marketplace_chats to authenticated;

-- A message row is immutable once written: no update or delete policy exists.
drop policy if exists market_chat_messages_party on public.marketplace_chat_messages;
create policy market_chat_messages_party on public.marketplace_chat_messages
  for select to authenticated
  using (exists (
    select 1
      from public.marketplace_chats c
     where c.id = chat_id
       and (
         c.buyer_user_id = (select auth.uid())
         or c.vendor_id = (select public.current_market_vendor_id())
       )
  ));

-- Each side may only speak as itself: the sender word and the thread's party
-- must agree, or a shop could write "vendor" messages into someone else's
-- thread and a buyer could impersonate a reply.
drop policy if exists market_chat_messages_send on public.marketplace_chat_messages;
create policy market_chat_messages_send on public.marketplace_chat_messages
  for insert to authenticated
  with check (
    sender_user_id = (select auth.uid())
    and exists (
      select 1
        from public.marketplace_chats c
       where c.id = chat_id
         and (
           (c.buyer_user_id = (select auth.uid()) and sender = 'buyer')
           or (c.vendor_id = (select public.current_market_vendor_id()) and sender = 'vendor')
         )
    )
  );

commit;

-- Verification (after applying):
--
--   select table_name from information_schema.tables
--   where table_schema = 'public'
--     and table_name in ('marketplace_chats', 'marketplace_chat_messages');
--
-- Behaviour, proved with one self-aborting DO block (no credential, nothing
-- left behind). A free shop must refuse a thread; a browser must not be able
-- to insert one directly; the policies must be present:
--
--   do $$
--   declare v uuid; probe text;
--   begin
--     select id into v from public.marketplace_vendors
--      where public.market_vendor_plan(id) = 'free' limit 1;
--     begin
--       perform public.market_chat_open(v, null, 'probe');
--       probe := 'OPENED(BAD)';
--     exception when insufficient_privilege then
--       probe := 'refused-anonymous(ok)';
--     when check_violation then
--       probe := 'refused-free(ok)';
--     end;
--     raise exception 'PROBE chat open: %', probe;
--   end $$;
--
-- Then signed in as a buyer against a Pro shop (plan='pro', expiry future),
-- market_chat_open must return one id on both calls, a second listing must
-- return a second id, and a 13th message in a minute must be refused.
--
-- Rollback:
--   drop trigger if exists market_chat_message_stamp on public.marketplace_chat_messages;
--   drop function if exists public.marketplace_chat_message_stamp();
--   drop function if exists public.market_chat_open(uuid, uuid, text);
--   drop table if exists public.marketplace_chat_messages;
--   drop table if exists public.marketplace_chats;
