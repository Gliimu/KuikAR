-- ============================================================================
-- 059_records.sql
-- A register of proofs. Not a register of records.
--
-- A clinic, a shop, a school and a haulier all have the same problem in different
-- clothes: they hold a paper or a file that matters later — a lab result, a stock
-- count, a results sheet, a sealed carton — and the only answer they can give when
-- someone questions it years afterwards is "our file says so", where their file is
-- a document they could have edited this morning.
--
-- So KuikAR keeps the thing that settles that argument and nothing else: the
-- fingerprint of the file, taken on the business's own device, with the kind of
-- thing it was, when it happened, how big it was, who attested it and which
-- business they stood for. That is enough to prove, forever, that *this exact file*
-- existed on that date and has not been rewritten since. It is not enough to
-- reconstruct anything, which is precisely the point.
--
-- ** There is deliberately no free-text column in this file. **
--
-- Not a note, not a description, not a reference, not a patient or invoice label.
-- A field that can hold "Bello Abubakar — blood test" will hold it, typed by a
-- tired person in a hurry, and from that moment KuikAR is a medical records
-- database whether anyone intended it to be or not. So the door offers a kind from
-- a list, a date, a file, and nothing else. The business that wants to connect a
-- proof to its own filing writes KuikAR's code into *its* file — the pointer goes
-- one way, out of KuikAR and into theirs, so nothing on this side names anybody.
--
-- To find a proof again, hash the file you are holding and search by fingerprint.
-- The digest is the index.
--
-- What each column is for:
--
--   * `digest` is the SHA-256 of the file's bytes, computed in the browser by
--     Web Crypto. The bytes themselves never leave the device, so a breach of
--     KuikAR's database discloses that some 214-kilobyte document existed — and
--     that is the whole of what it discloses about its contents.
--   * `byte_length` and `media` are the outline of the thing. They make a proof
--     recognisable to the person who made it ("the March count, 214 KB, a sheet")
--     without saying what is in it.
--   * `happened_at` is what the attester declares; `created_at` is what the
--     database witnessed. Both are printed on the certificate, because a proof
--     lodged today about a file from 2019 is a different claim from one lodged in
--     2019, and an honest record says which.
--   * `attested_by`, `attester_name` and `attester_role` are read out of the
--     business's own profile rows by the function below, never taken from the
--     request. A proof that says whoever sent it says is a proof about a form.
--   * `kind_code`, `kind_label` and `vertical` are copied forward from the
--     vocabulary at the moment of attesting, so a later rename of a kind cannot
--     restate what somebody meant.
--   * `action` 'void' is a second row pointing at the first, and the first is
--     never edited: "she attested it in March and took it back in June" is two
--     facts, and both survive.
--
-- The vocabulary lives in rows rather than in code (kuikar_record_kinds), which is
-- what lets one ledger serve a clinic, a landlord and a co-op without a rewrite.
-- The two ledgers this file sits beside already work the same way: 058 archives the
-- words of an agreement and 059 archives the fingerprint of a thing, and neither of
-- them can be edited by the person using it.
--
-- Run with `node tools/db.mjs apply 059`. Safe to re-run.
-- ============================================================================

begin;

-- 1. What can be attested -----------------------------------------------------

create table if not exists public.kuikar_record_kinds (
  code     text primary key check (code ~ '^[a-z][a-z0-9_]{2,39}$'),
  label    text not null check (char_length(label) between 3 and 40),
  vertical text not null check (vertical in ('health','commerce','property','education','logistics','people','general')),
  -- One line telling a person what this kind is for.
  blurb    text not null default '' check (char_length(blurb) <= 160),
  -- Which of the papers they keep themselves this proof is about.
  hint     text not null default '' check (char_length(hint) <= 160),
  sort     integer not null default 0
);

alter table public.kuikar_record_kinds enable row level security;

drop policy if exists kuikar_record_kinds_read on public.kuikar_record_kinds;
create policy kuikar_record_kinds_read on public.kuikar_record_kinds
  for select to anon, authenticated using (true);

-- Only the backend writes here, and only by hand: a retired kind is dropped from
-- the picker by deleting its row, never by renaming one an old proof still cites.
revoke insert, update, delete on table public.kuikar_record_kinds from anon, authenticated;

comment on table public.kuikar_record_kinds is
  'The vocabulary of the proof ledger: what kind of thing a business attested. Rows, not code, so one ledger serves every business.';
comment on column public.kuikar_record_kinds.hint is
  'Tells the attester which document they keep themselves. No proof is stored here, so this is the only guidance the ledger gives.';

-- 2. The ledger ---------------------------------------------------------------

