-- ============================================================================
-- 069_team_read_gates.sql
-- The three doors 068 left wider than its own rules.
--
-- 068 was applied and then read back against production while signed in as a real till admin, which is
-- the only way these three show up. Each of the first two is a SECURITY DEFINER function, so it reads
-- past row level security — and past row level security is exactly where a gate has to be written again,
-- because the policy on the table does nothing for it.
--
--   1. **A stranger could read any roster.** `kuikar_members_list('market', <another shop>)`, called by
--      the admin of Gliimu Merch, answered with that shop's owner: full name, member id and the URL of
--      their picture. The table's own policy (`kuikar_members_read`) only returns a place's rows to a
--      member of that place; the function never asked who was calling. It now answers `[]` unless the
--      caller belongs to the place, runs it, or is the backend signing with the service role.
--   2. **A stranger could read any person's places.** `kuikar_member_places_for(<another user id>)`
--      answered with where that person works — a list of other people's businesses. It is now the
--      caller's own question, or the backend's.
--   3. **An admin could appoint.** 068 rule 4 says "only an owner or a manager appoints", and the
--      platform already enforces that sentence in two shipped places: `js/utils/access.js` gives
--      `'#team'` to `['manager']` with the comment "An admin runs the floor, not the team", and
--      `/api/create-user` (`system/backend/server.js:830`) answers an admin with "Only the business
--      manager can add users". The roster test inside `kuikar_member_can_manage` listed `admin` anyway.
--      Because all three write doors run that one test, it would have let a till admin promote themself
--      to owner of the till, and appoint more admins, from any client. `admin` is out of the appointment
--      test. An admin still reads their own place's roster — with `managed` false, which is the truth.
--
-- Measured while writing this, and the reason the grants below change too: a direct
-- `insert into kuikar_members` as `authenticated` was refused with `42501: new row violates row-level
-- security policy`, and a direct `update`/`delete` each matched zero rows, so nothing was ever exposed
-- through the table itself. But `information_schema.role_table_grants` still showed `authenticated`
-- holding insert/update/delete/truncate/references/trigger on it — Supabase's default privileges, which
-- 068 never revoked — so the grant matrix did not say what rule 5 claims it says. It does now.
--
-- Nothing here changes a row: no member is added, removed or re-roled. The nine rows 068 backfilled
-- (four till owners, one till admin, four shop owners) stay exactly as they are.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Who may manage a place: its owner, or a manager on its roster
-- ---------------------------------------------------------------------------
-- Restated in full rather than patched, because the roster branch is the last one and a `case` has no
-- way to subtract from it. Every other branch of 068's test is kept word for word: the place's own
-- login, the KuikAR account that owns the business behind it, and the backend with no login at all.
create or replace function public.kuikar_member_can_manage(p_kind text, p_place uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select case
    -- No caller at all is the backend, which signs with the service role.
    when auth.uid() is null then true
    -- The person the place belongs to, from whichever table owns it.
    when p_kind = 'market' and p_place = (select v.id from public.marketplace_vendors v
                                            where v.user_id = auth.uid()) then true
    when p_kind = 'jobs' and p_place = (select e.id from public.job_employers e
                                           where e.user_id = auth.uid()) then true
    -- The account that owns the business behind the place, which is the whole point of the hub: one
    -- sign-in runs the till, the shop and the vacancy page of the same business.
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
    -- A manager on that place's roster. 068 had ('owner', 'manager', 'admin') here, which is the
    -- widening this migration exists to remove: a POS admin is the person who runs the floor, and
    -- `access.js` plus `/api/create-user` have always stopped them at the team page.
    else exists (
      select 1 from public.kuikar_members m
       where m.user_id = auth.uid()
         and m.status = 'active'
         and m.role in ('owner', 'manager')
         and ((p_kind = 'pos'    and m.org_id = p_place)
           or (p_kind = 'market' and m.vendor_id = p_place)
           or (p_kind = 'jobs'   and m.employer_id = p_place))
    )
  end;
$fn$;

comment on function public.kuikar_member_can_manage(text, uuid) is
  'may the caller appoint, change and remove members of this place: its own login, a manager on its roster, the KuikAR account that owns the business behind it, or the backend (068, narrowed to match /api/create-user in 069)';

-- ---------------------------------------------------------------------------
-- 2. The roster, now asked of the caller first
-- ---------------------------------------------------------------------------
create or replace function public.kuikar_members_list(p_kind text, p_place uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select case
    -- The backend (no login) may read any roster; a person may read a roster they are standing inside.
    when auth.uid() is null
      or public.kuikar_member_can_manage(p_kind, p_place)
      or p_place in (select public.kuikar_member_places(p_kind))
    then (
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
          or (p_kind = 'jobs'   and m.employer_id = p_place)
    )
    else '[]'::jsonb
  end;
$fn$;

comment on function public.kuikar_members_list(text, uuid) is
  'the roster of one place, with each member resolved to a name and a picture; empty for a place the caller does not belong to, and for a place that does not exist (068, gated in 069)';

-- ---------------------------------------------------------------------------
-- 3. Where does this person work — asked by that person
-- ---------------------------------------------------------------------------
create or replace function public.kuikar_member_places_for(p_user uuid)
returns table (kind text, place_id uuid, place_name text, business_id uuid, manages boolean)
language sql
stable
security definer
set search_path = ''
as $fn$
  -- The guard is repeated in each branch rather than wrapped around the union so that the planner still
  -- drives each half from `kuikar_members` by `user_id`, which is what `kuikar_members_user_idx` is for.
  -- `auth.uid() is null` is the backend: the account hub asks this question for a person it is about to
  -- hand over to a product, and the products ask it for a till login that has no session of its own.
  select 'pos'::text, o.id, o.name, o.business_id,
         public.kuikar_member_can_manage('pos', o.id)
    from public.kuikar_members m
    join public.organizations o on o.id = m.org_id
   where m.kind = 'pos' and m.user_id = p_user and m.status = 'active'
     and (auth.uid() is null or m.user_id = auth.uid())
  union all
  select 'market'::text, v.id, v.shop_name, v.business_id,
         public.kuikar_member_can_manage('market', v.id)
    from public.kuikar_members m
    join public.marketplace_vendors v on v.id = m.vendor_id
   where m.kind = 'market' and m.user_id = p_user and m.status = 'active'
     and (auth.uid() is null or m.user_id = auth.uid())
  union all
  select 'jobs'::text, e.id, e.company_name, e.business_id,
         public.kuikar_member_can_manage('jobs', e.id)
    from public.kuikar_members m
    join public.job_employers e on e.id = m.employer_id
   where m.kind = 'jobs' and m.user_id = p_user and m.status = 'active'
     and (auth.uid() is null or m.user_id = auth.uid());
$fn$;

comment on function public.kuikar_member_places_for(uuid) is
  'every place one login works, of whichever kind, with the business behind it when there is one and whether this caller runs it; another person''s answer is empty unless the backend is asking (068, gated in 069)';

-- ---------------------------------------------------------------------------
-- 4. The grant matrix, made to say what the rule says
-- ---------------------------------------------------------------------------
-- A browser reads this table and writes nothing to it. Row level security already refused the writes,
-- but a grant that exists is a door that is only shut by one layer, and 066/067 each revoked their own.
revoke insert, update, delete, truncate, references, trigger
  on table public.kuikar_members from authenticated;
grant select on table public.kuikar_members to authenticated;

-- The sync trigger is a function like any other until a row moves. It is not a door for a client.
revoke all on function public.kuikar_member_sync_till() from anon, public;

-- `create or replace` keeps the privileges a function already had, but the three above are the whole
-- read surface of team.kuikar.com, so they are stated rather than assumed.
grant execute on function public.kuikar_member_can_manage(text, uuid) to authenticated, service_role;
grant execute on function public.kuikar_members_list(text, uuid) to authenticated, service_role;
grant execute on function public.kuikar_member_places_for(uuid) to authenticated, service_role;
revoke all on function public.kuikar_member_can_manage(text, uuid) from anon, public;
revoke all on function public.kuikar_members_list(text, uuid) from anon, public;
revoke all on function public.kuikar_member_places_for(uuid) from anon, public;

commit;

-- ============================================================================
-- Verification (read these back after applying; none of them writes)
--
-- Run each as a signed-in person by switching role first — this is the only way the gates prove
-- anything, because as the applying role `auth.uid()` is null and every gate is open by design:
--
--   set role authenticated;
--   select set_config('request.jwt.claims',
--     '{"sub":"<a till admin>","role":"authenticated","exp":2000000000}', false);
--
--   select public.kuikar_member_can_manage('pos','<their own org>');        -- expect t
--   select public.kuikar_member_can_manage('pos','<a manager-only org>');   -- was t before 069
--   select count(*) from public.kuikar_members_list('pos','<their own org>');    -- expect 2 here
--   select public.kuikar_members_list('market','<another shop>');           -- expect []
--   select count(*) from public.kuikar_member_places_for('<another user>'); -- expect 0
--   select count(*) from public.kuikar_member_places_for(auth.uid());       -- expect their own
--   select count(*) from public.kuikar_members;                             -- expect 2 (the policy)
--
--   select grantee, privilege_type from information_schema.role_table_grants
--    where table_name = 'kuikar_members' order by 1,2;                      -- authenticated: SELECT only
--
-- The applying role must still see everything it did, because the backend and the account hub call
-- these functions with no login:
--
--   select count(*) from public.kuikar_members_list('pos','<any org>');     -- as postgres: the roster
--
-- ============================================================================
-- Rollback (069 changed no data; it changed three function bodies and four grant lines)
--
--   Re-apply sections 1–4 of 068_team_members.sql, which restores 068's wider definitions, then:
--   grant insert, update, delete, truncate, references, trigger
--     on table public.kuikar_members to authenticated;
--
--   There is no safer rollback, because the wider definitions are the thing being removed.
-- ============================================================================
