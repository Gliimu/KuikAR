-- ============================================================================
-- 029_market_orders.sql
-- One item, one stock: a shop's inventory can be put on the global market, a
-- buyer with a KuIKAR account orders it, and the shop fulfils it with a pickup
-- or a delivery. Payment is settled between buyer and seller (cash on
-- delivery, a bank transfer with the receipt attached, or a Paystack payment
-- credited to the seller); KuikAR records the order, never the money.
--
-- Stock is subtracted when the order is placed and put back when it is
-- cancelled, so two buyers cannot walk away with the same last unit. A
-- completed order also writes a sales row into the business's POS ledger, so
-- the shop's analytics count what the market sold.
--
-- Run in the Supabase SQL Editor. Safe to re-run.
-- ============================================================================

begin;

-- 1. What an inventory item is willing to sell online ------------------------
-- stock null means "not counted" (a service, or a shop that does not track
-- units); sell_online is the switch that publishes the item as a listing.

alter table public.items
  add column if not exists stock integer check (stock is null or stock >= 0),
  add column if not exists sell_online boolean not null default false,
  add column if not exists online_description text;

comment on column public.items.stock is
  'Units left. Null means the shop does not count units; an online order refuses a counted item at zero.';
comment on column public.items.sell_online is
  'When true, a linked live listing is kept on the global market.';

-- 2. A listing that is really an inventory item ------------------------------

alter table public.marketplace_listings
  add column if not exists inventory_item_id uuid references public.items(id) on delete set null;

create unique index if not exists marketplace_listings_inventory_key
  on public.marketplace_listings (inventory_item_id)
  where inventory_item_id is not null;

-- 3. The shop's switch in the public directory -------------------------------
-- A shop with one live listing is shown on pos.kuikar.com by default; this is
-- the one control a shop has to step out of that list.

alter table public.marketplace_vendors
  add column if not exists hide_from_directory boolean not null default false;

-- 4. Orders ------------------------------------------------------------------

create table if not exists public.market_orders (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique,
  vendor_id          uuid not null references public.marketplace_vendors(id) on delete restrict,
  organization_id    uuid references public.organizations(id) on delete set null,
  buyer_user_id      uuid not null references auth.users(id) on delete cascade,
  buyer_name         text not null,
  buyer_phone        text not null,
  buyer_email        text,
  fulfilment         text not null default 'delivery'
                     check (fulfilment in ('delivery', 'pickup')),
  address            text,
  city               text,
  state              text,
  delivery_note      text,
  payment_method     text not null default 'on_delivery'
                     check (payment_method in ('on_delivery', 'transfer', 'paystack')),
  payment_status     text not null default 'unpaid'
                     check (payment_status in ('unpaid', 'receipt_sent', 'paid', 'refunded')),
  transfer_receipt_url text,
  status             text not null default 'placed'
                     check (status in ('placed', 'confirmed', 'ready', 'completed', 'cancelled')),
  subtotal           numeric(12,2) not null default 0,
  note               text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists market_orders_vendor_idx
  on public.market_orders (vendor_id, created_at desc);
create index if not exists market_orders_buyer_idx
  on public.market_orders (buyer_user_id, created_at desc);

create table if not exists public.market_order_items (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.market_orders(id) on delete cascade,
  listing_id  uuid references public.marketplace_listings(id) on delete set null,
  item_id     uuid references public.items(id) on delete set null,
  title       text not null,
  price       numeric(12,2) not null,
  quantity    integer not null check (quantity between 1 and 99),
  image_url   text
);

create index if not exists market_order_items_order_idx
  on public.market_order_items (order_id);

-- 5. Stock moves, atomically ------------------------------------------------
-- Both are service-role only: a browser never moves stock directly, the
-- backend decides after it has priced the order and checked the listing.

create or replace function public.market_take_stock(p_item uuid, p_qty int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_qty is null or p_qty < 1 then
    return false;
  end if;
  update public.items
     set stock = stock - p_qty
   where id = p_item
     and stock is not null
     and stock >= p_qty;
  -- An uncounted item (stock null) is always take-able.
  if not found then
    return exists (select 1 from public.items where id = p_item and stock is null);
  end if;
  return true;
end;
$$;

create or replace function public.market_return_stock(p_item uuid, p_qty int)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_qty is null or p_qty < 1 then
    return;
  end if;
  update public.items
     set stock = stock + p_qty
   where id = p_item
     and stock is not null;
end;
$$;

revoke execute on function public.market_take_stock(uuid, int) from public, anon, authenticated;
revoke execute on function public.market_return_stock(uuid, int) from public, anon, authenticated;
grant execute on function public.market_take_stock(uuid, int) to service_role;
grant execute on function public.market_return_stock(uuid, int) to service_role;

-- A sale rung up at the till subtracts the same counted stock as an online
-- order, so the shelf and the board can never disagree. The caller is the
-- terminal's own session; only its organization's rows can move, and a sale
-- never pushes a count below zero.
create or replace function public.pos_take_stock(p_lines jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  line record;
  org uuid := public.current_org_id();
begin
  if org is null then
    return;
  end if;
  for line in
    select * from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_id uuid, quantity int)
  loop
    if line.item_id is null or line.quantity is null or line.quantity < 1 then
      continue;
    end if;
    update public.items
       set stock = greatest(stock - line.quantity, 0)
     where id = line.item_id
       and organization_id = org
       and stock is not null;
  end loop;
end;
$$;

revoke execute on function public.pos_take_stock(jsonb) from public, anon;
grant execute on function public.pos_take_stock(jsonb) to authenticated;

-- 6. Who may read and change an order ---------------------------------------
-- Orders are written by the backend (service role). A buyer reads their own;
-- a shop reads and updates the orders placed with it. Nothing else is open.

alter table public.market_orders enable row level security;

drop policy if exists market_orders_read_buyer on public.market_orders;
create policy market_orders_read_buyer on public.market_orders
  for select to authenticated using (buyer_user_id = (select auth.uid()));

drop policy if exists market_orders_read_vendor on public.market_orders;
create policy market_orders_read_vendor on public.market_orders
  for select to authenticated using (vendor_id = public.current_market_vendor_id());

drop policy if exists market_orders_update_vendor on public.market_orders;
create policy market_orders_update_vendor on public.market_orders
  for update to authenticated
  using (vendor_id = public.current_market_vendor_id())
  with check (vendor_id = public.current_market_vendor_id());

alter table public.market_order_items enable row level security;

drop policy if exists market_order_items_read on public.market_order_items;
create policy market_order_items_read on public.market_order_items
  for select to authenticated using (
    exists (
      select 1 from public.market_orders o
       where o.id = order_id
         and (o.buyer_user_id = (select auth.uid()) or o.vendor_id = public.current_market_vendor_id())
    )
  );

-- 7. Transfer receipts -------------------------------------------------------
-- A buyer who pays by transfer photographs the receipt and attaches it. The
-- file lives under market-receipts/<their user id>/ in the public bucket the
-- shop already uses; only that person may upload into that folder.

drop policy if exists market_receipts_insert on storage.objects;
create policy market_receipts_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'market-receipts'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

commit;

-- Verification:
--   select column_name from information_schema.columns
--     where table_name = 'items' and column_name in ('stock', 'sell_online', 'online_description');
--   select to_regclass('public.market_orders'), to_regclass('public.market_order_items');
--   select public.market_take_stock(null, 1);   -- expect false, never an error
