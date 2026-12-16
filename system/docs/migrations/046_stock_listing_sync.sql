-- 046: a counted item's stock decides whether its listing is on the board.
--
-- POS inventory and the Market board share one shelf: publishing a row links a
-- marketplace_listings row to the item through inventory_item_id, and every
-- sale — at the till or on the board — moves the same items.stock count
-- (029_market_orders.sql). Until now nothing told the board when that shelf
-- emptied: a sold-out listing stayed live, still wearing its Buy now button,
-- and every order failed until a person marked it sold by hand.
--
-- One rule, watched in the database itself so every path obeys it:
--   stock reaches 0          → the linked listing is marked sold. It leaves
--                              the board; the shop keeps its card and still
--                              reads "sold out for now" on the POS directory.
--   stock comes back above 0 → a listing marked sold for being empty returns
--                              to the board, room in the 20-live cap
--                              permitting (the same promise the cap trigger
--                              makes, restated here so a restock can never
--                              error a stock save).
--   a deliberate takedown ('removed') is never overridden — put it back by hand
--   uncounted items (stock null) are never touched: the board cannot know
--                              when an uncounted shelf empties, so the seller
--                              still marks those sold by hand
--
-- Marked sold is the shop's own word for "this one is done for now"; taken
-- down is deliberate. This rule only ever moves a listing between live and
-- sold.
--
-- security definer: the status is written because stock moved, not because
-- the person at the till owns the shop — an attendant updating items could
-- never pass market_listings_update_own (015). The 20-live cap trigger still
-- runs on the write and passes through for a caller with no shop session, so
-- the count guard below is what actually holds the limit.

create or replace function public.items_stock_listing_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Uncounted items, and updates that do not actually move the count (the
  -- till clamps at zero, so a sale on an empty shelf rewrites the same 0),
  -- change nothing.
  if new.stock is null or new.stock is not distinct from old.stock then
    return null;
  end if;

  if new.stock = 0 then
    update public.marketplace_listings
       set status = 'sold'
     where inventory_item_id = new.id
       and status = 'live';
  else
    update public.marketplace_listings l
       set status = 'live'
     where l.inventory_item_id = new.id
       and l.status = 'sold'
       and (select count(*) from public.marketplace_listings x
             where x.vendor_id = l.vendor_id
               and x.status = 'live') < 20;
  end if;
  return null;
end;
$$;

-- Never called directly; the trigger mechanism needs no execute privilege at
-- event time, only the creator needed it here.
revoke execute on function public.items_stock_listing_sync() from public, anon, authenticated;

drop trigger if exists items_stock_listing_sync on public.items;
create trigger items_stock_listing_sync
  after update of stock on public.items
  for each row
  execute function public.items_stock_listing_sync();

-- Verification:
--   select tgname, tgenabled from pg_trigger
--    where tgrelid = 'public.items'::regclass and not tgisinternal;
--   -- a rolled-back rehearsal against the real linked item (changes nothing):
--   begin;
--   select i.id, i.name, i.stock, l.id as listing_id, l.status
--     from public.items i
--     join public.marketplace_listings l on l.inventory_item_id = i.id;
--   update public.items set stock = coalesce(stock, 0) + 1 where id = '<item id>';
--   select status from public.marketplace_listings where inventory_item_id = '<item id>';
--   rollback;