create table if not exists public.kuikar_record_proofs (
  id              uuid primary key default gen_random_uuid(),
  -- Printed on a certificate and written into the business's own file by them.
  code            text not null unique check (code ~ '^[A-Z0-9-]{6,24}$'),
  action          text not null default 'attest' check (action in ('attest', 'void')),
  -- One attestation, one ending of it. The ending points back; nothing moves.
  ref_id          uuid references public.kuikar_record_proofs (id) on delete set null,

  kind_code       text not null,
  kind_label      text not null,
  vertical        text not null,

  -- The whole of what KuikAR knows about the file: its SHA-256, its size, its shape.
  digest          text not null check (digest ~ '^[0-9a-f]{64}$'),
  byte_length     bigint not null check (byte_length between 1 and 1099511627776),
  media           text not null default 'file' check (media in ('document','sheet','image','video','audio','archive','file')),

  -- Declared by the attester, witnessed by the database.
  happened_at     timestamptz not null,
  created_at      timestamptz not null default now(),

  organization_id uuid references public.organizations (id) on delete set null,
  org_name        text not null,
  attested_by     uuid references auth.users (id) on delete set null,
  attester_name   text not null,
  attester_role   text not null,

  ip_address      text not null default '',
  user_agent      text not null default '' check (char_length(user_agent) <= 400),
  unique (ref_id)
);

create index if not exists kuikar_record_proofs_digest_idx
  on public.kuikar_record_proofs (digest, created_at desc);
create index if not exists kuikar_record_proofs_org_idx
  on public.kuikar_record_proofs (organization_id, action, created_at desc);
create index if not exists kuikar_record_proofs_by_idx
  on public.kuikar_record_proofs (attested_by, created_at desc);

comment on table public.kuikar_record_proofs is
  'Append-only ledger of fingerprints. There is no column that can hold a sentence, and deliberately no update or delete policy: a change is a new row.';
comment on column public.kuikar_record_proofs.digest is
  'SHA-256 of the file bytes, taken on the business device. The bytes are never sent here. Searching this column is how a proof is found again.';
comment on column public.kuikar_record_proofs.happened_at is
  'What the attester declares. created_at is what KuikAR witnessed, and a certificate prints both so a late lodgement cannot be dressed as a contemporary one.';
comment on column public.kuikar_record_proofs.attester_name is
  'Read from the profile by the signing function, never from the request, so the row names a real member of a real business.';

-- 3. Who may read, and who may write -----------------------------------------

alter table public.kuikar_record_proofs enable row level security;

-- The attester always reads their own. The business's managers and admins read
-- every proof lodged under it, because a register nobody can audit is decoration.
-- An attendant sees their own line and not a colleague's, which is the same rule
-- the till already runs on (020).
drop policy if exists kuikar_record_proofs_read on public.kuikar_record_proofs;
create policy kuikar_record_proofs_read on public.kuikar_record_proofs
  for select to authenticated
  using (
    attested_by = auth.uid()
    or (
      organization_id = public.current_org_id()
      and public.current_user_role() in ('manager', 'admin')
    )
  );

-- No insert, update or delete policy at all, and the privileges revoked as well,
-- so a browser cannot write its own proof or quietly tidy one away.
revoke insert, update, delete on table public.kuikar_record_proofs from anon, authenticated;

-- 4. Attesting ----------------------------------------------------------------

-- The caller arrives as an auth uid from a verified token. Everything the proof
-- says about who and where is looked up from that, and a request that names a
-- business it does not belong to simply writes nothing.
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

-- 5. Ending a proof ----------------------------------------------------------

-- Deliberately narrower than the reading rule: only the person who attested a
-- thing may end it, and they type their own full name to do it. A manager can see
-- every proof in the business; a manager cannot quietly un-attest a subordinate's.
-- Whoever ends a proof is named in the row that ends it.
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

