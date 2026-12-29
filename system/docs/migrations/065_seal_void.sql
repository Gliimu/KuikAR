-- ============================================================================
-- 065_seal_void.sql
-- A door's word cannot be un-said by a person.
--
-- 062 marked three kinds `automated` and rebuilt `kuikar_record_attest` so a person may no
-- longer attach "a till receipt" to a file of their own. That closed the way in. This closes
-- the way out.
--
-- `kuikar_record_void` asks one question of a caller: are you the witness named on this row,
-- and can you type the name the business holds for you? For a seal the till wrote, the answer
-- is yes — `attested_by` is the attendant who rang the sale, because that is the honest answer
-- to "who stood behind this counter". So without this guard, the person whose sale it was
-- could end the witness of it, and a customer holding a slip reading RP-3F9A2C41 would find
-- the record saying KuikAR withdrew it.
--
-- That is not what an ending means. An ending is a person taking back a claim *they* made about
-- a file they hold. A seal is not a claim about a file — it is the product stating that a
-- particular row was written at a particular moment, and only the door that writes it could
-- honestly say otherwise. If a sale was wrong, the correction belongs on the sale: the row is
-- amended or a returning entry is made, and the seal of what was originally rung up stays,
-- because it is still true that this is what was written.
--
-- One condition added, nothing else touched: same signature, same grants, same wording of every
-- other branch.
-- ============================================================================

begin;

create or replace function public.kuikar_record_void(
  p_user uuid,
  p_ref uuid,
  p_name text,
  p_ip text,
  p_agent text
) returns table (id uuid, code text, recorded_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_proof record;
  v_name text;
  v_code text;
  v_row record;
begin
  if p_user is null then
    return;
  end if;

  select * into v_proof from public.kuikar_record_proofs
    where kuikar_record_proofs.id = p_ref
      and action = 'attest'
      and attested_by = p_user;
  if not found then
    return;
  end if;

  -- 065: a kind the doors write themselves is not a person's claim to withdraw. The name on the
  -- row says who was standing at the counter, not who chose the words — the words came from the
  -- stored columns, in the order this platform fixed.
  if exists (
    select 1 from public.kuikar_record_kinds
      where kuikar_record_kinds.code = v_proof.kind_code
        and kuikar_record_kinds.automated
  ) then
    return;
  end if;

  if exists (select 1 from public.kuikar_record_proofs where ref_id = p_ref) then
    return;
  end if;

  -- The typed name has to be the one the business already holds for them, which is
  -- what makes this a person standing up and saying so rather than a button pressed.
  select upper(btrim(full_name)) into v_name from public.profiles where profiles.id = p_user;
  if v_name is null or v_name <> upper(btrim(coalesce(p_name, ''))) then
    return;
  end if;

  loop
    v_code := 'RP-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
    exit when not exists (
      select 1 from public.kuikar_record_proofs where kuikar_record_proofs.code = v_code
    );
  end loop;

  insert into public.kuikar_record_proofs (
    code, action, ref_id, kind_code, kind_label, vertical, digest, byte_length, media,
    happened_at, organization_id, org_name, attested_by, attester_name, attester_role,
    ip_address, user_agent
  ) values (
    v_code, 'void', v_proof.id, v_proof.kind_code, v_proof.kind_label,
    v_proof.vertical, v_proof.digest, v_proof.byte_length, v_proof.media,
    v_proof.happened_at, v_proof.organization_id, v_proof.org_name,
    p_user, v_name, v_proof.attester_role,
    coalesce(p_ip, ''), left(coalesce(p_agent, ''), 400)
  ) returning kuikar_record_proofs.id,
              kuikar_record_proofs.code,
              kuikar_record_proofs.created_at
    into v_row;

  return query select v_row.id, v_row.code, v_row.created_at;
end;
$fn$;

comment on function public.kuikar_record_void(uuid, uuid, text, text, text) is
  'ends a proof a person attested themselves. Refuses a row whose kind is automated (062/065): the till, the board and the signing page speak for their own papers, and an attendant may correct a sale rather than un-sign the witness of it.';

commit;

-- Verification:
--   -- a hand-made proof still ends:
--   --   select * from public.kuikar_record_void('<the attester uuid>',
--   --     '<that proof id>', '<their FULL NAME as the profile holds it>', '', '');   => one row
--   -- a sealed one does not:
--   --   select * from public.kuikar_record_void('<the attendant uuid>',
--   --     '<a sale proof id>', '<their FULL NAME>', '', '');                        => no rows
--   select p.proname, pg_get_function_arguments(p.oid)
--     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--     where n.nspname = 'public' and p.proname = 'kuikar_record_void';
--
-- Rollback:
--   re-run the function block from 059_records.sql unchanged (it is the same body without the
--   automated check), and delete this file from the ledger:
--     delete from public.kuikar_migrations where name = '065_seal_void.sql';
