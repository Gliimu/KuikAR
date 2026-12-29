-- ============================================================================
-- 067_seal_revocation.sql
-- A shared sign-in becomes something that can be ended.
--
-- Since b08fed6 one cookie signs a person into every KuikAR product: `kuikar_sso`, an HMAC seal
-- carrying the account's auth user id and an expiry, set on `.kuikar.com`. It was built the way it
-- is because a browser is not a database — asking nine hosts to phone home on every page load to
-- check a cookie would make the network the product's worst dependency, and it would fail open
-- whenever the check timed out.
--
-- The price of that choice was written down the day it shipped and never paid: *a seal lives until
-- its thirty-day expiry.* Clearing the browser's copy ends the sign-in on that device, and nowhere
-- else. So a phone left at the counter, a laptop sold, a borrowed tablet, or a person who suspects
-- their password got out — none of them could be signed out. "Sign out" was a lie about scope: it
-- ended one device while saying it ended the sign-in. Changing the password did not help either,
-- because the seal is signed by `SSO_SECRET` and says nothing about a password; a copied seal kept
-- working after the rotation that was supposed to have killed it.
--
-- This pays the debt, in the smallest shape that is actually a rule rather than a setting:
--
--   1. **One floor per account, and it is a moment.** `seal_revoked_at` says *from this instant,
--      nothing I signed before this counts.* It is not a counter, a list of sessions, or a
--      per-device token table: KuikAR has no session store and inventing one here would be a
--      second source of truth about who is signed in. A timestamp already means everything the
--      product needs, and it survives a seal being copied anywhere.
--   2. **A seal carries the moment it was minted.** Old seals name only their holder and their
--      expiry, so they cannot be placed against the floor. They keep working while nobody has
--      revoked anything, and stop the moment somebody does — which is the honest reading: a seal we
--      cannot date cannot be proved to be newer than the revocation, so it is not.
--   3. **Minting is not the same as honouring.** Every product keeps its own Supabase session; the
--      seal only hands a person from one to the next. Revoking therefore does not sign anyone out
--      of a tab that is already open — it closes the doors that would carry that tab to the next
--      product, and closes the handoff door against a seal being re-used to mint a new one. The
--      next page load on another host asks, and is answered 401.
--   4. **A person ends their own; KuikAR ends anybody's.** The function reads `auth.uid()` itself,
--      so an authenticated caller can only stamp its own account, whatever it sends as the argument.
--      The backend, which signs in with the service role and has no `auth.uid()`, can stamp any
--      account — that is the path a support request takes when someone writes in from a phone they
--      can no longer reach.
--
-- Deliberately *not* here: a table of issued seals. A seal is stateless by design, and a ledger of
-- them would have to be written at every sign-in on nine hosts to be trustworthy — an accurate
-- history of nothing anyone can act on. `seal_revoked_at` is the whole state.
-- ============================================================================

begin;

-- 1. The floor ------------------------------------------------------------

alter table public.kuikar_accounts
  add column if not exists seal_revoked_at timestamptz;

comment on column public.kuikar_accounts.seal_revoked_at is
  'The moment shared sign-ins were last ended for this account. A .kuikar.com seal minted at or before it is refused by every door that reads it (067). Null means nobody has ever ended one, so any unexpired seal is honoured — including a seal minted before this column existed.';

-- 2. The question every door asks -----------------------------------------
--
-- One function, because the answer must not depend on which product asked. Market, Jobs, POS, Ads,
-- the hub and the Records host all read this cookie; each of them already fetches the account row
-- for its own reasons, and `kuikar_seal_is_current` is the single place the comparison lives so a
-- future change cannot land on six hosts at different times.
--
-- SECURITY DEFINER for the same reason 023's `current_kuikar_account_id()` is one: `kuikar_accounts`
-- has no select policy that lets a caller read another row, and this must answer about a specific
-- user id rather than whatever the caller's own policy would happen to expose.

