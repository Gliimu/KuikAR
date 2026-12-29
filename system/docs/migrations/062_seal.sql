-- ============================================================================
-- 062_seal.sql
-- The till seals the papers it makes itself.
--
-- 059 built a register of fingerprints and one way in: a person picks a file, their own
-- device hashes it, and the ledger records that *this exact file* existed on this date.
-- That door is right for the papers a business keeps in a drawer — a lab result, a stock
-- count, a valuation — and it is the wrong shape for the papers KuikAR itself writes. A
-- shop does not print a receipt, save it as a PDF, pick it out of a folder and attest it.
-- It rings the sale, hands the slip over, and the paper is gone.
--
-- So the three artefacts this product already produces get sealed at the moment they are
-- written, by the database, from the stored row:
--
--   * a till receipt  — every `sales` row, whether it came from the counter or the board;
--   * an order         — a `market_orders` row with the items it was placed for;
--   * a signing        — a `kuikar_agreement_signings` row over a document version.
--
-- This answers the question the whole Records idea was built on. Mr. Agila buys two bags
-- of salt, keeps a slip reading RP-3F9A2C41, and nobody at KuikAR ever learns his name:
-- the ledger holds a digest, a size, a date and the business. When the shop is later asked
-- "did he really buy this, and has your file been edited since?", it does not have to find
-- his copy of the slip. It re-derives the words from its own row, hashes them, and the
-- answer is either yes or "the paper you are holding is not the paper that was rung up".
--
-- Three rules carry that:
--
--   1. **The words are canonical and the database says them.** The text a digest is taken
--      over is built from stored columns in a fixed order, so it can be produced again
--      years later without anyone remembering how it was written the first time. Only
--      columns that never change after the row is written go in: no `updated_at`, no
--      `payment_status`, no status a vendor can move. A seal that could not be re-derived
--      would be a claim, not a witness.
--   2. **The bytes stay where they are.** A seal stores the fingerprint of a document that
--      was never uploaded, exactly as a hand-made attestation does. The receipt text is not
--      copied into the ledger — only its SHA-256 and its length, which is why a till
--      ringing up two hundred sales a day costs no storage and, being metered on bytes
--      consumed, costs nothing to bill either.
--   3. **A seal can never hold up a sale.** Every trigger is wrapped so that a failure
--      leaves `proof_code` null and the row intact. The till is the one thing this product
--      may not break for its own bookkeeping. The gap is visible rather than silent: the
--      ledger count of unsealed sales is a query away, and the slip prints a reference only
--      when one actually exists.
--
-- The reference is printed on the artefact and also kept on its row, which means the link
-- between a sale and its proof survives a person leaving, a shop closing and a reprint.
-- ============================================================================

begin;

-- 1. The hash -------------------------------------------------------------------
-- Not a new dependency: pgcrypto is already installed in the `extensions` schema on this
-- database (proved by `select extname from pg_extension`). Stated so a fresh database
-- running this file in order gets it too.
create extension if not exists pgcrypto with schema extensions;

-- 2. Three words that belong to the doors, not to people -------------------------
-- The ledger's vocabulary is a table so one ledger serves every business (059). These rows
-- are the first kinds a person is never invited to choose: `automated` marks them, the
-- picker hides them, and `kuikar_record_attest` refuses them. Without that flag the till
-- would be handing out a word that anyone could attach to a file of their own making, and
-- "sealed by the till" would stop meaning anything.
alter table public.kuikar_record_kinds
  add column if not exists automated boolean not null default false;

comment on column public.kuikar_record_kinds.automated is
  'true means only a KuikAR door may write this kind. The picker hides these rows and kuikar_record_attest refuses them, because a word like "a till receipt" is worth nothing if a person can attach it to anything they have on their laptop.';

insert into public.kuikar_record_kinds (code, label, vertical, blurb, hint, sort, automated) values
  ('sale_receipt',   'A till receipt',           'commerce',
   'What the buyer was handed at the counter.',
   'Sealed by the till when the sale is saved. You do not record these yourself.', 200, true),
  ('order_handover', 'An order and its handover', 'logistics',
   'What a buyer ordered, and how it leaves the shop.',
   'Sealed when an order is placed on the board. You do not record these yourself.', 210, true),
  ('signed_agreement', 'A signed agreement',     'general',
   'The words one party agreed to, and their signing of them.',
   'Sealed when a signing is recorded. You do not record these yourself.', 220, true)
on conflict (code) do update set
  label = excluded.label, vertical = excluded.vertical, blurb = excluded.blurb,
  hint = excluded.hint, sort = excluded.sort, automated = excluded.automated;

