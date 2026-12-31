-- 075_ship_waybills.sql
-- The shop's own delivery desk: a parcel, whose bike it is on, and a ledger of where it got to.
--
-- kuikar.com/delivery has told visitors for months that Delivery will "book a rider or a van, follow the drop, and
-- keep every delivery on record". Those three clauses are what this file has to be able to support — and it is
-- deliberately not the thing a logistics company runs. KuikAR owns no bike, employs no rider, undertakes no hour of
-- arrival and insures nothing. A shop across town already sends its own boy on a bike, or calls a rider it knows;
-- what it has never had is a waybill. So that is what is built here: the paper, and the trail behind it.
--
-- Three things this file is designed to keep straight:
--
--   1. It records a delivery, it does not perform one. That is why there is no fee column and no promise column.
--      A delivery charge is the shop's to set and KuikAR does not price it — `getBill()` in the backend is the only
--      arithmetic in this product, and a second place that computes money is how a customer ends up billed twice.
--      `collect_amount` is the other half of the same honesty: it is the cash a rider is told to bring back, which
--      this desk counts and never moves. No wallet, no payout, no settlement row.
--   2. A status means a person said it. There is no live position column here, and no gate that could accept one,
--      because a rider has no login and KuikAR has no reason to pretend otherwise. "Delivered" is somebody at the
--      shop tapping the card after the rider reports back — the same ceiling a courier's own office works at, stated
--      rather than dressed up. Coordinates follow the rule 071 and 074 already set: a hand on the map, or Nav's own
--      answer, never a suburb guessed out of typed words.
--   3. A waybill belongs to a place, and there are two kinds of place. A till business and a shop on the board are
--      not the same row and neither has to be the other — a shop can exist without a business, a business without a
--      shop — so a delivery hangs off whichever one sent it, exactly the way 068 models membership. Every read the
--      desk makes is inside one place, so the two keys never mix in a query.
--
-- Deliberately not here:
--   * Rider accounts. A rider is a name and a phone number the shop already knows. Giving riders a login is a
--     different product with a different trust problem, and would be the third identity in this schema.
--   * A per-drop price, a distance-derived quote, or an arrival promise stored as a column. Nav answers an ETA when
--      asked, from the road as it is at that moment; writing one down as a commitment is how KuikAR invents a number
--      and then has to defend it.
--   * Coverage zones, a fleet, vehicle capacity, an insured value. Every one of those is a promise about goods
--     KuikAR is not carrying.
--   * Anything that moves cash. A COD tally is a shop's own record of what is owed back to it.
--   * A cap on open waybills per plan. Delivery is free for every shop; the day it needs a price, it goes through
--     `getBill()` like everything else, not through a limit invented in a column.

begin;

-- ─── 1. The riders a shop knows ──────────────────────────────────────────────────
--
-- Not a fleet register. It is the list a shop picks from when it sends something out, so the same three names
-- survive being typed into every new waybill and a parcel is not left addressed to "the bike guy".
create table if not exists public.ship_riders (
    id          uuid primary key default gen_random_uuid(),
    org_id      uuid references public.organizations (id) on delete cascade,
    vendor_id   uuid references public.marketplace_vendors (id) on delete cascade,
    name        text not null,
    -- A rider's number is on the waybill for one reason: to call them. It is never printed on the public tracking
    -- page, which is a door with a field list rather than a table a stranger can select.
    phone       text,
    -- The short list a shop actually distinguishes between, plus `other` for a person with no vehicle. No plate
    -- number and no capacity: this is a name to pick, not a vehicle to dispatch.
    kind        text not null default 'bike',
    note        text,
    active      boolean not null default true,
    created_by  uuid references auth.users (id) on delete set null,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    constraint ship_riders_one_place
        check ((org_id is null) <> (vendor_id is null)),
    constraint ship_riders_name_shape
        check (char_length(btrim(name)) between 2 and 80),
    constraint ship_riders_kind_check
        check (kind in ('bike', 'van', 'truck', 'other')),
    -- Loose on purpose: what a Nigerian mobile number is written like varies more than it is dialled differently,
    -- and a picker that rejects a valid number teaches people to write "080test". Digits first, then dialling
    -- punctuation, and a length that cannot swallow a sentence.
    constraint ship_riders_phone_shape
        check (phone is null or phone ~ '^\+?[0-9][0-9 ()\-]{6,19}$'),
    constraint ship_riders_note_shape
        check (note is null or char_length(btrim(coalesce(note, ''))) <= 200)
);

