-- ============================================================================
-- 066_sale_correction.sql
-- The door that takes a wrong sale back, and says that it did.
--
-- A till is stood at by a person in a hurry. Someone is keyed twice, a price is typed with an
-- extra zero, cash is recorded as a transfer, and the customer has already walked out with the
-- slip. 062 sealed that slip's words and 065 then refused to let anybody end the witness of it,
-- both on the same promise: *if a sale was wrong, the correction belongs on the sale*. This is
-- that door, which until now did not exist — a business could delete its own till rows only by
-- asking KuikAR, and nothing in the product recorded that a figure had been taken back.
--
-- Four rules, and each one exists because the alternative was worse:
--
--   1. **The sale row leaves, and a correction row arrives in its place.** 061 wrote
--      `kuikar_bill_day_debit` for exactly this moment, and a business must not pay a turnover
--      charge for money it handed back. The deleted row is not lost: its whole stored shape is
--      copied into `receipt` before it goes, including the reference its slip printed, and section
--      4b uses that copy so the customer's slip stays checkable after the row it was built from
--      has been taken back.
--   2. **The original seal stays.** 065's whole argument is that a till seal states "these
--      words were written at this moment", which remains true however wrongly. A correction
--      therefore adds its own sealed row rather than withdrawing the first: two facts, both
--      kept — the shop rang this up, and the shop took it back and said why.
--   3. **A reason is not optional.** Three characters minimum, and it is part of the sealed
--      words, so a correction cannot be filed as a button press. An unexplained figure in a
--      ledger is the thing auditors actually ask about.
--   4. **Only a manager or an admin, on their own business's row.** An attendant who mis-keys
--      a sale asks the person who can correct it, which is the same line 020 drew around
--      Analytics: the till writes, the back office edits what the till wrote.
--
-- A correction is one of two things. `void` takes the sale back — the money off its day, the
-- counted stock onto the shelf. `replace` takes it back and re-rings it from lines the manager
-- supplies, so the customer's new slip is a real sale row with its own seal, and the day moves
-- by the difference rather than to zero. The second sale may itself be corrected once, the same
-- way; a chain is two rows, not an edit.
--
-- `kuikar_sale_correct` is SECURITY DEFINER because it must cross a row boundary no browser may
-- hop: it reads a sale, writes a correction, returns stock and deletes the sale in one
-- statement. That makes it the one place the rules live, so it does its own checks — role,
-- business, and the 037 hold before a re-ring, since a definer body walks straight past the
-- policy that keeps an unpaid till closed. Everything it takes from the caller is bounded, and
-- nothing it writes about the person comes from the caller: the name and the role are read out
-- of `profiles`, exactly as 059 reads a witness.
--
-- The words a correction seals are built from its own fixed columns, never from the `receipt`
-- snapshot. A jsonb timestamp prints differently depending on how it landed, and a fingerprint
-- that cannot be produced again from the row it describes is a claim, not a witness.
--
-- This file also corrects one thing 062 left in the wrong order, which section 0 explains: a
-- receipt was sealed before the attendant was written into its row, so the words could not be
-- said again from the row they describe. Fixing the order now, while nothing has been sealed, is
-- free. Fixing it after a thousand slips have gone out is a migration with a ledger row in it.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 0. A firing order that tells the truth --------------------------------------
-- Postgres fires same-timing row triggers in alphabetical order of the trigger's *name*, so on
-- `sales` the seal (`kuikar_seal_sale`) was firing before the attendant was stamped
-- (`sale_attendant_stamp`, from 035). A browser's sale insert never carries `attendant_id` — the
-- stamp supplies it — so every receipt sealed its words with an empty `attendant=` line while the
-- row that landed in the ledger held a uuid, and the same row re-read later would not produce the
-- digest stored against it. Nothing is sealed wrongly about the money; the witness simply named
-- nobody.
--
-- The order is fixed rather than the rule: 035's function is re-attached under a name that sorts
-- ahead, so the stamp still belongs to 035 and the seal still reads `new` as it stands. Renaming
-- the trigger cannot change what any row holds. (No sale row has been sealed yet — `sales` was
-- read empty on 2026-12-29 — so no existing digest is stranded by this.)
drop trigger if exists sale_attendant_stamp on public.sales;
drop trigger if exists kuikar_attendant_stamp on public.sales;
create trigger kuikar_attendant_stamp
  before insert on public.sales
  for each row
  execute function public.stamp_sale_attendant();

