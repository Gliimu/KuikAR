-- ============================================================================
-- 015_marketplace.sql
-- The KuikAR Marketplace at shop.kuikar.com: anyone can apply for a shop, an
-- approved vendor posts goods or services, and buyers send enquiries. Nothing
-- is paid inside the marketplace yet, so there are no money columns and no
-- rent — space is free while the board is being filled.
--
-- Run in the Supabase SQL Editor. Safe to re-run.
-- ============================================================================

begin;

-- 1. Categories the console can edit ----------------------------------------

create table if not exists public.marketplace_categories (
  id         int generated always as identity primary key,
  slug       text not null unique,
  name       text not null,
  sort_order int not null default 0,
  active     boolean not null default true
);

insert into public.marketplace_categories (slug, name, sort_order) values
  ('phones-gadgets',      'Phones & gadgets',        1),
  ('computers',           'Computers & electronics', 2),
  ('home-appliances',     'Home appliances',         3),
  ('fashion-beauty',      'Fashion & beauty',        4),
  ('food-drinks',         'Food & drinks',           5),
  ('building-materials',  'Building materials',      6),
  ('auto-transport',      'Auto & transport',        7),
  ('office-supplies',     'Office & shop supplies',  8),
  ('farming-agriculture', 'Farming & agriculture',   9),
  ('industrial',          'Industrial equipment',   10),
  ('health-medical',      'Health & medical',       11),
  ('baby-kids',           'Baby & kids',            12),
  ('services',            'Services',               13),
  ('other',               'Something else',         14)
on conflict (slug) do nothing;

-- 2. Vendors: the shops that rent space -------------------------------------
-- user_id is the Supabase account the vendor signs in with, created by the
-- application route (it lives in its own @kuikarvendor.app namespace, so a
-- marketplace vendor can never be mistaken for a business member).
-- status is the trust switch: only an approved shop appears on the board.

create table if not exists public.marketplace_vendors (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid unique,
  shop_slug   text not null unique,
  username    text not null,
  shop_name   text not null,
  owner_name  text not null,
  phone       text not null,
  email       text,
  city        text,
  state       text not null,
  category    text,
  description text not null default '',
  logo_url    text,
  status      text not null default 'pending'
              check (status in ('pending', 'approved', 'rejected', 'suspended')),
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists marketplace_vendors_status_idx
  on public.marketplace_vendors (status, created_at desc);

-- 3. Listings ---------------------------------------------------------------
-- An approved vendor posts freely, so a new listing is live at once; KuikAR
-- takes it down by setting status = 'removed'.

create table if not exists public.marketplace_listings (
  id          uuid primary key default gen_random_uuid(),
  vendor_id   uuid not null references public.marketplace_vendors(id) on delete cascade,
  category_id int  references public.marketplace_categories(id) on delete set null,
  title       text not null check (char_length(title) between 3 and 120),
  description text not null default '' check (char_length(description) <= 4000),
  kind        text not null default 'goods' check (kind in ('goods', 'service')),
  condition   text check (condition in ('new', 'used', 'refurbished', 'any')),
  price_type  text not null default 'fixed' check (price_type in ('fixed', 'negotiable', 'on_request')),
  price       numeric(14,2) check (price is null or price >= 0),
  city        text,
  state       text,
  images      jsonb not null default '[]'::jsonb,
  status      text not null default 'live' check (status in ('live', 'sold', 'removed')),
  views       int not null default 0 check (views >= 0),
  created_at  timestamptz not null default now()
);

create index if not exists marketplace_listings_browse_idx
  on public.marketplace_listings (status, created_at desc);
create index if not exists marketplace_listings_category_idx
  on public.marketplace_listings (category_id) where status = 'live';
create index if not exists marketplace_listings_vendor_idx
  on public.marketplace_listings (vendor_id);

-- 4. Enquiries: what a buyer leaves on a listing -----------------------------
-- There is deliberately no insert policy here. The public form posts to the
-- backend, which rate limits it per address; the database stays shut to anon.

create table if not exists public.marketplace_enquiries (
  id            uuid primary key default gen_random_uuid(),
  listing_id    uuid references public.marketplace_listings(id) on delete set null,
  vendor_id     uuid not null references public.marketplace_vendors(id) on delete cascade,
  buyer_name    text not null check (char_length(buyer_name) between 1 and 80),
  buyer_contact text not null check (char_length(buyer_contact) between 3 and 120),
  message       text not null default '' check (char_length(message) <= 2000),
  status        text not null default 'new' check (status in ('new', 'read', 'closed')),
  vendor_reply  text not null default '',
  created_at    timestamptz not null default now()
);

create index if not exists marketplace_enquiries_vendor_idx
  on public.marketplace_enquiries (vendor_id, created_at desc);

-- 5. Who is calling ----------------------------------------------------------
-- SECURITY DEFINER so a policy on marketplace_listings can look the caller's
-- shop up without recursing into marketplace_vendors' own RLS. The backend
-- signs in with the service role and has no auth.uid(), so both come back null
-- and its policies pass as "not a vendor".

create or replace function public.current_market_vendor_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.marketplace_vendors where user_id = auth.uid()
$$;

create or replace function public.current_market_vendor_approved()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select status = 'approved' from public.marketplace_vendors where user_id = auth.uid()),
    false
  )
