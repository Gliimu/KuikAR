-- 074_nav_landmarks.sql
-- A place KuikAR itself is sure of, kept apart from a shop's own claim about its door.
--
-- The map at nav.kuikar.com draws two kinds of point and, until now, only had room for one. 071 gave a shop and a
-- company `latitude` / `longitude` — a *claim*: the owner's own hand on their own door, which KuikAR has no way to
-- verify and says so out loud on the board. A landmark is the other kind: a place nobody has to claim because
-- everybody uses it — the filling station, the bank, the gate a rider is told to look for. Measured on
-- 2026-12-30, OpenStreetMap holds none of those around Mpape (two named places within six kilometres, and no
-- Chicken Republic, First Bank or Zenith Bank anywhere near it), so waiting for the map to acquire them is waiting,
-- not solving. This is the shelf KuikAR's own people put the missing ones on.
--
-- Three things this table is designed to keep straight:
--
--   1. It is not a shop. `kind` has no value that could be mistaken for one, there is no `vendor_id` and no link
--      to a business — a landmark sells nothing, so nothing about it can be read as an advertisement. The map
--      draws it in its own ink for the same reason.
--   2. It is not guessed. The rule the pin picker already states on the shop's own card is the rule here: a point
--      comes from a person's hand on the map or from OpenStreetMap's own answer, never from a suburb centroid
--      inferred out of typed words. `seeded_by` records whose hand, so a bad point has a name behind it and a way
--      to be corrected.
--   3. It is not writable from a browser. Section 2 below leaves `anon` and `authenticated` with SELECT and
--      nothing else, which is the condition 073 spent a whole migration reaching for the rest of the schema.
--      Supabase's default privileges hand a new table five privileges to both roles, so this file has to take
--      them back rather than assume 073 did it — 073 walks the tables that exist the day it runs, and a table
--      created the day after it is a fresh piece of that legacy.
--
-- Deliberately not here:
--   * Verifying a landmark against a registry. There is none for Nigerian business addresses that KuikAR can reach
--     for free; a point placed by a named person and correctable by one is the honest ceiling right now.
--   * Crowdsourcing. Anyone may *see* the layer; placing a point stays with the platform console, because an
--     open editor in a product whose whole map promise is "this is where the door actually is" trades a real
--     benefit for a plausible one.
--   * A cap per town or a review queue. At the size this starts — a handful of places an owner noticed were
--     missing — a queue is ceremony. The day seeding becomes a flood, that is the decision to make.

begin;

create table if not exists public.nav_landmarks (
    id          uuid primary key default gen_random_uuid(),
    name        text not null,
    kind        text not null default 'landmark',
    note        text,
    town        text,
    state       text,
    latitude    double precision not null,
    longitude   double precision not null,
    -- The console identifies an admin by their auth user id (`platform_admins.user_id`), so that is the row this
    -- points at — `kuikar_accounts` is the hub's own table and a platform admin need not have a row in it.
    seeded_by   uuid references auth.users(id) on delete set null,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    constraint nav_landmarks_name_shape
        check (btrim(name) <> '' and char_length(btrim(name)) between 2 and 120),
    constraint nav_landmarks_note_shape
        check (note is null or char_length(btrim(coalesce(note, ''))) <= 200),
    -- A short list, and every value something a rider would recognise as a kind of place rather than a brand.
    constraint nav_landmarks_kind_check
        check (kind in ('bank', 'fuel', 'market', 'hospital', 'clinic', 'school', 'pharmacy',
                        'estate', 'landmark', 'government', 'transport')),
    -- Coordinates the map can actually draw.
    constraint nav_landmarks_lat_check check (latitude >= -90 and latitude <= 90),
    constraint nav_landmarks_lng_check check (longitude >= -180 and longitude <= 180),
    -- The one guard that pays for itself on a hand-placed point: a fat-fingered zero sends a Abuja bank into the
    -- Atlantic and the map shows it there, happily, because nothing else objects. KuikAR serves Nigeria, and
    -- Nav's own search door already restricts to countrycodes=ng, so a point outside this box is not a landmark
    -- in a place the product works — it is a mistake. `state`/`town` stay free text on purpose: the state a place
    -- is in is said differently by different people, and a list would only teach seeders to pick the wrong one.
    constraint nav_landmarks_in_nigeria
        check (latitude between 3.5 and 14.0 and longitude between 2.5 and 15.0),
    -- The same name at the same spot is one place. Two spellings of it are two rows, and that is a human
    -- judgement made in the console rather than something a constraint can decide.
    constraint nav_landmarks_one_point_per_name unique (name, latitude, longitude)
);