create index if not exists ship_riders_place_idx on public.ship_riders (org_id, vendor_id, active);

-- The slip this table actually produces is the same rider entered twice from two tabs. Two riders who share a name
-- are normal, so the number is part of the identity. This is an index on expressions rather than a unique constraint
-- for two reasons: exactly one of the two place columns is null on every row, so a constraint across them would
-- match nothing, and a number is the same number written with or without a space.
create unique index if not exists ship_riders_one_person_idx on public.ship_riders (
    coalesce(org_id, vendor_id), lower(btrim(name)), regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g')
);

comment on table public.ship_riders is
  'The riders a shop sends its own goods with, kept so a waybill names a person rather than retyping one. Not a '
  'fleet: KuikAR hires nobody, and a rider has no login and gives no status of their own. Read and written by the '
  'desk at ship.kuikar.com through /api/ship/* as service_role.';
comment on column public.ship_riders.phone is
  'For calling the rider. Deliberately absent from the public tracking page, which returns a fixed field list.';

-- ─── 2. The waybill ─────────────────────────────────────────────────────────────
--
-- One row is one parcel going from one door to another. `code` is what the customer is given and what
-- ship.kuikar.com/<CODE> opens — same shape as the RP- codes Records already prints, because a code that has to be
-- read over the phone should look like the one they already have on a receipt.
create table if not exists public.ship_waybills (
    id               uuid primary key default gen_random_uuid(),
    code             text not null unique check (code ~ '^SD-[0-9A-F]{8}$'),
    org_id           uuid references public.organizations (id) on delete cascade,
    vendor_id        uuid references public.marketplace_vendors (id) on delete cascade,
    -- Set when the parcel came out of an order on the board, so the desk and the order agree about what is on its
    -- way. Null when a shop sends something that was never ordered there — a replacement, a spare, a gift.
    -- This is also where the proof lives: 062 already seals an `order_handover` record on the order itself, which
    -- reads "what a buyer ordered, and how it leaves the shop". The desk therefore holds no proof column of its own —
    -- a second seal for the same handover would be two digests for one fact, and a waybill on its own is a row in a
    -- database rather than a paper anybody was handed, which is what Records exists to attest.
    market_order_id  uuid references public.market_orders (id) on delete set null,

    goods            text not null,
    pieces           integer not null default 1,

    pickup_place     text not null,
    pickup_latitude  double precision not null,
    pickup_longitude double precision not null,
    drop_place       text not null,
    drop_latitude    double precision not null,
    drop_longitude   double precision not null,
    -- The "gate 4, call when you arrive" line. Shown to the person holding the code, so it is short.
    drop_note        text,

    receiver_name    text not null,
    receiver_phone   text not null,

    rider_id         uuid references public.ship_riders (id) on delete set null,
    -- The name as it read the day the parcel went out. A rider renamed next month must not rewrite a delivery that
    -- already happened, which is why this is a snapshot and not only a foreign key. Records does the same with
    -- names for the same reason.
    rider_name       text,
    rider_kind       text,

    -- The status the board reads. This is a cache of the newest event in section 3, written in the same statement as
    -- that event by the desk's own door — the ledger is the record, this column is the fast answer to "where is it".
    status           text not null default 'booked',
    status_at        timestamptz not null default now(),

    -- Cash the rider is asked to bring back. Tracked and counted, never moved by KuikAR: no wallet, no payout.
    collect_amount   numeric(14,2),

    created_by       uuid references auth.users (id) on delete set null,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now(),

    constraint ship_waybills_one_place
        check ((org_id is null) <> (vendor_id is null)),

    constraint ship_waybills_goods_shape
        check (char_length(btrim(goods)) between 2 and 160),
    constraint ship_waybills_pieces_range
        check (pieces between 1 and 99),
    constraint ship_waybills_place_shape
        check (char_length(btrim(pickup_place)) between 2 and 160
               and char_length(btrim(drop_place)) between 2 and 160),
    constraint ship_waybills_receiver_shape
        check (char_length(btrim(receiver_name)) between 2 and 80
               and receiver_phone ~ '^\+?[0-9][0-9 ()\-]{6,19}$'),
    constraint ship_waybills_drop_note_shape
        check (drop_note is null or char_length(btrim(coalesce(drop_note, ''))) <= 200),

    -- Coordinates the map can draw, bounded to the country the product works in — the same box 074 states for a
    -- landmark, because a hand-entered zero that puts a drop in the Atlantic is a slip, and nothing else objects.
    constraint ship_waybills_pickup_coord
        check (pickup_latitude between 3.5 and 14.0 and pickup_longitude between 2.5 and 15.0),
    constraint ship_waybills_drop_coord
        check (drop_latitude between 3.5 and 14.0 and drop_longitude between 2.5 and 15.0),
    -- A parcel that leaves and arrives at the pin the shop just dropped is a mistap, and a board full of them hides
    -- the real ones. Only the identical pin is refused: a drop 100 metres away in the same plaza is a delivery people
    -- really pay for, and a minimum distance would be KuikAR inventing how far a delivery has to be.
    constraint ship_waybills_not_the_same_pin
        check (pickup_latitude <> drop_latitude or pickup_longitude <> drop_longitude),

    -- The public tracking page prints the three short labels above. A phone number has no business being inside a
    -- place name or a goods line, and the page is open to anyone holding the code — so a run of seven digits is
    -- refused here rather than trusted to a field list. The receiver's number lives in its own column, which the
    -- door never prints. This is also why `drop_note` is outside the guard: "gate 4, call 0803..." is a sentence a
    -- customer needs, and it is not a label.
    constraint ship_waybills_labels_hold_no_number
        check (goods !~ '[0-9]{7,}' and pickup_place !~ '[0-9]{7,}' and drop_place !~ '[0-9]{7,}'),

    constraint ship_waybills_status_check
        check (status in ('booked', 'assigned', 'picked_up', 'arrived', 'delivered', 'failed', 'cancelled')),
    constraint ship_waybills_collect_amount_range
        check (collect_amount is null or (collect_amount >= 0 and collect_amount < 100000000)),
    constraint ship_waybills_rider_name_shape
        check (rider_name is null or char_length(btrim(rider_name)) <= 80),
    constraint ship_waybills_rider_kind_check
        check (rider_kind is null or rider_kind in ('bike', 'van', 'truck', 'other')),
    -- A booked waybill has nobody on it yet. Not a rule about the world — a rule about the desk, which would
    -- otherwise let a card show "Assigned: Musa" while the ledger holds no assignment.
    constraint ship_waybills_booked_has_no_rider
        check (status <> 'booked' or rider_id is null)
);