create or replace function public.kuikar_seal_is_current(p_user uuid, p_minted timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce((
    select case
             when a.seal_revoked_at is null then true   -- nothing has ever been ended
             when p_minted is null then false           -- an undateable seal loses to a revocation
             else p_minted > a.seal_revoked_at
           end
      from public.kuikar_accounts a
     where a.user_id = p_user
  ), false);                                             -- no account row: not signed in anywhere
$fn$;

comment on function public.kuikar_seal_is_current(uuid, timestamptz) is
  'is a seal minted at p_minted for auth user p_user still honoured? false when there is no such account, when the seal predates the account’s last revocation, or when a revoked account presents a seal that carries no mint time (067)';

-- 3. The stamp ------------------------------------------------------------
--
-- `now()` rather than a caller-supplied moment: the point of the column is that it cannot be talked
-- backwards. Writing an older timestamp than a seal's mint time would resurrect it, so the clock is
-- the database's.
--
-- Re-stamping moves the floor forward and never back, which makes ending sign-ins idempotent — a
-- person who presses the button twice, or a page that retries after a dropped response, cannot
-- un-end anything.

create or replace function public.kuikar_seals_revoke(p_user uuid default null)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_at   timestamptz;
begin
  if v_user is null then
    return null;                      -- nobody is asking and KuikAR named nobody: nothing to end
  end if;

  -- An authenticated caller is restricted to its own row, whatever it passed as the argument. The
  -- service role has no auth.uid(), which is how a backend door stamps a member's account when that
  -- member asks KuikAR to end their sign-ins from a device they no longer hold.
  if auth.uid() is not null and auth.uid() <> v_user then
    raise exception 'You can only end your own sign-ins.'
      using errcode = '42501';
  end if;

  update public.kuikar_accounts
     set seal_revoked_at = now()
   where user_id = v_user
     and (seal_revoked_at is null or seal_revoked_at < now())
  returning seal_revoked_at into v_at;

  if not found then
    -- Either the row is already stamped at this instant (same-millisecond retry), or the user id
    -- belongs to a business or staff login that never owned a shared sign-in. Both are answered
    -- with the floor as it stands, so the caller learns the truth rather than a fake stamp.
    select seal_revoked_at into v_at from public.kuikar_accounts where user_id = v_user;
  end if;

  return v_at;
end;
$fn$;

comment on function public.kuikar_seals_revoke(uuid) is
  'end every shared .kuikar.com sign-in minted up to now for one account; an authenticated caller can only stamp its own, the service role can stamp any (067)';

-- 4. Who may ask ----------------------------------------------------------

grant execute on function public.kuikar_seal_is_current(uuid, timestamptz) to authenticated, service_role;
grant execute on function public.kuikar_seals_revoke(uuid) to authenticated, service_role;
revoke all on function public.kuikar_seal_is_current(uuid, timestamptz) from anon, public;
revoke all on function public.kuikar_seals_revoke(uuid) from anon, public;

commit;

-- ============================================================================
-- Applied with tools/db.mjs apply, never by hand.
--
-- Nothing in the backend reads these two functions until the pass that ships with this file
-- stamps the seal's mint time (`{ u, e, t }`) into the cookie. Until then the column stays null
-- everywhere and every unexpired seal is honoured, so applying this ahead of the code is safe —
-- which is the order this project releases in: the database first, the doors behind it.
--
-- Verification:
--   select column_name, data_type from information_schema.columns
--     where table_name = 'kuikar_accounts' and column_name = 'seal_revoked_at';
--     -- expect one row, timestamptz
--   select proname, prosecdef from pg_proc
--     where proname in ('kuikar_seal_is_current', 'kuikar_seals_revoke');   -- expect two, both true
--   select grantee, privilege_type from information_schema.role_routine_grants
--     where routine_name in ('kuikar_seal_is_current', 'kuikar_seals_revoke') order by 1, 2;
--     -- expect authenticated + service_role usage only
--   select count(*) from public.kuikar_accounts where seal_revoked_at is not null;  -- expect 0 before the doors ship
--
-- Rollback:
--   drop function if exists public.kuikar_seals_revoke(uuid);
--   drop function if exists public.kuikar_seal_is_current(uuid, timestamptz);
--   alter table public.kuikar_accounts drop column if exists seal_revoked_at;
--   delete from public.kuikar_migrations where name = '067_seal_revocation.sql';
-- ============================================================================