-- 1. The vocabulary gains a door's word ------------------------------------------
insert into public.kuikar_record_kinds (code, label, vertical, blurb, hint, sort, automated) values
  ('sale_correction', 'A sale correction', 'commerce',
   'A wrong sale the business took back, and the reason it gave.',
   'Sealed when a manager corrects a sale. You do not record these yourself.', 230, true)
on conflict (code) do update set
  label = excluded.label, vertical = excluded.vertical, blurb = excluded.blurb,
  hint = excluded.hint, sort = excluded.sort, automated = excluded.automated;

-- 2. The corrections ledger -------------------------------------------------------
-- Append-only, like every other record this platform keeps: no update policy, no delete
-- policy, and one row per sale so "corrected twice" is not a way to bury a figure.
create table if not exists public.kuikar_sale_corrections (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,

  -- The sale this answers. Kept as a plain uuid: the row itself is gone, which is the point.
  sale_id          uuid not null unique,
  action           text not null check (action in ('void', 'replace')),
  reason           text not null check (char_length(btrim(reason)) between 3 and 300),

  -- What left the day, and what the slip had said. `naira` is zero for a Market sale: the
  -- till never billed that money, so it has nothing to give back (060 marked the row).
  naira            numeric(14,2) not null default 0 check (naira >= 0),
  sale_total       numeric(14,2) not null check (sale_total >= 0),
  sale_at          timestamptz not null,
  sale_source      text not null,

  -- The deleted row as it was stored, lines and all. Written for a human reader, and
  -- deliberately not hashed.
  receipt          jsonb not null,
  receipt_code     text,
  replacement_id   uuid,
  replacement_code text,
  proof_code       text,

  corrected_by     uuid references auth.users (id) on delete set null,
  corrector_name   text not null,
  corrector_role   text not null,
  created_at       timestamptz not null default now()
);

create index if not exists kuikar_sale_corrections_org_idx
  on public.kuikar_sale_corrections (organization_id, created_at desc);
-- The Records door holds a slip's reference and must be able to say what became of it.
create index if not exists kuikar_sale_corrections_receipt_idx
  on public.kuikar_sale_corrections (receipt_code) where receipt_code is not null;

comment on table public.kuikar_sale_corrections is
  'Every sale this platform took back, with the reason and the person who gave it. The sale row is gone; this row and the proof it sealed are the record that it existed and was withdrawn.';
comment on column public.kuikar_sale_corrections.receipt is
  'The deleted sales row, stored whole. It is the reader''s copy of what was rung up, and after section 4b it is also the only thing a voided slip can be re-derived from.';
comment on column public.kuikar_sale_corrections.receipt_code is
  'The RP reference the original slip printed, so a customer holding a voided receipt is told the truth about it instead of a silent match.';

-- 3. Who may read -----------------------------------------------------------------
alter table public.kuikar_sale_corrections enable row level security;

drop policy if exists kuikar_sale_corrections_read on public.kuikar_sale_corrections;
create policy kuikar_sale_corrections_read on public.kuikar_sale_corrections
  for select to authenticated
  using (
    corrected_by = auth.uid()
    or (
      organization_id = public.current_org_id()
      and public.current_user_role() in ('manager', 'admin')
    )
  );

revoke insert, update, delete on table public.kuikar_sale_corrections from anon, authenticated;
grant select on table public.kuikar_sale_corrections to authenticated;