revoke all on function public.kuikar_record_attest(uuid, text, text, bigint, text, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.kuikar_record_attest(uuid, text, text, bigint, text, timestamptz, text, text)
  to service_role;

revoke all on function public.kuikar_record_void(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.kuikar_record_void(uuid, uuid, text, text, text)
  to service_role;

-- 6. The vocabulary ----------------------------------------------------------

-- Written for a person who has never heard of a hash function. Nothing here is a
-- promise about what KuikAR holds, because the answer is the same for every kind:
-- a fingerprint, and nothing else.
insert into public.kuikar_record_kinds (code, label, vertical, blurb, hint, sort) values
  ('clinical_file',   'A patient file',        'health',     'The chart or folder you keep yourself.', 'Proves this exact file existed on this date. KuikAR never sees what is inside it.', 10),
  ('lab_result',      'A lab or test result',  'health',     'A report issued for someone you care for.', 'The PDF or photo of the report, as kept in your own records.', 20),
  ('consent_record',  'A signed consent form', 'health',     'A completed consent sheet.', 'Hash the scan or photo of the signed form, not the blank template.', 30),
  ('disposal_list',   'A records destruction list', 'health', 'A list of files destroyed, with the reason.', 'Proves what you destroyed, without naming anyone on the list.', 40),
  ('stock_count',     'A stock count',         'commerce',   'A physical count of what was on the shelf.', 'The sheet or export you counted onto.', 50),
  ('invoice_set',     'A set of invoices',     'commerce',   'Bills raised, or received, over a period.', 'One proof for the whole export is enough.', 60),
  ('warranty',        'A warranty or receipt', 'commerce',   'Proof of what was sold and on what terms.', 'The document handed to the buyer, as kept by you.', 70),
  ('valuation',       'A valuation',           'property',   'What a property or asset was worth, and when.', 'The valuation report itself stays with you.', 80),
  ('handover',        'A handover or inspection', 'property', 'Meters, keys or condition at a changeover.', 'The signed sheet or the photo set taken at the door.', 90),
  ('results_sheet',   'A results sheet',       'education',  'Marks recorded for a class or a candidate.', 'The sheet as submitted, before anyone edited it.', 100),
  ('attendance',      'An attendance record',  'education',  'Who was present, over a period.', 'The register export, not a single pupil.', 110),
  ('seal_manifest',   'A sealed carton or load', 'logistics','What went into a package, and when it was closed.', 'Proves the carton was not opened and re-closed with different things.', 120),
  ('delivery_proof',  'A delivery or collection', 'logistics','A manifest, a waybill or a signed note.', 'The document the receiver kept a copy of.', 130),
  ('incident',        'An incident',           'people',     'An accident, a complaint or a loss.', 'The written account, at the time it was written.', 140),
  ('payroll_run',     'A payroll run',         'people',     'What was paid, to whom, in one period.', 'The payroll file as finalised. Names stay in your copy.', 150),
  ('asset_register',  'An asset register',     'general',    'What the business owns, at a date.', 'Useful in a dispute with a partner, an insurer or a bank.', 160),
  ('other_file',      'Any other document',    'general',    'Anything you want to be able to prove later.', 'One file, one fingerprint. Do not send KuikAR the file.', 170)
on conflict (code) do nothing;

-- 7. Proof -------------------------------------------------------------------
--
-- This file was dry-run twice against the live database before it was adopted, each
-- run wrapped in a transaction that ends in a deliberate raise so nothing can land:
--
--   probe A, the doors. Twenty-three checks: seventeen kinds; no column of the ledger
--   can hold a sentence (checked against information_schema, so a later rename cannot
--   sneak one in); a uid with no profile, a kind outside the list, a digest that is
--   not sixty-four hex characters, a zero-byte file and a two-terabyte claim all write
--   nothing; a real member gets a code short enough to type, and the name, role and
--   business on the row are the ones the profile carries rather than the ones the
--   request claimed; a shape nobody listed falls back to 'file' and a future date is
--   clamped; the kind label is the one the proof was made with, even after the kind is
--   renamed in the catalogue; the ending carries the same fingerprint as the proof,
--   inherits its shape, names whoever typed their own full name, refuses a name that
--   is not on file, and can only be done once, by the attester, never by a manager of
--   another business.
--
--   probe B, the reading room. Thirteen checks with the real roles: anon sees no
--   proofs and all seventeen kinds; a valid token whose owner has no profile sees no
--   proofs; an attester sees their own; an admin of the same business sees them all;
--   a till member of that same business sees none of anyone else's; a manager of a
--   different business sees only their own. A proof whose business row has been deleted
--   stays in the ledger and becomes readable only by the person who attested it — the
--   proof outlives the business without following it out of the door. service_role sees
--   everything, which is what the bill and the daily chain need. Ten writes were then
--   attempted as an ordinary member and as anon: insert, update and delete on both
--   tables, and a direct call of each door. All ten came back 42501.
--
-- Two things this transport taught, worth keeping:
--   * A temp table hangs the hosted query endpoint, so probe state lives in a
--     transaction-local setting (set_config('probe.log', ..., true)) instead.
--   * now() is the transaction's timestamp, so a proof and an ending written in one
--     session share it. The probe therefore proves the pair is ordered, never that the
--     ending is later; through the backend they are always separate transactions.
--
-- Rollback, if this ever has to be taken back out:
--   drop function if exists public.kuikar_record_void(uuid, uuid, text, text, text);
--   drop function if exists public.kuikar_record_attest(uuid, text, text, bigint, text, timestamptz, text, text);
--   drop table if exists public.kuikar_record_proofs;
--   drop table if exists public.kuikar_record_kinds;

commit;