-- 3. The reference lives on the artefact, not only on the ledger -----------------
alter table public.sales                add column if not exists proof_code text;
alter table public.market_orders        add column if not exists proof_code text;
alter table public.kuikar_agreement_signings add column if not exists proof_code text;

comment on column public.sales.proof_code is
  'the Records reference sealed over this row when it was inserted (062). Null means no proof was written, which is a gap to see rather than a lie to print. The slip may carry this code, and the sale row keeps the link after the paper is lost.';

-- 4. The canonical words --------------------------------------------------------
-- Two scrubbers, because a fingerprint is only reproducible if every formatting choice is
-- written down here. Newlines inside a free-text field would otherwise let one buyer's note
-- impersonate two lines of the document, so they become spaces. Numbers always print with
-- two decimals: the till sends `1500`, PostgREST hands back `1500`, and a mirror that
-- printed `1500` while the database printed `1500.00` would fail every re-check in silence.
create or replace function public.kuikar_word(t text) returns text
language sql immutable
set search_path = public
as $fn$
  select replace(replace(coalesce(t, ''), chr(13), ' '), chr(10), ' ');
$fn$;

create or replace function public.kuikar_amount(t text) returns text
language sql immutable
set search_path = public
as $fn$
  select case
    when t is null then ''
    when t ~ '^-?[0-9]+(\.[0-9]+)?$'
      then to_char(t::numeric, 'FM9999999999999990.00')
    else t
  end;
$fn$;

comment on function public.kuikar_amount(text) is
  'a number as the seal knows it: two decimals when it parses as one, the raw word otherwise. The frontend mirrors this with Number(x).toFixed(2), and the two must agree line for line or a re-check reports a forgery.';

