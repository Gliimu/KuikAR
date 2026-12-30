-- 073_board_write_grants.sql
-- The board tables stop answering a stranger, and a business cannot be left with no owner.
--
-- 071 gave a shop and a company a place on the map, and 072 handed three of the shop's own columns back to the
-- shop's login. 072 also said, out loud, that the write grants on the board tables — including what `anon` holds —
-- were "a decision of their own, recorded as a task after 071 rather than settled quietly inside a migration about
-- pins". This is that decision.
--
-- What was measured against production on 2026-12-30 before a line of this file was written (read-only probes:
-- `information_schema.role_table_grants`, `pg_policies`, `pg_class`, `pg_proc`; nothing was changed by them):
--
--   1. `relrowsecurity` is false on exactly one table: `public.kuikar_migrations` — the ledger that records which
--      migrations have been applied (`name`, `checksum`, `applied_at`). Supabase's legacy default privileges gave
--      `anon` and `authenticated` all five privileges on it, so with RLS off, any visitor on any kuikar.com host
--      holding a browser token could have read the ledger and DELETEd from it or TRUNCATEd it. That does not lose
--      a customer's data; it loses the *inventory*. The next `node tools/db.mjs status` would call every applied
--      migration pending, and an `apply` would run 062's sealing triggers and 068's roster backfill a second time
--      against a database that has since moved on.
--   2. 372 rows give INSERT, UPDATE, DELETE, TRUNCATE or REFERENCES to `anon` or `authenticated` — 186 to each role,
--      over 41 tables. Same cause, table by table: TRUNCATE and REFERENCES on all 41, DELETE on 36, INSERT on 35,
--      UPDATE on 33. Example, measured: `job_employers` carries all five for both roles, and
--      `marketplace_listings` carries all five for both roles.
--   3. 31 write policies exist: 15 UPDATE, 10 INSERT, 6 DELETE, none `for all`. Of the 25 INSERT/UPDATE ones, 22
--      name `authenticated` — the exceptions are `profiles_insert_auth_admin`, which names `supabase_auth_admin`
--      for Supabase's own sign-up path, and the two `to public` policies in point 4, which reach every role
--      including `anon`. **No write policy is written `to anon`.** So every write privilege `anon` holds is
--      standing in front of a gate that was never opened for it — dead weight, except on the day someone turns
--      RLS off. `authenticated` holds a write privilege on 16 tables that carry no policy naming it at all, among
--      them `identity_checks`, `subscriptions`, `platform_settings`, `platform_admins` and `kuikar_businesses`;
--      those are the backend's own tables, reached as `service_role`, and a browser request that tried them today
--      already gets zero rows affected.
--   4. Two policies have no WITH CHECK expression: `public.market_vendors_update_own` and
--      `public.job_employers_update_own`. Both read `for update to public using (user_id = (select auth.uid()))`
--      and both stop there. A policy without a WITH CHECK bounds *which rows* may be reached, never *what may be
--      written into them* — so the owner of a shop could set `user_id` to somebody else's id and hand the shop
--      over, or clear it and orphan it, and row security would call that success. `market_listings_update_own`
--      (from 040) already shows the house answer: the check repeats the using.
--   5. `public.kuikar_members` has one policy, a SELECT; its writes go through 068's security-definer functions.
--      `kuikar_members_remove` refuses to remove an owner and `kuikar_members_leave` refuses to let one leave, but
--      `kuikar_members_update(p_id, p_role, …)` asks only "may you manage this person" before it changes a role —
--      so a manager can demote the last owner of a till, a shop or a company. That person can no longer sign a
--      patient consent (058 wants the owner) and nobody can pay the business's bill as themselves, and because
--      the ex-owner is now a helper, the only way back is through the manager who did it.
--
-- The rule this file follows, rather than a hand-written list of revokes:
--
--   A row-security policy gates a privilege; it never grants one. So a privilege with no reachable policy is
--   already unusable, and taking it away cannot break a working screen — which is what makes the generated loop
--   below safe to run unattended. A privilege that some reachable policy does ask for is left exactly where it
--   is, because revoking it would turn a policy that allows a write into the sentence a shop owner dreads:
--   "That did not save."
--
--   Column-level grants are invisible to `information_schema.role_table_grants`, and that is deliberate: the
--   careful list 039 built for `marketplace_vendors` — and restated in 049, 053 and 072 — is sixteen columns
--   (`category, city, description, email, hide_from_directory, is_dealer, latitude, logo_url, longitude,
--   owner_name, phone, pin_note, shop_name, state, banner_url, app_icon_url`), not a table-level privilege, so
--   nothing in this file can widen it or erase it. Measured after the apply: all sixteen still answer for
--   `authenticated`, and the shop's own login still writes its pin.
--
-- Deliberately not here:
--   * A column list for `job_employers`. The company row is still a full table-level UPDATE for authenticated
--     (measured, above). Turning that into a list needs its own measurement of which fields the job board's
--     screens actually write, and 072 already refused to settle that inside a migration about something else.
--   * `service_role` and `supabase_auth_admin`. The backend and the sign-in path run as those roles and depend on
--     what they hold.
--   * Anything about what a person may do inside a workspace. That is 068 and 069.