-- The two reads this table serves: a place's own board ("what is out there, newest first"), and a code a stranger
-- is typing in. The unique on `code` already answers the second one.
create index if not exists ship_waybills_place_recent_idx on public.ship_waybills (org_id, vendor_id, created_at desc);
create index if not exists ship_waybills_place_open_idx on public.ship_waybills (org_id, vendor_id, status);

comment on table public.ship_waybills is
  'One parcel from one door to another, booked by a shop for itself. KuikAR does not carry it, price it, insure it '
  'or promise when it lands — the desk keeps the waybill and the trail, and the shop keeps the riders. The board '
  'reads `status`; public.ship_waybill_events is what actually happened. Written only through /api/ship/* as '
  'service_role, never by a browser.';
comment on column public.ship_waybills.code is
  'What the customer is given, and the address ship.kuikar.com/<CODE> opens. Same shape as Records'' RP- codes: '
  'minted from md5 because it names a delivery, it does not guard one.';
comment on column public.ship_waybills.status is
  'The newest event, cached for the board and written in the same statement as that event. A status exists because '
  'a person at the shop said so — there is no rider login and no live position, and no column here could take one.';
comment on column public.ship_waybills.collect_amount is
  'Cash on delivery: what the rider is told to bring back. Counted for the shop''s own tally and never moved, held '
  'or settled by KuikAR.';
comment on column public.ship_waybills.rider_name is
  'Snapshot, not a join. Renaming a rider next month must not rewrite a delivery that already happened.';

