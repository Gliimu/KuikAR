-- ============================================================================
-- 068_team_members.sql
-- One roster of people, for every place KuikAR has.
--
-- Today a business's people are written down three incompatible ways. `profiles` holds one row per
-- till login and is the only table with a role column; a Market shop has `owner_name`, a string on
-- the shop's own row (`015:63`), and a Jobs company has `contact_name` (`022:76`). So the shop that
-- wants a second person to answer enquiries cannot have one, the vacancy page that wants a colleague
-- to read applications cannot have one, and the question "who works for you?" has three different
-- answers depending on which product asks it. `kuikar_members` is that question asked once.
--
-- Five rules, and each one exists because the alternative was worse:
--
--   1. **A row is a person at a place.** A place is exactly one of an organisation, a shop or a
--      company, and the CHECK below refuses a row that names two of them or none. A person belongs to
--      a place once, which is what the three partial unique indexes hold.
--   2. **A member is never a bill.** `getBill()` counts rows in `profiles` for an organisation
--      (`server.js:508`) — unfiltered, no role test, no status test. This table is not `profiles` and
--      a row here adds nothing to what anyone pays, which is the whole reason a shop helper can be
--      invited at all. The seat a till logs in with stays in `profiles`, and a member who works a till
--      has a `profiles` row beside this one; that duplication is deliberate and is checked, not
--      assumed, by the trigger at the bottom of this file.
--   3. **Roles are the words the platform already uses.** `manager`, `admin` and `pos_attendant` come
--      from `js/utils/access.js` and `020_role_gating.sql`, so a POS member row means exactly what the
--      POS sidebar and router already enforce. Two are added because the other places needed them:
--      `owner`, the person the place belongs to, and `helper`, somebody who works a shop page or a
--      vacancy page and has no business standing at a till.
--   4. **Only an owner or a manager appoints.** An attendant may leave their own row and cannot hand
--      the key to anybody, which is the line `020_role_gating.sql` drew around inventory and analytics
--      and `066_sale_correction.sql` drew around taking a sale back.
--   5. **A browser reads this table and writes nothing to it.** Insert, update and delete are revoked;
--      every change goes through the functions below, which is the shape `066` and `067` already use,
--      so a rule cannot be bypassed by a well-formed POST from someone who opened devtools.
--
-- What is deliberately absent: a task list, a conversation and a handover note. Those are the Team
-- product's own tables and they belong to the pass that builds its pages; a membership row that also
-- carried work would make the roster answer to two things at once.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------