-- Bounding-box reads are the only query the map makes: "what is inside the box the visitor is looking at",
-- answered in /api/nav/places for every visit.
create index if not exists nav_landmarks_point_idx on public.nav_landmarks (latitude, longitude);
create index if not exists nav_landmarks_kind_idx on public.nav_landmarks (kind);

comment on table public.nav_landmarks is
  'Places KuikAR itself placed on the map, so a landmark missing from OpenStreetMap is still findable — a filling '
  'station, a bank, a gate. A shop''s own pin lives on marketplace_vendors instead and means something different: '
  'that is the owner''s claim about their door, this is a KuikAR statement about a place. Read by '
  '/api/nav/places and /api/nav/search, which print both layers; written only from the platform console.';
comment on column public.nav_landmarks.kind is
  'What sort of place it is, from a short list a rider would recognise. Never a brand — the brand goes in the name.';
comment on column public.nav_landmarks.seeded_by is
  'Whose hand put the point here. Not shown to visitors; it is how a wrong pin can be traced and fixed.';
comment on column public.nav_landmarks.latitude is
  'Placed by a person on the map or taken from OpenStreetMap''s own answer — never inferred from a typed address. '
  '074 bounds it to Nigeria because a point outside that box on a hand-entered row is a slip, not a place.';

-- 2. The reach of the table, stated rather than inherited.
--
--    SELECT for both browser roles, because the public map is the point of the layer and it answers anonymous
--    visitors. No INSERT/UPDATE/DELETE: Nav's own doors already prove a browser can reach this data, and a
--    landmark is not something the public edits.
revoke all on public.nav_landmarks from anon;
revoke all on public.nav_landmarks from authenticated;
revoke all on public.nav_landmarks from public;
grant select on public.nav_landmarks to anon;
grant select on public.nav_landmarks to authenticated;

--    Row security on, with one read policy and no write policy at all, so the grants above and the policies agree
--    the way 073 made the rest of the schema agree: what a role may do is decided once, in one place.
alter table public.nav_landmarks enable row level security;

create policy nav_landmarks_read on public.nav_landmarks
    for select to anon, authenticated
    using (true);

comment on policy nav_landmarks_read on public.nav_landmarks is
  'SELECT for anyone: the layer exists to be seen on nav.kuikar.com, which is a public page. There is no write '
  'policy, and neither browser role holds a write privilege — seeding goes through the platform console as '
  'service_role.';

commit;

-- ─── Verification ───────────────────────────────────────────────────────────────
-- Safe reads, run after the apply:
--
--   -- Shape, guards and the point index all present:
--   select column_name, data_type from information_schema.columns
--    where table_schema = 'public' and table_name = 'nav_landmarks' order by ordinal_position;
--   select conname, contype from pg_constraint where conrelid = 'public.nav_landmarks'::regclass order by conname;
--
--   -- Exactly what 074 intends: a browser may read, and may do nothing else.
--   select grantee, privilege_type from information_schema.role_table_grants
--    where table_schema = 'public' and table_name = 'nav_landmarks' order by grantee, privilege_type;
--   --   expect: anon -> SELECT, authenticated -> SELECT, plus service_role and postgres.
--   select polname, polcmd, (select array_agg(r.rolname) from pg_roles r where r.oid = any (p.polroles))
--     from pg_policy p where polrelid = 'public.nav_landmarks'::regclass;
--   --   expect: one row, 'nav_landmarks_read', polcmd = 'r' (SELECT).
--
-- ─── Rollback ───────────────────────────────────────────────────────────────────
--   drop table if exists public.nav_landmarks;
--   -- The layer has no other object depending on it: no column on another table, no function, no trigger. Dropping
--   -- it returns /api/nav/places to answering with shop pins alone, which is what it did before 074.
