-- ============================================================================
-- 071_nav_places.sql
-- A place learns where it is, and the two public boards become one readable map.
--
-- Nav was sold as "find places, plan your route, follow turn-by-turn directions", and the database was
-- then read to see what that could be built on. The answer was: nothing. Measured on 2026-12-30 —
--
--   no column named lat/lng/lon/geo/coord/point anywhere in the schema (information_schema.columns scan);
--     every location column is free text
--   organizations: 4 rows, and `address` is empty on **4 of 4**
--   marketplace_vendors: 4 rows, all `status = 'approved'`, none hidden, none demo; `city` nullable text
--   job_employers: 2 rows, both `status = 'approved'` and both `is_demo = true`
--   marketplace_listings: **1 row**, city `ABUJA-MPAPE`; the listing status word is `live`, not `active`
--
-- So a map built on this data would be a map of one town and four names. What is missing is not more
-- listings — it is that no place on KuikAR has ever been allowed to hold a position. This migration adds
-- that, and nothing else: it writes no coordinates, because guessing where a shop is would put a false pin
-- on a stranger's journey.
--
-- Two tables, not three. A POS business keeps only `organizations.address`, and `organizations` has **no
-- anonymous read policy** (`org_select_own` is `authenticated` + `current_org_id()`), so a till's address
-- cannot be handed to a public board without inventing a visibility rule nobody asked for. A business that
-- wants to be found sells on Market, which is what the shop row is for. When the owner decides a till is
-- publicly listable, that is its own migration with its own policy — not a view quietly reading past one.
--
-- The pin is the opt-in. `latitude is null` means "not on the map", which is why the two sample companies
-- (`is_demo`) stay out of it without a special rule: nothing gave them a position. `pin_note` carries what
-- a coordinate cannot — how the place actually looks from the road. In Nigeria that is the address: "blue
-- gate opposite the pharmacy", "second junction, turn into the lane". It is free text on purpose and capped
-- so it cannot become a description paragraph.
--
-- `kuikar_nav_places` is one shape across the two boards, and it is created **with (security_invoker =
-- true)**. That clause is the whole point of the section: a plain view runs as its owner, and here the owner
-- is the role that applies migrations — so an ordinary view would read past row level security, which is
-- exactly the hole 069 had to close in three functions. With the clause, a caller of the view sees only the
-- rows the caller could already see on the table beneath, and the `status = 'approved'` filter is kept
-- anyway because the board's own rule says an unapproved shop is not public.
--
-- Server is Postgres 17.11, verified before writing this file (security_invoker needs 15+). No backfill:
-- there is nothing honest to backfill from, and `marketplace_listings.city` is one row of uppercase text.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. The position, on the two tables a public board already reads.
-- ---------------------------------------------------------------------------

alter table public.marketplace_vendors
    add column if not exists latitude double precision,
    add column if not exists longitude double precision,
    add column if not exists pin_note text;

alter table public.job_employers
    add column if not exists latitude double precision,
    add column if not exists longitude double precision,
    add column if not exists pin_note text;

comment on column public.marketplace_vendors.latitude is
    'Where the shop physically is, as WGS84 degrees. Null means the shop is not on any map.';
comment on column public.marketplace_vendors.longitude is
    'The other half of the position. Set with latitude, never alone.';
comment on column public.marketplace_vendors.pin_note is
    'How the place looks from the road, in the owner''s own words. Shown beside the pin, not instead of it.';
comment on column public.job_employers.latitude is
    'Where the company actually receives people. Null means vacancies are listed by city only, as before.';
comment on column public.job_employers.longitude is 'Set with latitude, never alone.';
comment on column public.job_employers.pin_note is 'How the place looks from the road.';

-- ---------------------------------------------------------------------------
-- 2. The rules the columns obey.
--
--    - both halves or neither. A latitude with no longitude is a bug that renders as a pin off the coast
--      of Africa (0, 0), which is the single worst failure a directions product can have: it is plausible,
--      it is far from everywhere, and it looks like data.
--    - the ranges are the coordinate system''s own, so a typo (91, -200) cannot be stored.
--    - pin_note is capped at 160 characters — long enough for "second gate after the filling station,
--      ask for Mama Nkechi", short enough to sit under a pin without pushing the map off the screen.
-- ---------------------------------------------------------------------------

alter table public.marketplace_vendors drop constraint if exists market_vendor_pin_shape;
alter table public.marketplace_vendors add constraint market_vendor_pin_shape check (
    (latitude is null) = (longitude is null)
    and (latitude is null or (latitude >= -90 and latitude <= 90))
    and (longitude is null or (longitude >= -180 and longitude <= 180))
    and (pin_note is null or char_length(pin_note) <= 160)
);