-- Once a delivery is closed its details are evidence: the goods line, the two places, the amount to collect. The
-- tracking page will have shown them, and the order the parcel came out of may already carry a sealed handover
-- record against those words. The status is deliberately
-- not frozen — a mis-tapped "delivered" is answered by the next event, and a ledger that cannot be corrected is a
-- ledger people start keeping twice.
create or replace function public.ship_waybill_content_freeze() returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
    if old.status in ('delivered', 'failed', 'cancelled') then
        if (old.goods, old.pieces, old.pickup_place, old.pickup_latitude, old.pickup_longitude,
            old.drop_place, old.drop_latitude, old.drop_longitude, old.drop_note,
            old.receiver_name, old.receiver_phone, old.collect_amount)
        is not distinct from
           (new.goods, new.pieces, new.pickup_place, new.pickup_latitude, new.pickup_longitude,
            new.drop_place, new.drop_latitude, new.drop_longitude, new.drop_note,
            new.receiver_name, new.receiver_phone, new.collect_amount)
        then
            return new;
        end if;
        raise exception 'A closed delivery keeps its details: waybill % is %', old.code, old.status
            using hint = 'Append an event to the ledger instead. The words a delivery was proved against stay as they were.';
    end if;
    return new;
end;
$fn$;

drop trigger if exists ship_waybills_sealed on public.ship_waybills;
create trigger ship_waybills_sealed
    before update on public.ship_waybills
    for each row execute function public.ship_waybill_content_freeze();

comment on function public.ship_waybill_content_freeze() is
  'Refuses a rewrite of the goods, the places, the receiver or the collect amount on a delivered, failed or '
  'cancelled waybill. Status changes pass through it untouched — the ledger is the history, and a mistake there is '
  'answered by the next row rather than stranded.';

-- ─── 3. The trail ───────────────────────────────────────────────────────────────
--
-- Append-only, and the shape of it is Records': a wrong entry is answered by a new row, never by editing one. The
-- public page shows this list to the person holding the code — "picked up at 10:14, arrived at 11:02" — which is
-- the clause "follow the drop" actually promised.
create table if not exists public.ship_waybill_events (
    id             uuid primary key default gen_random_uuid(),
    waybill_id     uuid not null references public.ship_waybills (id) on delete restrict,
    -- The same words the board prints, so a timeline is read from one column and cannot disagree with the card.
    kind           text not null,
    -- Where the event was said to happen, as a place name. Free text because a rider says "the filling station",
    -- and `note` is what the shop adds for itself: "customer paid by transfer, not cash".
    place          text,
    note           text,
    -- Whose hand typed it. There is no rider identity to record, so this is the only name attached to an event —
    -- the same reason 074 keeps `seeded_by`.
    actor_user_id  uuid references auth.users (id) on delete set null,
    created_at     timestamptz not null default now(),
    constraint ship_events_kind_check
        check (kind in ('booked', 'assigned', 'picked_up', 'arrived', 'delivered', 'failed', 'cancelled', 'note')),
    constraint ship_events_place_shape
        check (place is null or char_length(btrim(place)) <= 120),
    constraint ship_events_note_shape
        check (note is null or char_length(btrim(coalesce(note, ''))) <= 200),
    -- The timeline is public to whoever holds the code, so the same rule as the labels above: no number inside a
    -- place name. A note may hold one — the door prints notes to the desk, not to the street.
    constraint ship_events_place_holds_no_number
        check (place is null or place !~ '[0-9]{7,}')
);

create index if not exists ship_events_waybill_idx on public.ship_waybill_events (waybill_id, created_at);

