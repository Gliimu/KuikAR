-- ============================================================================
-- 070_team_business_login.sql
-- The login that owns a business is the owner of its places.
--
-- 068 decided who runs a roster from three things: the place's own `user_id` column (which only market
-- and jobs have), the KuikAR account that owns the business behind it, and a manager row on the roster.
-- Then the backfill in 068 gave every place that existed that day an owner row — and nothing writes one
-- after that day. The create path (`/api/account/business`, and a shop or company opened from the hub)
-- inserts the business, its `organizations`/`marketplace_vendors`/`job_employers` row and the login, and
-- never touches `kuikar_members`. So the first till login made after 068 has no roster row, no account
-- row of its own (business logins are not `kuikar_accounts` people — the account is the *person* who
-- owns the business), and therefore fails all three tests. It could not open its own team page, and
-- nothing it did could change that, because only a manager can add the first member.
--
-- This was read rather than guessed, on the rows 068 created:
--
--   organizations 4, every one of them holding an 'owner' member row
--   marketplace_vendors 4, every one of them holding an 'owner' member row
--   kuikar_businesses 3, all 3 with an auth_user_id, and for all 3 the answer to
--     `select b.auth_user_id = m.user_id` (m = that business's 'owner' member row) was `true`
--   organizations with business_id null: 1
--
-- So today the hole is invisible — the backfill filled it — and the till login **is** the owner row.
-- That last fact is what this migration turns into the rule instead of a coincidence: a business has one
-- login (`kuikar_businesses.auth_user_id`, created by /api/account/business and used by the till, the
-- shop and the vacancy page alike), and whoever holds it holds the business. The 068 backfill made the
-- two agree; 070 makes the doors say so, and then re-runs the backfill for anything that drifted.
--
-- Three changes, no new table and no changed row except the backfill:
--
--   1. `kuikar_business_places(uuid)` — the places whose business answers to a given login. A helper, not
--      a public door: the page asks `kuikar_member_places_for`, never this.
--   2. `kuikar_member_can_manage` gains one branch. Everything else in it stays word for word as 069 left
--      it — including the narrowing that took `admin` out of the roster test.
--   3. `kuikar_member_places_for` gains a fourth union branch, for a place this login runs through its
--      business but has no row for, reported as 'owner' and not repeated when a row already exists.
--
-- An owner row is *not* a bill. `getBill()` counts `profiles` (`system/backend/server.js:508`), which 068
-- never wrote to, so a member added here changes nothing on pay.kuikar.com — the rule the owner set.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Which places answer to this login through their business
-- ---------------------------------------------------------------------------
create or replace function public.kuikar_business_places(p_user uuid)
returns table (kind text, place_id uuid, place_name text, business_id uuid)
language sql
stable
security definer
set search_path = ''
as $fn$
  -- p_user rather than auth.uid(): the account hub asks this about a login it is about to hand over, and
  -- at that moment the hub's own session is the personal account, not the business's.
  select 'pos'::text, o.id, o.name, o.business_id
    from public.kuikar_businesses b
    join public.organizations o on o.business_id = b.id
   where p_user is not null and b.auth_user_id = p_user
  union all
  select 'market'::text, v.id, v.shop_name, v.business_id
    from public.kuikar_businesses b
    join public.marketplace_vendors v on v.business_id = b.id
   where p_user is not null and b.auth_user_id = p_user
  union all
  select 'jobs'::text, e.id, e.company_name, e.business_id
    from public.kuikar_businesses b
    join public.job_employers e on e.business_id = b.id
   where p_user is not null and b.auth_user_id = p_user;
$fn$;

comment on function public.kuikar_business_places(uuid) is
  'the tills, shops and companies whose business answers to one login, through kuikar_businesses.auth_user_id (070)';

-- ---------------------------------------------------------------------------
-- 2. Who may manage a place, with the business login admitted
-- ---------------------------------------------------------------------------
-- Restated in full because a `case` cannot have a branch inserted into it. 069's branches are kept
-- verbatim; the new one sits with them, before the roster test, so a manager of one place still cannot
-- reach another place through it.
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
    -- The login the business itself was made with — the till's own user, which is also the shop's and the
    -- vacancy page's. 068 relied on this person having an 'owner' row in kuikar_members, which is true of
    -- every place that existed when 068 ran and false of a place created after it.
    when exists (
      select 1 from public.kuikar_business_places(auth.uid()) bp
       where bp.kind = p_kind and bp.place_id = p_place
    ) then true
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
    -- A manager on that place's roster. 069 took `admin` out of this list, and it stays out: adding the
    -- business login above is about who *is* the place, not about letting a floor manager appoint.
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
  'may the caller appoint, change and remove members of this place: the business''s own login, a manager on its roster, the KuikAR account that owns the business behind it, or the backend (068, narrowed in 069, business login added in 070)';

-- ---------------------------------------------------------------------------
-- 3. Where does this person work — including the places they only hold as the business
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
     and (auth.uid() is null or m.user_id = auth.uid())
  union all
  -- A place held only through its business: no row yet, because nothing writes one when a business is
  -- made. Reported as the owner, since the login that opens it is the login the business was created with.
  -- `not exists` keeps this quiet for the places that already have a row, which is every place today.
  select bp.kind, bp.place_id, bp.place_name, bp.business_id, true
    from public.kuikar_business_places(p_user) bp
   where (auth.uid() is null or p_user = auth.uid())
     and not exists (
       select 1 from public.kuikar_members m
        where m.user_id = p_user and m.kind = bp.kind
          and ((bp.kind = 'pos'    and m.org_id = bp.place_id)
            or (bp.kind = 'market' and m.vendor_id = bp.place_id)
            or (bp.kind = 'jobs'   and m.employer_id = bp.place_id))
     );
$fn$;

comment on function public.kuikar_member_places_for(uuid) is
  'every place one login works, of whichever kind, with the business behind it when there is one and whether this caller runs it; a place reached only through its business counts as theirs to run; another person''s answer is empty unless the backend is asking (068, gated in 069, business places added in 070)';

-- ---------------------------------------------------------------------------
-- 4. The backfill, re-run for anything that drifted since 068
-- ---------------------------------------------------------------------------
-- Same shape as 068's three: `on conflict do nothing`, so an existing row — with whatever role and label a
-- person gave it — is never rewritten. Written against the base tables rather than through
-- `kuikar_business_places`, because that helper answers for one login and a null login answers for nobody.
insert into public.kuikar_members (kind, org_id, user_id, account_id, role, label)
select 'pos', o.id, b.auth_user_id, a.id, 'owner', 'Owner'
  from public.kuikar_businesses b
  join public.organizations o on o.business_id = b.id
  left join public.kuikar_accounts a on a.user_id = b.auth_user_id
 where b.auth_user_id is not null
   and not exists (select 1 from public.kuikar_members m
                    where m.kind = 'pos' and m.org_id = o.id and m.user_id = b.auth_user_id)
on conflict do nothing;

insert into public.kuikar_members (kind, vendor_id, user_id, account_id, role, label)
select 'market', v.id, b.auth_user_id, a.id, 'owner', 'Owner'
  from public.kuikar_businesses b
  join public.marketplace_vendors v on v.business_id = b.id
  left join public.kuikar_accounts a on a.user_id = b.auth_user_id
 where b.auth_user_id is not null
   and not exists (select 1 from public.kuikar_members m
                    where m.kind = 'market' and m.vendor_id = v.id and m.user_id = b.auth_user_id)
on conflict do nothing;

insert into public.kuikar_members (kind, employer_id, user_id, account_id, role, label)
select 'jobs', e.id, b.auth_user_id, a.id, 'owner', 'Owner'
  from public.kuikar_businesses b
  join public.job_employers e on e.business_id = b.id
  left join public.kuikar_accounts a on a.user_id = b.auth_user_id
 where b.auth_user_id is not null
   and not exists (select 1 from public.kuikar_members m
                    where m.kind = 'jobs' and m.employer_id = e.id and m.user_id = b.auth_user_id)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 5. Grants: the helper is not a door
-- ---------------------------------------------------------------------------
revoke all on function public.kuikar_business_places(uuid) from public, anon, authenticated;
grant execute on function public.kuikar_business_places(uuid) to service_role;
grant execute on function public.kuikar_member_can_manage(text, uuid) to authenticated, service_role;
grant execute on function public.kuikar_member_places_for(uuid) to authenticated, service_role;

commit;

-- ============================================================================
-- Verification (read back after applying; none of these writes)
--
-- A dry run cannot show these answers: the tool returns the rows of the last statement in the batch, so
-- run them after the commit, and switch role first — as the applying role `auth.uid()` is null and every
-- gate is open by design:
--
--   set role authenticated;
--   select set_config('request.jwt.claims',
--     '{"sub":"<a till login that owns a business>","role":"authenticated","exp":2000000000}', false);
--   select count(*) from public.kuikar_member_places_for(auth.uid());   -- expect: every place of that business
--   select public.kuikar_member_can_manage('pos','<that org>');          -- expect t
--   select public.kuikar_members_list('pos','<that org>');               -- expect its roster
--
--   set role authenticated;
--   select set_config('request.jwt.claims',
--     '{"sub":"<somebody else''s id>","role":"authenticated","exp":2000000000}', false);
--   select count(*) from public.kuikar_member_places_for(auth.uid());   -- expect: unchanged, not theirs
--   select count(*) from public.kuikar_member_places_for('<a business login>'); -- expect 0, and 42501-free
--
--   select count(*) from public.kuikar_members; -- expect 9 + whatever section 4 added, and 0 duplicates:
--   select kind, place, user_id, count(*) from (
--     select kind, coalesce(org_id, vendor_id, employer_id) as place, user_id from public.kuikar_members
--   ) t group by 1,2,3 having count(*) > 1;   -- expect no rows (the partial unique indexes forbid them anyway)
--
-- ============================================================================
-- Rollback
--
--   Re-apply sections 2 and 3 of 069_team_read_gates.sql (which restores the definitions before this
--   migration), then:
--     drop function if exists public.kuikar_business_places(uuid);
--   Section 4 inserted owner rows for places that had none; if any were added they can be identified by
--   label = 'Owner' and created_at inside this migration's minute, and deleted. As of the run that
--   applied this, section 4 added zero rows — every existing place already had its owner.
-- ============================================================================