begin;

-- 1. The two policies that were a door without a frame.
--
--    Written first, before the loop, because the loop keeps a privilege while a policy asks for it: leaving these
--    two `to public` would have left `anon` holding an UPDATE privilege that no policy would ever honour, which
--    is the exact dead weight rule 3 describes. Narrowing them to `authenticated` also matches the 22 write
--    policies that already name it, and it is what takes `anon` to zero write privileges by the end of this file.
--
--    The WITH CHECK is the same test as the USING, which is the point: the row you leave behind must still be
--    yours. The owner of a shop can change its name, its state, its pictures and its pin; they cannot move the
--    shop to another account, because the new `user_id` would not be their own and the check refuses it. A
--    legitimate handover is a different act — it needs the old owner to act, and it belongs in 068's functions
--    rather than in a browser PATCH.
drop policy if exists market_vendors_update_own on public.marketplace_vendors;
create policy market_vendors_update_own on public.marketplace_vendors
    for update to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

drop policy if exists job_employers_update_own on public.job_employers;
create policy job_employers_update_own on public.job_employers
    for update to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

comment on policy market_vendors_update_own on public.marketplace_vendors is
  'UPDATE, to authenticated, own row only (073). The check repeats the using: a shop owner edits the shop and '
  'cannot move it to another account. The columns this can write are the list 039 built and 072 restated.';
comment on policy job_employers_update_own on public.job_employers is
  'UPDATE, to authenticated, own row only (073). The check repeats the using. The company row is still a full '
  'table-level UPDATE — a column list for it is the next decision, named in 072 and again in this file.';

-- 2. Every write privilege that no reachable policy asks for.
--
--    One statement, generated from `pg_policies`, so a grant and its gate cannot drift apart again the way they
--    did between 039 and 072. Three things it is careful about:
--      * `to public` means every role, so a policy naming `public` keeps the privilege for `anon` and
--        `authenticated` both. After step 1 no write policy in this schema does, which is why `anon` ends this
--        migration with no write privilege anywhere — the outcome rule 3 was measured for.
--      * `for all` covers insert, update and delete, so a role named by an ALL policy keeps all three.
--      * TRUNCATE and REFERENCES are not row privileges at all. No policy can ever make them reachable, no
--        browser screen truncates a table or defines a foreign key, and both roles hold both by default on every
--        table — so they go wherever they are found, without consulting `pg_policies`.
do $$
declare
    r record;
begin
    for r in
        select distinct
            g.table_schema::text as schema_name,
            g.table_name::text   as table_name,
            g.grantee::text      as role_name,
            lower(g.privilege_type) as verb
        from information_schema.role_table_grants g
        join pg_class c on c.relname = g.table_name and c.relkind = 'r'
        join pg_namespace n on n.oid = c.relnamespace and n.nspname = g.table_schema
        where g.table_schema = 'public'
          and g.grantee in ('anon', 'authenticated')
          and g.privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES')
    loop
        if r.verb in ('truncate', 'references') then
            execute format('revoke %s on %I.%I from %I', r.verb, r.schema_name, r.table_name, r.role_name);
        elsif not exists (
            select 1
            from pg_policies p
            where p.schemaname = r.schema_name
              and p.tablename = r.table_name
              and p.cmd in (case r.verb when 'insert' then 'INSERT'
                                        when 'update' then 'UPDATE'
                                        else 'DELETE' end, 'ALL')
              and (r.role_name = any (p.roles) or 'public' = any (p.roles))
        ) then
            execute format('revoke %s on %I.%I from %I', r.verb, r.schema_name, r.table_name, r.role_name);
        end if;
    end loop;
end
$$;

-- 3. The ledger that records the migrations becomes a table like every other one: RLS on, and nothing left with
--    the two roles a browser request arrives as.
--
--    It gets no policy of its own, which is the correct answer rather than an oversight: `tools/db.mjs` reaches
--    Supabase through the Management API, the backend never reads it, and no page on any host asks for it. An
--    empty policy set on a table with RLS enabled means "nobody may write this from a browser", and that is the
--    whole intention. Enabling RLS is the part that outlives a mistake — the revokes above would be undone the day
--    someone reset Supabase's default privileges, and RLS cannot be.
alter table public.kuikar_migrations enable row level security;