-- 4. The canonical words ----------------------------------------------------------
-- Same recipe as 062: CR/LF scrubbed to spaces, money at two decimals, the instant in UTC with
-- a trailing Z. Only named columns of this row, so anyone holding it can say these lines again.
create or replace function public.kuikar_correction_words(p_corr public.kuikar_sale_corrections) returns text
language sql stable
set search_path = public
as $fn$
  select 'KUIKAR-CORRECTION/1' || chr(10)
      || 'correction=' || p_corr.id::text || chr(10)
      || 'at=' || to_char(p_corr.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || chr(10)
      || 'business=' || p_corr.organization_id::text || chr(10)
      || 'sale=' || p_corr.sale_id::text || chr(10)
      || 'receipt=' || public.kuikar_word(p_corr.receipt_code) || chr(10)
      || 'action=' || p_corr.action || chr(10)
      || 'reason=' || public.kuikar_word(p_corr.reason) || chr(10)
      || 'sold_at=' || to_char(p_corr.sale_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || chr(10)
      || 'sold_total=' || to_char(p_corr.sale_total, 'FM9999999999999990.00') || chr(10)
      || 'naira=' || to_char(p_corr.naira, 'FM9999999999999990.00') || chr(10)
      || 'source=' || public.kuikar_word(p_corr.sale_source) || chr(10)
      || 'by=' || coalesce(p_corr.corrected_by::text, '') || chr(10)
      || 'name=' || public.kuikar_word(p_corr.corrector_name) || chr(10)
      || 'role=' || public.kuikar_word(p_corr.corrector_role);
$fn$;

comment on function public.kuikar_correction_words(public.kuikar_sale_corrections) is
  'the words a correction is sealed over, rebuildable from the stored row alone (066)';

-- 4b. The slip the customer kept --------------------------------------------------
-- 062 made a receipt's words re-derivable from its own row, and this door deletes that row. The
-- proof outlives it (065 refused to let a seal be withdrawn, and for the right reason) but nothing
-- could say the words behind it again, which leaves a holder with a reference nobody can check —
-- exactly the thing 062 was written against.
--
-- The snapshot answers it. `jsonb_populate_record` is a full-fidelity cast back to the row type,
-- not a display format: the money returns as the numeric it was and the instant as the timestamptz
-- it was, so `kuikar_receipt_words` yields the same characters, and therefore the same digest, that
-- it yielded before the delete. The correction's own seal never leans on this — section 4 stands on
-- its named columns whatever happens to the jsonb.
create or replace function public.kuikar_correction_receipt_words(p_corr public.kuikar_sale_corrections) returns text
language sql stable
set search_path = public
as $fn$
  select public.kuikar_receipt_words(jsonb_populate_record(null::public.sales, p_corr.receipt));
$fn$;

comment on function public.kuikar_correction_receipt_words(public.kuikar_sale_corrections) is
  'the words of the sale this correction took back, rebuilt from the snapshot once the sales row is gone (066)';

-- 5. The door ---------------------------------------------------------------------
create or replace function public.kuikar_sale_correct(
  p_sale uuid,
  p_action text,
  p_reason text,
  p_items jsonb default null,
  p_payment_method text default null,
  p_payment_note text default null
) returns table (
  id uuid,
  code text,
  sale_id uuid,
  action text,
  naira numeric,
  replacement_id uuid,
  replacement_code text,
  recorded_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_user      uuid := auth.uid();
  v_profile   record;
  v_org_name  text;
  v_sale      public.sales;
  v_corr      public.kuikar_sale_corrections;
  v_lines     jsonb;
  v_word      record;
  v_new_total numeric := 0;
  v_code      text;
  v_new_id    uuid;
  v_new_code  text;
  v_act       text := lower(btrim(coalesce(p_action, '')));
  v_why       text := btrim(coalesce(p_reason, ''));
begin
  -- 1. Who is asking, and may they.
  if v_user is null then
    raise exception 'Sign in to the business first' using errcode = '28000';
  end if;

  select full_name, role, organization_id into v_profile
    from public.profiles where profiles.id = v_user;
  if not found or v_profile.organization_id is null then
    raise exception 'This login has no business behind it' using errcode = '28000';
  end if;
  -- The line 020 drew around the ledger: whoever rang a sale may not be the one to unring it.
  if v_profile.role not in ('manager', 'admin') then
    raise exception 'Only a manager or an admin can correct a sale. Ask yours — this one stays on the record either way.'
      using errcode = '42501';
  end if;

  -- 2. What is being corrected.
  if v_act not in ('void', 'replace') then
    raise exception 'Say whether the sale is being voided or re-rung';
  end if;
  if char_length(v_why) < 3 then
    raise exception 'Write a short reason — it is sealed with the correction';
  end if;
  if char_length(v_why) > 300 then
    raise exception 'Keep the reason under 300 characters';
  end if;

  select * into v_sale from public.sales
    where sales.id = p_sale
    for update;
  if not found then
    raise exception 'That sale is not in the ledger any more';
  end if;
  if v_sale.organization_id is distinct from v_profile.organization_id then
    raise exception 'That sale belongs to another business' using errcode = '42501';
  end if;
  if exists (select 1 from public.kuikar_sale_corrections
              where kuikar_sale_corrections.sale_id = v_sale.id) then
    raise exception 'That sale has already been corrected. Correct the replacement if it is wrong too.';
  end if;

  select name into v_org_name from public.organizations
    where organizations.id = v_sale.organization_id;

  -- 3. The replacement lines, validated here rather than trusted from a browser.
  if v_act = 'replace' then
    if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 200 then
      raise exception 'A re-ring needs its lines: between one and two hundred';
    end if;

    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'id',   case when coalesce(l ->> 'id', '') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
                          then (l ->> 'id')::uuid end,
             'name', left(public.kuikar_word(coalesce(l ->> 'name', l ->> 'title', '')), 120),
             'qty',  ceil(coalesce((l ->> 'qty')::numeric, (l ->> 'quantity')::numeric, 0))::int,
             'price', round(coalesce((l ->> 'price')::numeric, 0), 2)
           )) order by ord) into v_lines
      from jsonb_array_elements(p_items) with ordinality as lines(l, ord);

    if exists (select 1 from jsonb_array_elements(v_lines) l
                where coalesce(l ->> 'name', '') = ''
                   or coalesce((l ->> 'qty')::numeric, 0) < 1
                   or coalesce((l ->> 'price')::numeric, 0) < 0) then
      raise exception 'Every line needs a name, a quantity of at least one and a price';
    end if;

    select coalesce(sum((l ->> 'qty')::numeric * (l ->> 'price')::numeric), 0) into v_new_total
      from jsonb_array_elements(v_lines) l;
    v_new_total := round(v_new_total, 2);
    if v_new_total <= 0 then
      raise exception 'A re-rung sale has to come to something';
    end if;

    -- A definer body walks past the 037 policy, so the hold is asked about here. A void is
    -- always allowed: putting money back is not trading.
    if not public.till_is_open() then
      raise exception 'The till is held while the bill is unpaid, so a sale cannot be re-rung. Void it instead, and re-ring it once the bill is settled.';
    end if;
  end if;

  -- 4. The correction row, then its seal over the stored row.
  insert into public.kuikar_sale_corrections (
    organization_id, sale_id, action, reason, naira, sale_total, sale_at, sale_source,
    receipt, receipt_code, corrected_by, corrector_name, corrector_role
  ) values (
    v_sale.organization_id, v_sale.id, v_act, v_why,
    case when coalesce(v_sale.source, 'till') = 'till'
         then greatest(round(coalesce(v_sale.total_amount, 0), 2), 0) else 0 end,
    round(coalesce(v_sale.total_amount, 0), 2), v_sale.created_at,
    coalesce(v_sale.source, 'till'),
    to_jsonb(v_sale), v_sale.proof_code,
    v_user,
    coalesce(nullif(btrim(v_profile.full_name), ''), 'A member'),
    v_profile.role
  ) returning * into v_corr;

  -- The seal is best effort, exactly as 062 made it: a ledger row with no reference is a gap
  -- that can be counted, whereas a failed hash that aborts the statement would leave a wrong
  -- sale standing because the bookkeeping could not keep up.
  begin
    v_code := public.kuikar_record_seal(
      'sale_correction',
      public.kuikar_correction_words(v_corr),
      v_corr.organization_id,
      coalesce(v_org_name, ''),
      v_user,
      v_sale.created_at
    );
  exception when others then
    v_code := null;
  end;

  if v_code is not null then
    update public.kuikar_sale_corrections
       set proof_code = v_code
     where kuikar_sale_corrections.id = v_corr.id;
    v_corr.proof_code := v_code;
  end if;

  -- 5. Stock back, then the row itself. The delete is what moves the day: 061's
  --    kuikar_bill_day_debit fires under it, so the bill stops owing money nobody kept.
  if coalesce(v_sale.source, 'till') = 'till' then
    update public.items
       set stock = coalesce(items.stock, 0) + x.qty
      from (
        select (l ->> 'id')::uuid as item_id,
               ceil(coalesce((l ->> 'qty')::numeric, (l ->> 'quantity')::numeric, 0))::int as qty
          from jsonb_array_elements(case when jsonb_typeof(v_sale.items) = 'array'
                                         then v_sale.items else '[]'::jsonb end) l
         where jsonb_typeof(l) = 'object'
           and coalesce(l ->> 'id', '') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
           and coalesce((l ->> 'qty')::text, (l ->> 'quantity')::text, '0') ~ '^[0-9]+(\.[0-9]+)?$'
      ) x
     where items.id = x.item_id
       and items.organization_id = v_sale.organization_id
       and items.stock is not null
       and x.qty > 0;
  end if;

  delete from public.sales where sales.id = v_sale.id;

  -- 6. The re-ring, whose own insert carries the attendant stamp and the receipt seal.
  if v_act = 'replace' then
    insert into public.sales (
      attendant_name, total_amount, items, organization_id,
      payment_method, payment_note, source
    ) values (
      coalesce(nullif(btrim(v_profile.full_name), ''), v_sale.attendant_name),
      v_new_total, v_lines, v_sale.organization_id,
      coalesce(nullif(btrim(coalesce(p_payment_method, '')), ''), v_sale.payment_method),
      coalesce(nullif(btrim(coalesce(p_payment_note, '')), ''), v_sale.payment_note),
      v_sale.source
    ) returning sales.id, sales.proof_code into v_new_id, v_new_code;

    update public.kuikar_sale_corrections
       set replacement_id = v_new_id, replacement_code = v_new_code
     where kuikar_sale_corrections.id = v_corr.id;
    v_corr.replacement_id := v_new_id;
    v_corr.replacement_code := v_new_code;

    -- The corrected lines are what leave the shelf now, so stock follows the sale the customer
    -- keeps rather than the one that was withdrawn.
    if coalesce(v_sale.source, 'till') = 'till' then
      update public.items
         set stock = greatest(coalesce(items.stock, 0) - x.qty, 0)
        from (
          select (l ->> 'id')::uuid as item_id,
                 coalesce((l ->> 'qty')::numeric, 0)::int as qty
            from jsonb_array_elements(v_lines) l
           where coalesce(l ->> 'id', '') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
             and coalesce((l ->> 'qty')::text, '0') ~ '^[0-9]+(\.[0-9]+)?$'
        ) x
       where items.id = x.item_id
         and items.organization_id = v_sale.organization_id
         and items.stock is not null
         and x.qty > 0;
    end if;
  end if;

  return query select
    v_corr.id, v_corr.proof_code, v_corr.sale_id, v_corr.action, v_corr.naira,
    v_corr.replacement_id, v_corr.replacement_code, v_corr.created_at;