$$;

-- An anon is allowed to call both helpers, because a policy on a public table
-- is evaluated for every caller: without the grant, a buyer's browse query
-- would fail with a permission error instead of simply matching no shop.
-- auth.uid() is null for anon, so both can only ever answer null / false.

revoke execute on function public.current_market_vendor_id() from public;
revoke execute on function public.current_market_vendor_approved() from public;
grant execute on function public.current_market_vendor_id() to anon, authenticated, service_role;
grant execute on function public.current_market_vendor_approved() to anon, authenticated, service_role;

-- 6. A shop cannot approve itself -------------------------------------------
-- Same shape as org_branding_guard (013): only a signed-in vendor is restricted,
-- so the backend and the platform console pass straight through.

create or replace function public.guard_market_vendor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_shop uuid;
begin
  select public.current_market_vendor_id() into caller_shop;
  if caller_shop is null then
    return new;
  end if;

  if new.status is distinct from old.status
     or new.user_id is distinct from old.user_id
     or new.shop_slug is distinct from old.shop_slug then
    raise exception 'Only KuikAR can change a shop''s approval'
      using errcode = '42501';
  end if;

  return new;
end
$$;

revoke execute on function public.guard_market_vendor() from public, anon;
grant execute on function public.guard_market_vendor() to authenticated;

drop trigger if exists market_vendor_guard on public.marketplace_vendors;
create trigger market_vendor_guard
  before update on public.marketplace_vendors
  for each row
  execute function public.guard_market_vendor();

-- 7. Policies ----------------------------------------------------------------

alter table public.marketplace_categories enable row level security;

create policy market_categories_read on public.marketplace_categories
  for select using (active);

alter table public.marketplace_vendors enable row level security;

-- The board only ever shows approved shops; a vendor also sees their own row,
-- whatever its status, so a pending shop can read its own application back.
create policy market_vendors_read on public.marketplace_vendors
  for select using (
    status = 'approved'
    or user_id = (select auth.uid())
  );

create policy market_vendors_update_own on public.marketplace_vendors
  for update using (user_id = (select auth.uid()));

alter table public.marketplace_listings enable row level security;

-- Live listings are public; a vendor also sees their own sold and taken-down
-- rows so their dashboard matches what buyers see.
create policy market_listings_read on public.marketplace_listings
  for select using (
    status = 'live'
    or vendor_id = public.current_market_vendor_id()
  );

create policy market_listings_insert_own on public.marketplace_listings
  for insert to authenticated with check (
    public.current_market_vendor_approved()
    and vendor_id = public.current_market_vendor_id()
  );

create policy market_listings_update_own on public.marketplace_listings
  for update to authenticated
  using (vendor_id = public.current_market_vendor_id())
  with check (vendor_id = public.current_market_vendor_id());

create policy market_listings_delete_own on public.marketplace_listings
  for delete to authenticated using (vendor_id = public.current_market_vendor_id());

alter table public.marketplace_enquiries enable row level security;

create policy market_enquiries_read_own on public.marketplace_enquiries
  for select to authenticated using (vendor_id = public.current_market_vendor_id());

create policy market_enquiries_update_own on public.marketplace_enquiries
  for update to authenticated
  using (vendor_id = public.current_market_vendor_id())
  with check (vendor_id = public.current_market_vendor_id());

-- 8. Vendor pictures ---------------------------------------------------------
-- The item_images bucket is already public, so a buyer needs no policy to read
-- a photo. Writing is gated: a vendor may only put files under
-- market/<their own shop id>/.

create policy market_images_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'market'
    and (storage.foldername(name))[2] = public.current_market_vendor_id()::text
    and public.current_market_vendor_approved()
  );

create policy market_images_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'market'
    and (storage.foldername(name))[2] = public.current_market_vendor_id()::text
  );

commit;

-- Verification:
--   select slug, name, active from public.marketplace_categories order by sort_order;
--   select conname from pg_trigger where tgname = 'market_vendor_guard';
--   select tablename, policyname, cmd from pg_policies
--     where tablename like 'marketplace_%' order by 1, 2;
--   select policyname, cmd from pg_policies
--     where schemaname = 'storage' and policyname like 'market_%' order by 1;
--   select public.current_market_vendor_approved();   -- expect false with no session