revoke all on public.kuikar_migrations from anon;
revoke all on public.kuikar_migrations from authenticated;
revoke all on public.kuikar_migrations from public;

comment on table public.kuikar_migrations is
  'Which migrations have been applied, with a checksum per file. A server-side inventory: row-level security is '
  'enabled (073), it has no policies, and neither anon nor authenticated holds any privilege on it. Read it with '
  '`node tools/db.mjs status`, not from a browser.';

-- 4. A business always keeps somebody who answers for it.
--
--    068's `kuikar_members_update` is replaced whole, because `create or replace` replaces the body: everything it
--    already did — the manage test, the role and status lists, the 60-character label, the `null` for a stranger's
--    id, the returned row — is repeated below unchanged, and one test is added. It is the rule 068 already wrote
--    twice (a member cannot be removed, cannot leave) applied to the one edit that can strand a place.
--
--    It is narrowed to the *last* owner on purpose. An owner who has already made somebody else an owner is
--    handing the place over, which is their right and 068's `kuikar_members_add` allows; an owner demoted by a
--    manager, with no other owner to fall back on, leaves the place with nobody who may sign for it. The guard
--    tells those two apart, so the honest act stays possible.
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

  -- 073: the one question 068 forgot to ask.
  if m.role = 'owner' and v_role is not null and v_role <> 'owner'
     and not exists (
         select 1
         from public.kuikar_members o
         where o.kind = m.kind
           and o.role = 'owner'
           and o.status = 'active'
           and o.id <> m.id
           and coalesce(o.org_id, o.vendor_id, o.employer_id)
               = coalesce(m.org_id, m.vendor_id, m.employer_id)
     ) then
    raise exception 'The last owner of a place cannot be demoted from it. Make somebody else an owner first.'
      using errcode = '42501';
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

comment on function public.kuikar_members_update(uuid, text, text, text) is
  '068''s edit door with 073''s last-owner guard: role, status and the job title may be changed about a person the '
  'caller manages, except that the last active owner of a place cannot be demoted out of it.';

-- The function's own reachability stays exactly as 068 left it, restated so this file is self-contained.
revoke all on function public.kuikar_members_update(uuid, text, text, text) from anon;
revoke all on function public.kuikar_members_update(uuid, text, text, text) from public;
grant execute on function public.kuikar_members_update(uuid, text, text, text) to authenticated;

commit;