alter table public.job_employers drop constraint if exists job_employer_pin_shape;
alter table public.job_employers add constraint job_employer_pin_shape check (
    (latitude is null) = (longitude is null)
    and (latitude is null or (latitude >= -90 and latitude <= 90))
    and (longitude is null or (longitude >= -180 and longitude <= 180))
    and (pin_note is null or char_length(pin_note) <= 160)
);

-- ---------------------------------------------------------------------------
-- 3. The one query the finder makes is "the pinned ones", so index that and nothing else.
--    A partial index stays small now and does not have to be rewritten when the board grows.
-- ---------------------------------------------------------------------------

create index if not exists market_vendor_pinned
    on public.marketplace_vendors (latitude, longitude)
    where latitude is not null;

create index if not exists job_employer_pinned
    on public.job_employers (latitude, longitude)
    where latitude is not null;

-- ---------------------------------------------------------------------------
-- 4. One readable shape for both boards.
-- ---------------------------------------------------------------------------

create or replace view public.kuikar_nav_places
with (security_invoker = true)
as
select
    'market'::text as kind,
    v.id as place_id,
    v.shop_name as name,
    v.shop_slug as slug,
    v.city,
    v.state,
    v.pin_note,
    v.latitude,
    v.longitude,
    v.logo_url,
    'https://shop.kuikar.com/shop/' || v.shop_slug as board_url
from public.marketplace_vendors v
where v.status = 'approved'
    and v.latitude is not null
union all
select
    'jobs'::text,
    e.id,
    e.company_name,
    e.company_slug,
    e.city,
    e.state,
    e.pin_note,
    e.latitude,
    e.longitude,
    e.logo_url,
    'https://jobs.kuikar.com/company/' || e.company_slug
from public.job_employers e
where e.status = 'approved'
    and e.latitude is not null;

comment on view public.kuikar_nav_places is
    'Pinned places on the two public boards, in one shape. Reads as the caller, never as its owner.';

-- ---------------------------------------------------------------------------
-- 5. Grants. Supabase's default privileges hand a new view in the public schema to `public` and `anon`
--    before anyone decides that is right, so the set is revoked and then granted explicitly — the same
--    order 068 ended up having to fix on the members table.
--
--    Nothing is granted on the two tables, because a `security_invoker` view needs the caller to already
--    hold their SELECT, and this was measured rather than assumed: `anon` and `authenticated` both already
--    answer SELECT there, which is how the public boards work today. That same read found the two tables
--    carrying INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER to `anon` as well — row level security is
--    what stops those, and the grant matrix says something else. Narrowing it is its own migration, with
--    its own check of which board forms write straight from the browser, and it does not belong here.
-- ---------------------------------------------------------------------------

revoke all on public.kuikar_nav_places from public, anon, authenticated;
grant select on public.kuikar_nav_places to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Verification. Run after applying; every answer is expected, not hoped for.
--
--   select table_name, column_name, data_type from information_schema.columns
--     where table_schema = 'public' and column_name in ('latitude','longitude','pin_note')
--     order by table_name, column_name;                                  -- 6 rows, 2 tables
--
--   select conname from pg_constraint where conname in
--     ('market_vendor_pin_shape','job_employer_pin_shape');              -- 2 rows
--
--   select relname, relrowsecurity from pg_class where relname in
--     ('marketplace_vendors','job_employers');                           -- both true
--
--   select count(*) from public.kuikar_nav_places;                       -- 0 (nothing is pinned yet)
--
--   -- a plain view would read past RLS; this one must not:
--   select viewdefinition from pg_views where viewname = 'kuikar_nav_places';
--
--   -- the both-or-neither rule, which must be refused:
--   --   update public.marketplace_vendors set latitude = 9.06 where status = 'approved';
--   --   21000: new row for relation "marketplace_vendors" violates check constraint "market_vendor_pin_shape"
-- ---------------------------------------------------------------------------

-- Rollback, if this ever has to come back out:
--   drop view if exists public.kuikar_nav_places;
--   drop index if exists public.market_vendor_pinned;
--   drop index if exists public.job_employer_pinned;
--   alter table public.marketplace_vendors drop constraint if exists market_vendor_pin_shape;
--   alter table public.job_employers drop constraint if exists job_employer_pin_shape;
--   alter table public.marketplace_vendors drop column if exists latitude, drop column if exists longitude, drop column if exists pin_note;
--   alter table public.job_employers drop column if exists latitude, drop column if exists longitude, drop column if exists pin_note;

commit;