end;
$fn$;

comment on function public.kuikar_sale_correct(uuid, text, text, jsonb, text, text) is
  'the one way a sale is taken back: role and business checked here, the row snapshotted and sealed as a correction, stock returned, the sale deleted so 061 lowers the day, and a re-ring written as a new sealed sale when one is asked for (066)';

grant execute on function public.kuikar_correction_words(public.kuikar_sale_corrections) to authenticated, service_role;
grant execute on function public.kuikar_correction_receipt_words(public.kuikar_sale_corrections) to authenticated, service_role;
grant execute on function public.kuikar_sale_correct(uuid, text, text, jsonb, text, text) to authenticated;
revoke all on function public.kuikar_sale_correct(uuid, text, text, jsonb, text, text) from anon, public;

commit;

-- Verification:
--   -- the order the till rows are written in, stamp first:
--   select tgname from pg_trigger
--     where tgrelid = 'public.sales'::regclass and not tgisinternal order by tgname;
--     -- expect kuikar_attendant_stamp, kuikar_bill_day_credit, kuikar_bill_day_debit, kuikar_seal_sale
--   select tgname from pg_trigger
--     where tgrelid = 'public.kuikar_sale_corrections'::regclass and not tgisinternal;  -- expect none
--   select code, label, automated from public.kuikar_record_kinds where code = 'sale_correction';
--   select column_name from information_schema.columns
--     where table_name = 'kuikar_sale_corrections' order by ordinal_position;
--   select polname from pg_policy where polrelid = 'public.kuikar_sale_corrections'::regclass;
--   select proname from pg_proc where proname in ('kuikar_sale_correct', 'kuikar_correction_words');
--
-- Rollback:
--   drop function if exists public.kuikar_sale_correct(uuid, text, text, jsonb, text, text);
--   drop function if exists public.kuikar_correction_words(public.kuikar_sale_corrections);
--   drop table if exists public.kuikar_sale_corrections;
--   delete from public.kuikar_record_kinds where code = 'sale_correction';
--   drop trigger if exists kuikar_attendant_stamp on public.sales;
--   create trigger sale_attendant_stamp on public.sales
--     before insert for each row execute function public.stamp_sale_attendant();
--   delete from public.kuikar_migrations where name = '066_sale_correction.sql';