-- ─── Verification ───────────────────────────────────────────────────────────────
-- Four reads, in this order. All of them are safe and none of them changes anything.
--
--   -- Nothing in `public` is left unguarded:
--   select c.relname
--     from pg_class c join pg_namespace n on n.oid = c.relnamespace
--    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity = false;
--   --   expect: no rows. Measured before 073: `kuikar_migrations` was the only one.
--
--   -- A stranger can no longer write anywhere, and no browser role can truncate or reference:
--   select grantee, privilege_type, count(*)
--     from information_schema.role_table_grants
--    where table_schema = 'public' and grantee in ('anon', 'authenticated')
--      and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES')
--    group by grantee, privilege_type order by grantee, privilege_type;
--   --   expect: no `anon` rows at all; `authenticated` holds only INSERT/UPDATE/DELETE, on the tables a policy
--   --           written `to authenticated` still names. Measured before 073: 372 rows over 41 tables.
--
--   -- Every write policy says what it allows:
--   select tablename, policyname from pg_policies
--    where schemaname = 'public' and cmd in ('INSERT','UPDATE','ALL') and coalesce(with_check, '') = '';
--   --   expect: no rows. Measured before 073: `job_employers_update_own`, `market_vendors_update_own`.
--
--   -- The shop still saves its own pin, and still cannot move itself to another account. Row security does not
--   -- bind on the role `tools/db.mjs` runs as, so this has to be done as the browser's own role:
--   --   begin;
--   --   set local role authenticated;
--   --   set local "request.jwt.claim.sub" = '<that vendor''s own user_id>';
--   --     update public.marketplace_vendors set latitude = 9.076200, longitude = 7.476000, pin_note = 'probe'
--   --       where id = <that vendor's own id> returning latitude;
--   --     update public.marketplace_vendors set user_id = '<another account>' where id = <that vendor's own id>;
--   --   rollback;
--   --   expect: the first writes; the second is refused. See the measured results below — the refusal arrives as a
--   --   column-grant denial, which is the more interesting answer.
--
--   -- A manager cannot strand a business:
--   --     select public.kuikar_members_update('<the owner row of a shop>', 'helper', null, null);
--   --   expect: `ERROR: 42501: The last owner of a place cannot be demoted from it.` Make it pass by adding a
--   --   second owner first, then undo both through the same door.
--
-- ─── What the reads actually returned, measured on 2026-12-30 after the apply ──────────────────────────────
--
--   `relrowsecurity = false`  → no rows. `kuikar_migrations` now carries RLS, and its grant list holds only
--                               `postgres` and `service_role`; the ledger still counts its 72 rows, so nothing was
--                               lost while closing it.
--   Grant census              → `anon`: 0 write rows (was 186). `authenticated`: 27 — 9 INSERT, 12 UPDATE,
--                               6 DELETE, and no TRUNCATE or REFERENCES anywhere. The 27 are exactly the tables a
--                               write policy names: sales, items, profiles, device_sessions, org_options, messages,
--                               platform_messages, kuikar_accounts, market_orders, market_saved, market_notifications,
--                               marketplace_listings, marketplace_chat_messages, marketplace_enquiries, job_postings,
--                               job_applications, job_employers. `anon` keeps its 41 SELECTs — this file was about
--                               writing, and the two boards are public directories by design.
--   Policies without a check  → no rows. Both rewritten policies read `roles: ["authenticated"]` with
--                               `with check (user_id = (select auth.uid()))`.
--   The shop's own pin door   → tested as `authenticated` with a real owner's id in `request.jwt.claim.sub`,
--                               because row security does not apply to the role `tools/db.mjs` runs as:
--                                 * `set latitude/longitude/pin_note` on its own row → **allowed**, and the column
--                                   list came back with all sixteen columns still present. 072's door survived.
--                                 * `set user_id = '<another account>'` on that row → **42501 permission denied for
--                                   table marketplace_vendors** — and that answer came from 039's *column* list, not
--                                   from 073's WITH CHECK, because `user_id` was never in it. The two doors now
--                                   stand one behind the other, which is the honest way to read this: the expected
--                                   "new row violates row-level security policy" would only surface on a table that
--                                   grants `user_id`, so the check is the backstop for the day someone widens the
--                                   list, not the thing that stopped this particular attempt.
--                                 * the same `set latitude` as an unrelated login → **0 rows written**. The USING
--                                   clause makes the row invisible, so the statement is accepted and changes
--                                   nothing — which is why the probe counts the row rather than trusting that no
--                                   error was raised.
--   The last-owner guard      → `kuikar_members_update(<the only active owner>, 'helper', null, null)`, called as
--                               that owner → **42501: The last owner of a place cannot be demoted from it. Make
--                               somebody else an owner first.** With a second active owner added to the same place,
--                               the identical call returned the row reading `helper` — so the guard binds on the last
--                               owner and not on every owner. Both attempts ran inside a nested BEGIN/EXCEPTION that
--                               raised on purpose; afterwards the roster counted 8 members and 8 owners, exactly as
--                               before, and no row carried the probe's label.
--
--   Worth knowing, found while writing the guard test: `kuikar_members_org_user_idx` is unique on
--   `(org_id, user_id)`, so one account cannot hold two member rows in the same workspace. The first version of
--   this control tried to add the shop's own account a second time and stopped on that index — which is a fact
--   about 068's design worth having written down, not a hole.
--
--   And the lock on the ledger did not lock the tool out: after RLS went on and every browser privilege came off
--   `public.kuikar_migrations`, `node tools/db.mjs status` still reads it and still writes to it, because it
--   arrives as `postgres`, which owns the table. The ledger counted 72 rows immediately after, so closing it cost
--   no history. Re-recording one checksum with `adopt <NNN>` walks 001…NNN as separate requests and the Management
--   API throttled it part-way; a single `update … set checksum` for that one row is the same statement the tool
--   makes and does not disturb `applied_at`.
--
-- ─── Rollback ───────────────────────────────────────────────────────────────────
--   -- The two policies, as 039 and 045 left them:
--   drop policy if exists market_vendors_update_own on public.marketplace_vendors;
--   create policy market_vendors_update_own on public.marketplace_vendors
--       for update to public using (user_id = (select auth.uid()));
--   drop policy if exists job_employers_update_own on public.job_employers;
--   create policy job_employers_update_own on public.job_employers
--       for update to public using (user_id = (select auth.uid()));
--
--   -- The ledger:
--   alter table public.kuikar_migrations disable row level security;
--   grant all on public.kuikar_migrations to anon, authenticated;   -- back to the legacy default 073 closed
--
--   -- The guard: re-run 068. Its body, without 073's test, is the whole of that file's fourth section.
--
--   -- Grants withdrawn by the loop are not re-issued one at a time here, and that is the point of taking them:
--   -- the way back is Supabase's own default-privileges reset, not a hand-written list that would have to be
--   -- correct about 372 rows. Nothing in the app needs them — rule 2 is the argument that they were already dead.