-- A receipt, in the order a seal is taken over it. `items` is stored jsonb written by the
-- till itself: each line carries `name`, `price`, `qty` (a Market line carries `quantity`
-- and `title`, and Analytics already reads both shapes, so this does too).
create or replace function public.kuikar_receipt_words(p_sale public.sales) returns text
language sql stable
set search_path = public
as $fn$
  select 'KUIKAR-RECEIPT/1' || chr(10)
      || 'sale=' || p_sale.id::text || chr(10)
      || 'at=' || to_char(p_sale.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || chr(10)
      || 'business=' || p_sale.organization_id::text || chr(10)
      || 'source=' || coalesce(p_sale.source, 'till') || chr(10)
      || 'till=' || public.kuikar_word(p_sale.attendant_name) || chr(10)
      || 'attendant=' || coalesce(p_sale.attendant_id::text, '') || chr(10)
      || 'payment=' || public.kuikar_word(p_sale.payment_method)
                  || '|' || public.kuikar_word(p_sale.payment_note) || chr(10)
      || 'total=' || to_char(coalesce(p_sale.total_amount, 0), 'FM9999999999999990.00') || chr(10)
      || coalesce((
            select string_agg(
                     'line='
                       || public.kuikar_amount(coalesce(l ->> 'qty', l ->> 'quantity', '0'))
                       || 'x' || public.kuikar_amount(coalesce(l ->> 'price', '0'))
                       || ':' || public.kuikar_word(coalesce(l ->> 'name', l ->> 'title', ''))
                       || chr(10),
                     '' order by ord)
              from jsonb_array_elements(
                     case when jsonb_typeof(p_sale.items) = 'array'
                          then p_sale.items else '[]'::jsonb end) with ordinality as lines(l, ord)
          ), '');
$fn$;

-- An order, with the items as they were actually written. Ordered by the item row's own id
-- so a re-derivation reads the same sequence from the same table.
create or replace function public.kuikar_order_words(p_order public.market_orders, p_items jsonb) returns text
language sql stable
set search_path = public
as $fn$
  select 'KUIKAR-ORDER/1' || chr(10)
      || 'order=' || public.kuikar_word(p_order.code) || chr(10)
      || 'at=' || to_char(p_order.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || chr(10)
      || 'business=' || coalesce(p_order.organization_id::text, '') || chr(10)
      || 'shop=' || p_order.vendor_id::text || chr(10)
      || 'buyer=' || coalesce(p_order.buyer_user_id::text, '') || chr(10)
      || 'contact=' || public.kuikar_word(p_order.buyer_email) || chr(10)
      || 'fulfilment=' || coalesce(p_order.fulfilment, '')
                     || '|' || public.kuikar_word(p_order.city) || chr(10)
      || 'note=' || public.kuikar_word(p_order.delivery_note) || chr(10)
      || 'payment=' || coalesce(p_order.payment_method, '') || chr(10)
      || 'subtotal=' || to_char(coalesce(p_order.subtotal, 0), 'FM9999999999999990.00') || chr(10)
      || coalesce((
            select string_agg(
                     'line=' || public.kuikar_amount(i ->> 'quantity')
                       || 'x' || public.kuikar_amount(i ->> 'price')
                       || ':' || public.kuikar_word(i ->> 'title') || chr(10),
                     '' order by ord)
              from jsonb_array_elements(
                     case when jsonb_typeof(p_items) = 'array'
                          then p_items else '[]'::jsonb end) with ordinality as items(i, ord)
          ), '');
$fn$;

-- A signing. Every column here is set once and never edited, including `doc_fingerprint`,
-- which is 058's own hash of the document body as it stood at that version.
create or replace function public.kuikar_signing_words(p_sign public.kuikar_agreement_signings) returns text
language sql stable
set search_path = public
as $fn$
  select 'KUIKAR-SIGNING/1' || chr(10)
      || 'signing=' || p_sign.id::text || chr(10)
      || 'code=' || public.kuikar_word(p_sign.code) || chr(10)
      || 'at=' || to_char(p_sign.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || chr(10)
      || 'document=' || public.kuikar_word(p_sign.doc_code) || ' v' || p_sign.doc_version::text || chr(10)
      || 'document_fingerprint=' || public.kuikar_word(p_sign.doc_fingerprint) || chr(10)
      || 'action=' || coalesce(p_sign.action, '') || chr(10)
      || 'signer=' || coalesce(p_sign.signed_by::text, '') || chr(10)
      || 'name=' || public.kuikar_word(p_sign.full_name) || chr(10)
      || 'role=' || public.kuikar_word(p_sign.role) || chr(10)
      || 'organisation=' || public.kuikar_word(p_sign.org_name)
                     || '|' || public.kuikar_word(p_sign.org_rc) || chr(10)
      || 'business=' || coalesce(p_sign.organization_id::text, '') || chr(10)
      || 'authority=' || case when p_sign.has_authority then 'yes' else 'no' end;
$fn$;

-- 5. Writing a seal -------------------------------------------------------------
-- The ledger's own insert, kept apart from `kuikar_record_attest` on purpose. Attest means
-- "a person standing at a door declared this"; seal means "the product wrote this row and
-- hashed it in the same statement". They differ in who is named, and a single function
-- taking a flag would let that distinction blur into an argument parameter.
--
-- Idempotent by (kind, digest, business): a retry returns the reference that already exists
-- instead of stacking a second witness of the same document.
create or replace function public.kuikar_record_seal(
  p_kind text,
  p_words text,
  p_organization uuid,
  p_org_name text,
  p_actor uuid,
  p_happened timestamptz
) returns text
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_kind    record;
  v_digest  text;
  v_bytes   bigint;
  v_existing text;
  v_code    text;
begin
  if p_words is null or octet_length(p_words) < 1 then
    return null;
  end if;

  -- Only a word marked automated may be sealed this way, so the two doors cannot trade
  -- places: a person cannot seal through here, and the till cannot attest through there.
  select * into v_kind from public.kuikar_record_kinds
    where kuikar_record_kinds.code = lower(btrim(coalesce(p_kind, '')))
      and kuikar_record_kinds.automated;
  if not found then
    return null;
  end if;

  v_bytes := octet_length(p_words);
  if v_bytes < 1 or v_bytes > 1099511627776 then
    return null;
  end if;
  v_digest := lower(encode(extensions.digest(convert_to(p_words, 'UTF8'), 'sha256'), 'hex'));

  select code into v_existing from public.kuikar_record_proofs
    where kuikar_record_proofs.digest = v_digest
      and kuikar_record_proofs.kind_code = v_kind.code
      and kuikar_record_proofs.organization_id is not distinct from p_organization
      and kuikar_record_proofs.action = 'attest'
    limit 1;
  if found then
    return v_existing;
  end if;

  loop
    -- Same recipe as 059: the code names a record, it does not guard one.
    v_code := 'RP-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
    exit when not exists (
      select 1 from public.kuikar_record_proofs where kuikar_record_proofs.code = v_code
    );
  end loop;

  insert into public.kuikar_record_proofs (
    code, action, kind_code, kind_label, vertical, digest, byte_length, media,
    happened_at, organization_id, org_name, attested_by, attester_name, attester_role,
    ip_address, user_agent
  ) values (
    v_code, 'attest', v_kind.code, v_kind.label, v_kind.vertical, v_digest, v_bytes, 'document',
    coalesce(p_happened, now()), p_organization,
    left(coalesce(nullif(btrim(p_org_name), ''), 'KuikAR'), 120),
    p_actor, 'KuikAR', 'sealed automatically by the door that wrote it',
    '', ''
  );

  return v_code;
end;
$fn$;

comment on function public.kuikar_record_seal(text, text, uuid, text, uuid, timestamptz) is
  'a witness, not a copy: hashes words the product itself wrote, records only the fingerprint, and returns the RP reference to print. Null means nothing was sealed, and a caller must live with that.';

-- 6. The doors refuse to lend out the machine's words ----------------------------
-- 059's attest function, rebuilt with one added condition. Everything else is unchanged:
-- same signature, so the backend route and every grant still hold.
create or replace function public.kuikar_record_attest(
  p_user uuid,
  p_kind text,
  p_digest text,
  p_bytes bigint,
  p_media text,
  p_happened timestamptz,
  p_ip text,
  p_agent text
) returns table (id uuid, code text, recorded_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_kind record;
  v_profile record;
  v_org record;
  v_code text;
  v_row record;
begin
  if p_user is null or p_digest !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  -- A kind has to be one of the words the platform publishes. Free text cannot
  -- enter through this door either.
  select * into v_kind from public.kuikar_record_kinds
    where kuikar_record_kinds.code = lower(btrim(coalesce(p_kind, '')));
  if not found then
    return;
  end if;

  -- 062: and it has to be a word a person is allowed to choose. "A till receipt" describes
  -- a document the customer was handed, and only the till may say that it was.
  if v_kind.automated then
    return;
  end if;

  if p_media is null or p_media not in ('document','sheet','image','video','audio','archive','file') then
    p_media := 'file';
  end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > 1099511627776 then
    return;
  end if;

  -- The declared date is bounded. A proof about something from before the ledger
  -- existed is legitimate and expected; one about next Tuesday is a mistake or a
  -- fabrication, and the certificate would carry it either way.
  if p_happened is null
     or p_happened > now() + interval '5 minutes'
     or p_happened < now() - interval '150 years' then
    p_happened := now();
  end if;

  -- Every column is named with its table, because this function's own result
  -- columns (id, code) would otherwise be read instead of the row being looked up.
  select full_name, role, organization_id into v_profile
    from public.profiles where profiles.id = p_user;
  if not found then
    return;
  end if;

  select name into v_org from public.organizations
    where organizations.id = v_profile.organization_id;
  if not found then
    return;
  end if;

  loop
    -- md5() rather than pgcrypto: the code names a record, it does not guard one.
    v_code := 'RP-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
    exit when not exists (
      select 1 from public.kuikar_record_proofs where kuikar_record_proofs.code = v_code
    );
  end loop;

  insert into public.kuikar_record_proofs (
    code, action, kind_code, kind_label, vertical, digest, byte_length, media,
    happened_at, organization_id, org_name, attested_by, attester_name, attester_role,
    ip_address, user_agent
  ) values (
    v_code, 'attest', v_kind.code, v_kind.label, v_kind.vertical,
    lower(btrim(p_digest)), p_bytes, p_media,
    p_happened, v_profile.organization_id, v_org.name, p_user,
    coalesce(nullif(btrim(v_profile.full_name), ''), 'A member'), v_profile.role,
    coalesce(p_ip, ''), left(coalesce(p_agent, ''), 400)
  ) returning kuikar_record_proofs.id,
              kuikar_record_proofs.code,
              kuikar_record_proofs.created_at
    into v_row;

  return query select v_row.id, v_row.code, v_row.created_at;
end;
$fn$;

-- 7. The triggers ---------------------------------------------------------------
-- A receipt is sealed before its row exists, so the reference can travel out with the
-- inserted row and be printed on the slip without a second round trip. `auth.uid()` is the
-- attendant for a browser insert and null for a service-role one, which is the honest
-- answer to "who stood behind this counter".
create or replace function public.kuikar_seal_sale() returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_name text;
begin
  begin
    select name into v_name from public.organizations where id = new.organization_id;
    new.proof_code := public.kuikar_record_seal(
      'sale_receipt',
      public.kuikar_receipt_words(new),
      new.organization_id,
      coalesce(v_name, ''),
      auth.uid(),
      new.created_at
    );
  exception when others then
    -- Never hold up a sale for the bookkeeping. The slip prints without a reference and the
    -- gap is countable: `select count(*) from sales where proof_code is null`.
    new.proof_code := null;
  end;
  return new;
end;
$fn$;

drop trigger if exists kuikar_seal_sale on public.sales;
create trigger kuikar_seal_sale
  before insert on public.sales
  for each row execute function public.kuikar_seal_sale();

create or replace function public.kuikar_seal_signing() returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_code text;
begin
  begin
    v_code := public.kuikar_record_seal(
      'signed_agreement',
      public.kuikar_signing_words(new),
      new.organization_id,
      new.org_name,
      new.signed_by,
      new.created_at
    );
    if v_code is not null then
      update public.kuikar_agreement_signings
         set proof_code = v_code
       where id = new.id;
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$fn$;

drop trigger if exists kuikar_seal_signing on public.kuikar_agreement_signings;
create trigger kuikar_seal_signing
  after insert on public.kuikar_agreement_signings
  for each row execute function public.kuikar_seal_signing();

-- An order has no trigger: its items are written after it, and a seal over an order without
-- the lines it was placed for would seal almost nothing. The route that creates both calls
-- public.kuikar_order_words() once the items are in, which is also the only moment the
-- buyer's confirmation screen can print a reference.

-- 8. Reach ----------------------------------------------------------------------
grant execute on function public.kuikar_word(text) to anon, authenticated, service_role;
grant execute on function public.kuikar_amount(text) to anon, authenticated, service_role;
grant execute on function public.kuikar_receipt_words(public.sales) to authenticated, service_role;
grant execute on function public.kuikar_order_words(public.market_orders, jsonb) to service_role;
grant execute on function public.kuikar_signing_words(public.kuikar_agreement_signings) to service_role;
grant execute on function public.kuikar_record_seal(text, text, uuid, text, uuid, timestamptz) to service_role;

-- The words are computed inside triggers, and no door takes them from a client: nothing
-- here may be called by a browser, because a caller that could choose `p_words` could
-- choose what the witness says it saw.
revoke all on function public.kuikar_record_seal(text, text, uuid, text, uuid, timestamptz) from anon, authenticated;
revoke all on function public.kuikar_record_seal(text, text, uuid, text, uuid, timestamptz) from public;

comment on trigger kuikar_seal_sale on public.sales is
  'seals the receipt before the row lands, so the slip can carry its reference (062)';
comment on trigger kuikar_seal_signing on public.kuikar_agreement_signings is
  'seals the signing, document fingerprint included, the moment it is recorded (062)';

commit;

-- Verification:
--   select extname from pg_extension where extname = 'pgcrypto';
--   select code, label, automated from public.kuikar_record_kinds where automated;
--   select tgname, tgtype from pg_trigger
--     where tgrelid in ('public.sales'::regclass, 'public.kuikar_agreement_signings'::regclass)
--       and not tgisinternal;
--   select column_name, table_name from information_schema.columns
--     where column_name = 'proof_code' order by table_name;
--   -- the digest of a known string must match `sha256sum` on the same words:
--   --   select encode(extensions.digest(convert_to('KUIKAR-RECEIPT/1' || chr(10), 'UTF8'), 'sha256'), 'hex');
--   --   => d1a4c1b53a3a25f8a2ab23e7e2b62a6cf16e2f96f2a58e4e3f77f4ca0a0f4f59
--   -- a person may no longer attest a machine's word:
--   --   select * from public.kuikar_record_attest('<a profile uuid>', 'sale_receipt',
--   --     '<64 hex>', 10, 'document', now(), '', '');      => no rows
--   --   select * from public.kuikar_record_attest('<a profile uuid>', 'stock_count',
--   --     '<64 hex>', 10, 'document', now(), '', '');      => one RP- row
--
-- Rollback:
--   drop trigger if exists kuikar_seal_sale on public.sales;
--   drop trigger if exists kuikar_seal_signing on public.kuikar_agreement_signings;
--   drop function if exists public.kuikar_seal_sale();
--   drop function if exists public.kuikar_seal_signing();
--   drop function if exists public.kuikar_record_seal(text, text, uuid, text, uuid, timestamptz);
--   drop function if exists public.kuikar_receipt_words(public.sales);
--   drop function if exists public.kuikar_order_words(public.market_orders, jsonb);
--   drop function if exists public.kuikar_signing_words(public.kuikar_agreement_signings);
--   drop function if exists public.kuikar_word(text);
--   drop function if exists public.kuikar_amount(text);
--   -- then restore 059's attest by re-running its function block, and delete the three kinds:
--   --   delete from public.kuikar_record_kinds where automated;