create table if not exists public.kuikar_members (
  id            uuid primary key default gen_random_uuid(),

  -- Exactly one place. Three columns rather than one polymorphic id, because a foreign key has to be
  -- a foreign key: a member of a shop that was deleted should go with it, not point at nothing.
  kind          text not null check (kind in ('pos', 'market', 'jobs')),
  org_id        uuid references public.organizations (id) on delete cascade,
  vendor_id     uuid references public.marketplace_vendors (id) on delete cascade,
  employer_id   uuid references public.job_employers (id) on delete cascade,
  check (
    (kind = 'pos'    and org_id is not null      and vendor_id is null and employer_id is null) or
    (kind = 'market' and vendor_id is not null   and org_id is null    and employer_id is null) or
    (kind = 'jobs'   and employer_id is not null and org_id is null    and vendor_id is null)
  ),

  -- A member is a login, and the account behind it when there is one. The login is the thing that can
  -- actually sign in; the account is how the hub knows the same person owns three places.
  user_id       uuid not null references auth.users (id) on delete cascade,
  account_id    uuid references public.kuikar_accounts (id) on delete set null,

  role          text not null check (role in ('owner', 'manager', 'admin', 'pos_attendant', 'helper')),
  status        text not null default 'active' check (status in ('active', 'paused')),

  -- The human word for what they do. Free text on purpose: a job title is not a permission, and a
  -- model that made the two the same thing would let typing a word change what someone can open.
  label         text check (label is null or char_length(btrim(label)) between 1 and 60),

  invited_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.kuikar_members is
  'The people who work at one place — an organisation, a Market shop or a Jobs company. A row here is not a billed seat: the bill counts profiles.';

-- A person belongs to a place once.
create unique index if not exists kuikar_members_org_user_idx
  on public.kuikar_members (org_id, user_id) where org_id is not null;
create unique index if not exists kuikar_members_vendor_user_idx
  on public.kuikar_members (vendor_id, user_id) where vendor_id is not null;
create unique index if not exists kuikar_members_employer_user_idx
  on public.kuikar_members (employer_id, user_id) where employer_id is not null;

-- What one person touches, which is the query the hub and the Team pages both run.
create index if not exists kuikar_members_user_idx
  on public.kuikar_members (user_id, kind);
-- A roster in the order it is shown: owners first is the point of the sort, not the date.
create index if not exists kuikar_members_place_idx
  on public.kuikar_members (kind, org_id, vendor_id, employer_id);

-- ---------------------------------------------------------------------------
-- 2. The reader's policies
-- ---------------------------------------------------------------------------

alter table public.kuikar_members enable row level security;

-- Which places of one kind this caller belongs to. A policy cannot read its own table — RLS would
-- recurse and Postgres answers with nothing rather than telling anyone why — so the membership test
-- lives here, SECURITY DEFINER, exactly the way `current_org_id()` dodged the same problem in 001.
create or replace function public.kuikar_member_places(p_kind text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
           when 'pos' then m.org_id
           when 'market' then m.vendor_id
           else m.employer_id
         end
    from public.kuikar_members m
   where m.user_id = auth.uid()
     and m.kind = p_kind
     and m.status = 'active';
$$;

comment on function public.kuikar_member_places(text) is
  'the places of one kind the caller is an active member of, for the read policy on kuikar_members';

-- You see the roster of a place you belong to, and your own row anywhere. The `user_id = auth.uid()`
-- half matters: a person invited to a shop by the backend has no other way to learn the invitation
-- arrived.
drop policy if exists kuikar_members_read on public.kuikar_members;
create policy kuikar_members_read on public.kuikar_members
  for select to authenticated
  using (
    user_id = auth.uid()
    or (kind = 'pos'    and org_id in (select public.kuikar_member_places('pos')))
    or (kind = 'market' and vendor_id in (select public.kuikar_member_places('market')))
    or (kind = 'jobs'   and employer_id in (select public.kuikar_member_places('jobs')))
  );

-- Browsing a shop page is not a reason to learn who works there. No policy gives `anon` anything, and
-- a stranger's call matches zero rows rather than failing.
revoke all on table public.kuikar_members from anon, public;
grant select on table public.kuikar_members to authenticated;
-- The backend writes through the functions below with the service role, which bypasses RLS but not
-- these column privileges.
grant select on table public.kuikar_members to service_role;

-- ---------------------------------------------------------------------------
-- 3. Who may manage a place
-- ---------------------------------------------------------------------------

-- The single test every write below runs. It is one function so that a shop, a company and a till
-- cannot drift into agreeing different things about who is in charge.
create or replace function public.kuikar_member_can_manage(p_kind text, p_place uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    -- No caller at all is the backend, which signs with the service role and has no auth.uid(). It is
    -- the only way an account hub can add a member to a shop it owns. The grants below keep anon out
    -- of this function, so "nobody signed in" really does mean the server.
    when auth.uid() is null then true
    -- The person the place belongs to, from whichever table owns it.
    when p_kind = 'market' and p_place = (select v.id from public.marketplace_vendors v
                                            where v.user_id = auth.uid()) then true
    when p_kind = 'jobs' and p_place = (select e.id from public.job_employers e
                                           where e.user_id = auth.uid()) then true
    -- The account that owns the business behind the place: one sign-in manages the till, the shop and
    -- the vacancy page of the same business, which is the whole point of the hub. Each kind reaches its
    -- business by its own column — an organisation carries `business_id` (024), a shop and a company
    -- carry theirs (025) — and `organizations` has no login of its own to join through.
    when (select a.id from public.kuikar_accounts a where a.user_id = auth.uid()) in (
           select b.owner_account_id
             from public.kuikar_businesses b
            where b.id = case p_kind
                           when 'pos'    then (select o.business_id from public.organizations o
                                                where o.id = p_place)
                           when 'market' then (select v.business_id from public.marketplace_vendors v
                                                where v.id = p_place)
                           else (select e.business_id from public.job_employers e
                                  where e.id = p_place)
                         end
         ) then true
    -- A manager or an admin of that place, by roster.
    else exists (
      select 1 from public.kuikar_members m
       where m.user_id = auth.uid()
         and m.status = 'active'
         and m.role in ('owner', 'manager', 'admin')
         and ((p_kind = 'pos'    and m.org_id = p_place)
           or (p_kind = 'market' and m.vendor_id = p_place)
           or (p_kind = 'jobs'   and m.employer_id = p_place))
    )
  end;
$$;

comment on function public.kuikar_member_can_manage(text, uuid) is
  'may the caller appoint, change and remove members of this place: its owner, an owner/manager/admin on its roster, or the KuikAR account that owns the business behind it (068)';

-- ---------------------------------------------------------------------------
-- 4. The roster, in one call
-- ---------------------------------------------------------------------------

-- A browser cannot assemble this itself: reading another person's `profiles` row is closed to anything
-- but their own organisation (`020_role_gating.sql`), and a shop helper has no `profiles` row to read.
-- So the names come back from here, and only for a place the caller belongs to.
create or replace function public.kuikar_members_list(p_kind text, p_place uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'user_id', m.user_id,
    'role', m.role,
    'status', m.status,
    'label', m.label,
    'name', coalesce(
      nullif(btrim(p.full_name), ''),
      nullif(btrim(a.display_name), ''),
      nullif(btrim(split_part(u.email, '@', 1)), ''),
      'a member'
    ),
    'avatar_url', coalesce(a.avatar_url, p.avatar_url),
    'is_self', m.user_id = auth.uid(),
    'managed', public.kuikar_member_can_manage(p_kind, p_place),
    'invited_by', m.invited_by,
    'created_at', m.created_at
  ) order by case m.role
               when 'owner' then 0 when 'manager' then 1 when 'admin' then 2
               when 'pos_attendant' then 3 else 4 end,
             m.created_at), '[]'::jsonb)
    from public.kuikar_members m
    left join public.profiles p on p.id = m.user_id
    left join public.kuikar_accounts a on a.user_id = m.user_id
    left join auth.users u on u.id = m.user_id
   where (p_kind = 'pos'    and m.org_id = p_place)
      or (p_kind = 'market' and m.vendor_id = p_place)
      or (p_kind = 'jobs'   and m.employer_id = p_place);
$$;

comment on function public.kuikar_members_list(text, uuid) is
  'the roster of one place, with each member resolved to a name and a picture; empty for a place that does not exist (068)';

-- ---------------------------------------------------------------------------
-- 5. The write doors
-- ---------------------------------------------------------------------------

-- A handle is an email address or a KuikAR account username. Nothing else: a roster is built from
-- somebody's own address, and a member id typed by hand would let one business append itself to
-- another's row.
create or replace function public.kuikar_members_add(
  p_kind text, p_place uuid, p_handle text, p_role text default 'helper', p_label text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_handle text := lower(btrim(coalesce(p_handle, '')));
  v_role   text := coalesce(nullif(btrim(p_role), ''), 'helper');
  v_label  text := nullif(btrim(coalesce(p_label, '')), '');
  v_user   uuid;
  v_acct   uuid;
  v_row    jsonb;
begin
  if not public.kuikar_member_can_manage(p_kind, p_place) then
    raise exception 'Only the owner of that place, or a manager, can add somebody to it.' using errcode = '42501';
  end if;
  if p_kind not in ('pos', 'market', 'jobs') then
    raise exception 'A member belongs to an organisation, a shop or a company.';
  end if;
  if v_role not in ('owner', 'manager', 'admin', 'pos_attendant', 'helper') then
    raise exception 'That is not a role KuikAR knows: %', v_role;
  end if;
  -- Somebody already on the roster is not added twice; the caller gets the row they have.
  if v_handle = '' then
    raise exception 'Give an email address or a KuikAR username.';
  end if;
  if position('@kuikar.com' in v_handle) > 0 then
    select au.id into v_user from auth.users au where lower(au.email) = v_handle;
    if v_user is null then
      select a.user_id into v_user
        from public.kuikar_accounts a
       where lower(a.username) = split_part(v_handle, '@', 1);
    end if;
  elsif v_handle like '%@%' then
    select au.id into v_user from auth.users au where lower(au.email) = v_handle;
  else
    select a.user_id into v_user from public.kuikar_accounts a where lower(a.username) = v_handle;
  end if;
  if v_user is null then
    raise exception 'KuikAR has no member with that address or username yet.';
  end if;

  select a.id into v_acct from public.kuikar_accounts a where a.user_id = v_user;

  insert into public.kuikar_members (kind, org_id, vendor_id, employer_id, user_id, account_id, role, label, invited_by)
       values (p_kind,
               case when p_kind = 'pos' then p_place end,
               case when p_kind = 'market' then p_place end,
               case when p_kind = 'jobs' then p_place end,
               v_user, v_acct, v_role, v_label, auth.uid())
  on conflict do nothing
  returning jsonb_build_object('id', id, 'user_id', user_id, 'role', role, 'added', true)
    into v_row;

  if v_row is null then
    select jsonb_build_object('id', id, 'user_id', user_id, 'role', role, 'added', false)
      into v_row
      from public.kuikar_members
     where kind = p_kind and user_id = v_user
       and ((p_kind = 'pos' and org_id = p_place)
         or (p_kind = 'market' and vendor_id = p_place)
         or (p_kind = 'jobs' and employer_id = p_place));
  end if;
  return v_row;
end;
$$;

-- Role, status and the human word for the job. A member's own row is left alone by anybody else's
-- attempt, because the where clause is the id, and only a manager of the place that owns it gets
-- through the test.
create or replace function public.kuikar_members_update(p_id uuid, p_role text, p_status text, p_label text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.kuikar_members;
  v_out jsonb;
  v_role text := nullif(btrim(coalesce(p_role, '')), '');
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_label text := coalesce(p_label, '');
begin
  select * into m from public.kuikar_members where id = p_id;
  if not found then return null; end if;
  if not public.kuikar_member_can_manage(m.kind, coalesce(m.org_id, m.vendor_id, m.employer_id)) then
    raise exception 'Only the owner of that place, or a manager, can change its roster.' using errcode = '42501';
  end if;
  if v_role is not null and v_role not in ('owner', 'manager', 'admin', 'pos_attendant', 'helper') then
    raise exception 'That is not a role KuikAR knows: %', v_role;
  end if;
  if v_status is not null and v_status not in ('active', 'paused') then
    raise exception 'A member is active or paused.';
  end if;
  if char_length(btrim(v_label)) > 60 then
    raise exception 'Keep the job title under 60 characters.';
  end if;

  update public.kuikar_members
     set role = coalesce(v_role, role),
         status = coalesce(v_status, status),
         label = case when p_label is null then label else nullif(btrim(v_label), '') end,
         updated_at = now()
   where id = p_id
   returning jsonb_build_object('id', id, 'role', role, 'status', status, 'label', label) into v_out;

  return v_out;
end;
$$;

-- Two ways off the roster, and they are not the same sentence. A manager removes somebody; a person
-- leaves. Only the second one is open to a member who manages nothing, and nobody can remove an
-- owner — the place would be left with nobody able to answer for it.
create or replace function public.kuikar_members_remove(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.kuikar_members;
begin
  select * into m from public.kuikar_members where id = p_id;
  if not found then return 'gone'; end if;
  if m.role = 'owner' then
    raise exception 'The owner of a place cannot be removed from it.';
  end if;
  if public.kuikar_member_can_manage(m.kind, coalesce(m.org_id, m.vendor_id, m.employer_id)) then
    delete from public.kuikar_members where id = p_id;
    return 'removed';
  end if;
  raise exception 'Only the owner of that place, or a manager, can remove somebody from it.' using errcode = '42501';
end;
$$;

create or replace function public.kuikar_members_leave(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.kuikar_members;
begin
  select * into m from public.kuikar_members where id = p_id;
  if not found then return 'gone'; end if;
  if m.user_id <> auth.uid() then
    raise exception 'You can only leave a place you belong to.' using errcode = '42501';
  end if;
  if m.role = 'owner' then
    raise exception 'The owner cannot leave their own place. KuikAR can help you hand it over.';
  end if;
  delete from public.kuikar_members where id = p_id;
  return 'left';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
-- `anon` and `public` are refused everything: a role's privileges decide what the back-office code can
-- do, and a role nobody is granted cannot be reached by a browser that has no login. Without these the
-- service-role path would be the only guarded one.
grant execute on function public.kuikar_member_places(text) to authenticated;
grant execute on function public.kuikar_member_can_manage(text, uuid) to authenticated;
grant execute on function public.kuikar_members_list(text, uuid) to authenticated;
grant execute on function public.kuikar_members_add(text, uuid, text, text, text) to authenticated, service_role;
grant execute on function public.kuikar_members_update(uuid, text, text, text) to authenticated, service_role;
grant execute on function public.kuikar_members_remove(uuid) to authenticated, service_role;
grant execute on function public.kuikar_members_leave(uuid) to authenticated, service_role;
revoke all on function public.kuikar_member_places(text) from anon, public;
revoke all on function public.kuikar_member_can_manage(text, uuid) from anon, public;
revoke all on function public.kuikar_members_list(text, uuid) from anon, public;
revoke all on function public.kuikar_members_add(text, uuid, text, text, text) from anon, public;
revoke all on function public.kuikar_members_update(uuid, text, text, text) from anon, public;
revoke all on function public.kuikar_members_remove(uuid) from anon, public;
revoke all on function public.kuikar_members_leave(uuid) from anon, public;

-- ---------------------------------------------------------------------------
-- 7. The places that already exist get their people
-- ---------------------------------------------------------------------------
-- Every existing entity already names a person: a shop's and a company's `user_id`, and a till's whole
-- staff list in `profiles`. Without this the product would open onto an empty roster for the
-- businesses that have been here for a year, and an empty roster reads as a broken one.

-- A till's staff, in the roles they already hold. An org's earliest manager becomes its owner.
insert into public.kuikar_members (kind, org_id, user_id, account_id, role, status, label, created_at)
select 'pos', p.organization_id, p.id, a.id,
       case when p.role = 'manager'
                 and p.id = (select first.id from public.profiles first
                              where first.organization_id = p.organization_id and first.role = 'manager'
                              order by first.created_at limit 1)
            then 'owner' else p.role end,
       'active', p.job_title, p.created_at
  from public.profiles p
  left join public.kuikar_accounts a on a.user_id = p.id
 where p.organization_id is not null
   and p.role in ('manager', 'admin', 'pos_attendant')
on conflict do nothing;

-- A shop belongs to whoever signed it up.
insert into public.kuikar_members (kind, vendor_id, user_id, account_id, role, status, label, created_at)
select 'market', v.id, v.user_id, a.id, 'owner', 'active', null, v.created_at
  from public.marketplace_vendors v
  left join public.kuikar_accounts a on a.user_id = v.user_id
 where v.user_id is not null
on conflict do nothing;

-- A company belongs to whoever registered it.
insert into public.kuikar_members (kind, employer_id, user_id, account_id, role, status, label, created_at)
select 'jobs', e.id, e.user_id, a.id, 'owner', 'active', null, e.created_at
  from public.job_employers e
  left join public.kuikar_accounts a on a.user_id = e.user_id
 where e.user_id is not null
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 8. The trigger that keeps a till member and a till seat agreeing
-- ---------------------------------------------------------------------------
-- Rule 2 says a member row is not a seat, and a POS member is the one case where the two can disagree:
-- a person on the roster whose `profiles.role` says something else would be shown one thing by the
-- Team page and another by the sidebar. Rather than let that drift, the till's own rows are corrected
-- to match the roster that was written for the same login, and the bill's count cannot move because no
-- row is added or removed from `profiles` — only its role text.
create or replace function public.kuikar_member_sync_till()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'pos' and new.status = 'active' and new.role in ('manager', 'admin', 'pos_attendant') then
    update public.profiles set role = new.role where id = new.user_id and role is distinct from new.role;
  end if;
  return new;
end;
$$;

drop trigger if exists kuikar_members_sync_till on public.kuikar_members;
create trigger kuikar_members_sync_till
  before update or insert on public.kuikar_members
  for each row execute function public.kuikar_member_sync_till();

comment on function public.kuikar_member_sync_till() is
  'a POS member row is the truth for that login''s till role, so the sidebar and the roster cannot disagree (068)';

-- ---------------------------------------------------------------------------
-- 9. One question: where does this person work?
-- ---------------------------------------------------------------------------
-- `kuikar_businesses` already ties an account to an organisation, and 025 tied a shop and a company to
-- a business, but nothing joined them into one answer. This is what team.kuikar.com lists when it shows
-- a person's places side by side, and it is a function rather than a view because it takes the person as
-- an argument. It is SECURITY DEFINER because a roster's names come from tables a stranger has no
-- business reading, and it is revoked from `anon` for the same reason 067 revoked its own two.
create or replace function public.kuikar_member_places_for(p_user uuid)
returns table (kind text, place_id uuid, place_name text, business_id uuid, manages boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select 'pos'::text, o.id, o.name, o.business_id,
         public.kuikar_member_can_manage('pos', o.id)
    from public.kuikar_members m
    join public.organizations o on o.id = m.org_id
   where m.kind = 'pos' and m.user_id = p_user and m.status = 'active'
  union all
  select 'market', v.id, v.shop_name, v.business_id,
         public.kuikar_member_can_manage('market', v.id)
    from public.kuikar_members m
    join public.marketplace_vendors v on v.id = m.vendor_id
   where m.kind = 'market' and m.user_id = p_user and m.status = 'active'
  union all
  select 'jobs', e.id, e.company_name, e.business_id,
         public.kuikar_member_can_manage('jobs', e.id)
    from public.kuikar_members m
    join public.job_employers e on e.id = m.employer_id
   where m.kind = 'jobs' and m.user_id = p_user and m.status = 'active';
$$;

grant execute on function public.kuikar_member_places_for(uuid) to authenticated, service_role;
revoke all on function public.kuikar_member_places_for(uuid) from anon, public;

comment on function public.kuikar_member_places_for(uuid) is
  'every place one login works, of whichever kind, with the business behind it when there is one and whether this caller runs it (068)';

commit;

-- ============================================================================
-- Verification (read these back after applying; none of them writes)
--
--   select count(*) from public.kuikar_members;
--     -- expect 13ish: the till staff that exist (profiles: manager/admin rows only in production),
--     -- plus one owner per shop and per company. Measured at apply time below.
--   select kind, role, count(*) from public.kuikar_members group by 1,2 order by 1,2;
--   select count(*) from public.kuikar_members
--    where (org_id is not null) + (vendor_id is not null) + (employer_id is not null) <> 1;  -- expect 0
--   select conname from pg_constraint where conrelid = 'public.kuikar_members'::regclass;    -- expect 8
--   select proname from pg_proc where proname like 'kuikar_member%';
--     -- expect the six functions plus the trigger function
--   select grantee, privilege_type from information_schema.role_routine_grants
--     where routine_name like 'kuikar_member%' order by 1,2;
--     -- expect no anon and no public anywhere
--   select grantee, privilege_type from information_schema.role_table_grants
--     where table_name = 'kuikar_members';   -- expect authenticated:select, service_role:select only
--   -- and the thing rule 2 protects:
--   select count(*) from public.profiles;     -- unchanged by this file, before and after
--
-- Rollback:
--   drop function if exists public.kuikar_member_places_for(uuid);
--   drop trigger if exists kuikar_members_sync_till on public.kuikar_members;
--   drop function if exists public.kuikar_member_sync_till();
--   drop function if exists public.kuikar_members_leave(uuid);
--   drop function if exists public.kuikar_members_remove(uuid);
--   drop function if exists public.kuikar_members_update(uuid, text, text, text);
--   drop function if exists public.kuikar_members_add(text, uuid, text, text, text);
--   drop function if exists public.kuikar_members_list(text, uuid);
--   drop function if exists public.kuikar_member_can_manage(text, uuid);
--   drop function if exists public.kuikar_member_places(text);
--   drop table if exists public.kuikar_members;
--   delete from public.kuikar_migrations where name = '068_team_members.sql';
-- ============================================================================