comment on table public.ship_waybill_events is
  'Everything said about a delivery, in the order it was said. Append-only: a mistake gets a '
  '''note'' row rather than an edit, which is the same rule Records and the sales corrections ledger already keep. '
  'The public tracking page renders this list — kinds and place names, never notes. The reference back to the '
  'waybill is RESTRICT, and since every waybill gets a ''booked'' event the moment it exists, that is what makes a '
  'booked delivery impossible to erase: the desk cancels one, it does not delete it.';
comment on column public.ship_waybill_events.actor_user_id is
  'Whose hand typed the event. A rider has no login, so this is always somebody at the shop or at KuikAR.';

-- ─── 4. The reach of these three tables, stated rather than inherited ────────────
--
-- Unlike the landmark layer, nothing here is readable from a browser. A waybill carries a receiver's name, their
-- number and the address a stranger can walk to, and the tracking page is open to anyone with a code. That is a
-- door conversation, not a grant: /api/ship/track returns a fixed field list — status, the timeline, the two place
-- names, what to collect — and holds back the number. So both browser roles lose every privilege on all three
-- tables, including SELECT.
revoke all on public.ship_riders from anon;
revoke all on public.ship_riders from authenticated;
revoke all on public.ship_riders from public;
revoke all on public.ship_waybills from anon;
revoke all on public.ship_waybills from authenticated;
revoke all on public.ship_waybills from public;
revoke all on public.ship_waybill_events from anon;
revoke all on public.ship_waybill_events from authenticated;
revoke all on public.ship_waybill_events from public;

--    Restated for service_role rather than left to the defaults, which is the condition 073 spent a migration
--    reaching for the rest of the schema: what a role may do is decided once, here.
grant select, insert, update, delete on public.ship_riders to service_role;
grant select, insert, update, delete on public.ship_waybills to service_role;
grant select, insert on public.ship_waybill_events to service_role;

--    The ledger then loses the two it must never have, from the one role that can otherwise reach it. Append-only
--    is not a comment here: the desk cannot update or delete an event even with the service key in hand. Undoing a
--    wrong event is a new event, which is the only way a trail stays a trail.
revoke update, delete on public.ship_waybill_events from service_role;

alter table public.ship_riders enable row level security;
alter table public.ship_waybills enable row level security;
alter table public.ship_waybill_events enable row level security;

--    One policy per table, for service_role alone, with the same shape for reads and writes. RLS does not bind the
--    table owner and service_role is normally exempt anyway; stating the policy is what keeps these tables working
--    if that exemption ever changes, and keeps "who may see a waybill" answerable from this file.
create policy ship_riders_service on public.ship_riders
    for all to service_role
    using (true) with check (true);

create policy ship_waybills_service on public.ship_waybills
    for all to service_role
    using (true) with check (true);

create policy ship_events_service on public.ship_waybill_events
    for insert to service_role
    with check (true);

comment on policy ship_events_service on public.ship_waybill_events is
  'INSERT for service_role, and nothing else on this table for anybody: no SELECT policy exists because the desk '
  'reads the trail through /api/ship/*, and no update or delete privilege exists because the trail is append-only.';

commit;

-- ─── Verification ───────────────────────────────────────────────────────────────
-- Safe reads, run after the apply:
--
--   -- Shape and every named guard present:
--   select column_name, data_type from information_schema.columns
--    where table_schema = 'public' and table_name = 'ship_waybills' order by ordinal_position;
--   select conname, contype from pg_constraint
--    where conrelid = 'public.ship_waybills'::regclass order by conname;
--
--   -- The browser roles hold nothing at all, and the ledger cannot be rewritten by the key that writes it:
--   select table_name, grantee, privilege_type from information_schema.role_table_grants
--    where table_schema = 'public' and table_name in ('ship_riders','ship_waybills','ship_waybill_events')
--    order by table_name, grantee, privilege_type;
--   --   expect: no rows for anon or authenticated; service_role full on the first two, SELECT+INSERT on the ledger.
--
--   -- The freeze, without touching a real row: the insert passes, the rewrite raises, nothing is left behind.
--   begin;
--   insert into public.ship_waybills (code, org_id, goods, pickup_place, pickup_latitude, pickup_longitude,
--     drop_place, drop_latitude, drop_longitude, receiver_name, receiver_phone, status)
--     select 'SD-0000DEAD', (select id from public.organizations order by id limit 1), 'test parcel', 'A', 9.07, 7.49,
--            'B', 9.08, 7.50, 'Test Person', '08030000000', 'delivered';
--   update public.ship_waybills set goods = 'rewritten' where code = 'SD-0000DEAD';   -- expect: it raises
--   rollback;
--   -- (A code made of hex digits, because the column will not hold the word TEST.)
--
--   -- And that an event cannot be edited even as the key the doors use:
--   select has_table_privilege('service_role', 'public.ship_waybill_events', 'UPDATE');  -- expect: false
--
-- ─── Rollback ───────────────────────────────────────────────────────────────────
--   drop trigger if exists ship_waybills_sealed on public.ship_waybills;
--   drop function if exists public.ship_waybill_content_freeze();
--   drop table if exists public.ship_waybill_events;
--   drop table if exists public.ship_waybills;
--   drop table if exists public.ship_riders;
--   -- Nothing outside these three rows of schema depends on them: `market_order_id` points *at* market_orders, not
--   -- the other way round, and the order keeps its own seal whether the desk exists or not. Dropping them takes the
--   -- desk back to not existing, which is where kuikar.com/delivery still says it is.
